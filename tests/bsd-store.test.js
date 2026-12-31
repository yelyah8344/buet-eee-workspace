// bsd-store.js: file-backed storage with a localStorage mirror.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const tick = () => new Promise(resolve => setImmediate(resolve));
const plain = value => JSON.parse(JSON.stringify(value));

function store({ bootData, storage = {}, failSave = false } = {}) {
  const saves = [];
  const invoke = async (cmd, args) => {
    assert.equal(cmd, "storage_save");
    saves.push(JSON.parse(JSON.stringify(args)));
    if (failSave) throw new Error("disk full");
  };
  const globals = bootData === undefined ? {} : { __BSD_STORE_BOOT__: bootData, __TAURI__: { core: { invoke } } };
  const h = boot({ storage, scripts: ["bsd-store.js"], globals });
  return { S: h.window.BSDStore, ls: h.localStorage, saves };
}

test("browser preview: localStorage only, no saves", async () => {
  const { S, ls, saves } = store({ storage: { bsd_x_v1: "1", other: "y" } });
  assert.equal(S.getItem("bsd_x_v1"), "1");
  assert.equal(S.getItem("other"), null, "only bsd_ keys are loaded");
  S.setItem("bsd_y_v1", 2);
  assert.equal(ls.getItem("bsd_y_v1"), "2");
  assert.equal(S.status().fileMode, false);
  await tick();
  assert.equal(saves.length, 0);
});

test("first run migrates localStorage into the file", async () => {
  const { S, saves } = store({ bootData: { status: "missing", rev: 0, data: {} }, storage: { bsd_x_v1: "old" } });
  await tick();
  assert.equal(saves.length, 1);
  assert.equal(saves[0].migrate, true);
  assert.deepEqual(saves[0].data, { bsd_x_v1: "old" });
  assert.equal(S.getItem("bsd_x_v1"), "old");
});

test("file data wins when it is at least as new, and is mirrored", async () => {
  const { S, ls, saves } = store({
    bootData: { status: "ok", rev: 5, data: { bsd_x_v1: "file" } },
    storage: { bsd_x_v1: "stale", bsd_store_rev: "3" },
  });
  assert.equal(S.getItem("bsd_x_v1"), "file");
  assert.equal(ls.getItem("bsd_x_v1"), "file");
  await tick();
  assert.equal(saves.length, 0, "nothing dirty, nothing saved");
});

test("newer localStorage edits win over the file", async () => {
  const { S, saves } = store({
    bootData: { status: "ok", rev: 2, data: { bsd_x_v1: "file" } },
    storage: { bsd_x_v1: "newer", bsd_store_rev: "4" },
  });
  assert.equal(S.getItem("bsd_x_v1"), "newer");
  await tick();
  assert.equal(saves.length, 1);
  assert.equal(saves[0].migrate, false);
  assert.equal(saves[0].rev, 4);
});

test("recovered file is rewritten from the good copy", async () => {
  const { saves } = store({ bootData: { status: "recovered", rev: 7, data: { bsd_x_v1: "backup" } } });
  await tick();
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].data, { bsd_x_v1: "backup" });
});

test("writes bump rev, skip no-op writes, and removeItem deletes", async () => {
  const { S, ls, saves } = store({ bootData: { status: "ok", rev: 1, data: {} } });
  S.setItem("bsd_a_v1", "1");
  await tick();
  S.setItem("bsd_a_v1", "1");
  await tick();
  assert.equal(saves.length, 1, "same value is not saved again");
  assert.equal(S.status().rev, 2);
  S.removeItem("bsd_a_v1");
  await tick();
  assert.equal(S.getItem("bsd_a_v1"), null);
  assert.equal(ls.getItem("bsd_a_v1"), null);
  assert.deepEqual(saves.at(-1).data, {});
  assert.equal(ls.getItem("bsd_store_rev"), "3");
});

test("a failed save keeps the data pending", async () => {
  const { S } = store({ bootData: { status: "ok", rev: 1, data: {} }, failSave: true });
  S.setItem("bsd_a_v1", "1");
  await tick(); await tick();
  assert.equal(S.status().pending, true);
  assert.equal(S.getItem("bsd_a_v1"), "1");
});

// Fails like a full browser: total characters stored may not pass `limit.max`.
function fillUp(ls, limit) {
  const set = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    const next = new Map(ls.map).set(key, String(value));
    if ([...next].reduce((n, [k, v]) => n + k.length + v.length, 0) > limit.max) {
      throw Object.assign(new Error("quota"), { name: "QuotaExceededError" });
    }
    set(key, value);
  };
}

test("website: a full browser rejects the change, reports it, and later saves work", async () => {
  const h = boot({ storage: { bsd_a_v1: "old", bsd_store_rev: "4" }, scripts: ["bsd-store.js"] });
  const S = h.window.BSDStore, ls = h.localStorage, status = {}, changes = [], errors = [];
  h.window.document.getElementById = () => status;
  h.window.document.addEventListener("planner:store-change", e => changes.push(e.detail.key));
  h.window.document.addEventListener("planner:storage-error", e => errors.push(e.detail));
  const limit = { max: 60 };
  fillUp(ls, limit);
  assert.throws(() => S.setItem("bsd_a_v1", "x".repeat(100)), { name: "QuotaExceededError" });
  status.textContent = "Mark added.";
  assert.equal(S.getItem("bsd_a_v1"), "old");
  assert.equal(ls.getItem("bsd_a_v1"), "old");
  assert.equal(S.status().rev, 4);
  assert.deepEqual(changes, [], "account sync is not told about a change that did not happen");
  assert.equal(errors.length, 1);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.match(status.textContent, /^Could not save planner data: .*storage is full/);
  S.setItem("bsd_a_v1", "small");
  assert.equal(ls.getItem("bsd_a_v1"), "small");
  assert.equal(ls.getItem("bsd_store_rev"), "5");
  assert.deepEqual(changes, ["bsd_a_v1"]);
});

test("website: the value is put back when only the revision marker does not fit", () => {
  const h = boot({ storage: { bsd_a_v1: "old", bsd_store_rev: "9" }, scripts: ["bsd-store.js"] });
  const S = h.window.BSDStore;
  fillUp(h.localStorage, { max: 25 });
  assert.throws(() => S.setItem("bsd_a_v1", "new"));
  assert.equal(h.localStorage.getItem("bsd_a_v1"), "old");
  assert.equal(S.getItem("bsd_a_v1"), "old");
});

test("website: a mark that cannot be saved leaves the planner, then saves once there is room", () => {
  const h = boot({ storage: { bsd_active_sem_v1: "L2T2" } });
  const { sessionalHooks, getState } = h.window.__BSD_TEST__;
  const hooks = sessionalHooks({ code: "EEE 201", name: "Circuits", theory: true }, { ctCount: 4 });
  const add = () => hooks.syncMark("EEE 201::ct::1", "EEE 201", "CT 1", "15", "20", "2026-12-01");
  const limit = { max: 0 };
  fillUp(h.localStorage, limit);
  assert.equal(add(), false);
  assert.equal(getState().marks.length, 0);
  limit.max = 1e6;
  assert.equal(add(), true);
  const key = [...h.localStorage.map.keys()].find(k => k.startsWith("bsd_marks_v1"));
  assert.equal(JSON.parse(h.localStorage.getItem(key)).length, 1);
});

test("website: tuitions go back to the stored list when a save fails", () => {
  // No elements: the stub DOM never runs out of children, so clearing a list would not end.
  const document = { getElementById: () => null, addEventListener() {}, dispatchEvent() {} };
  const h = boot({ storage: { bsd_tuitions_v1: "[]" }, scripts: ["bsd-store.js", "tuitions.js"], globals: { document } });
  fillUp(h.localStorage, { max: 0 });
  h.window.TUITIONS.setAll([{ id: "t1", name: "A", amount: 1, cycleDays: 12, currentDates: [], paidDates: [], history: [] }]);
  assert.equal(h.window.TUITIONS.getAll().length, 0);
});

test("sync replacement saves a single desktop snapshot and mirrors deletions", async () => {
  const { S, ls, saves } = store({
    bootData: { status: "ok", rev: 5, data: { bsd_old: "remove", bsd_device_only: "local" } },
  });
  await S.replaceSnapshot({ bsd_new: "remote", bsd_device_only: "ignored" }, new Set(["bsd_device_only"]));
  assert.deepEqual(saves.map(x => [x.rev, x.data]), [[6, { bsd_device_only: "local", bsd_new: "remote" }]]);
  assert.equal(ls.getItem("bsd_old"), null);
  assert.equal(ls.getItem("bsd_store_rev"), "6");
  assert.equal(S.status().pending, false);
});

test("website: a synced copy that does not fit leaves the old records intact", async () => {
  const old = { bsd_b: "b".repeat(80), bsd_a: "a".repeat(10), bsd_store_rev: "3" };
  const h = boot({ storage: old, scripts: ["bsd-store.js"] });
  fillUp(h.localStorage, { max: 130 });
  // While bsd_a is still large, the old bsd_b does not fit.
  await assert.rejects(h.window.BSDStore.replaceSnapshot({ bsd_b: "b", bsd_c: "c".repeat(5), bsd_a: "A".repeat(75), bsd_d: "d".repeat(60) }, new Set()));
  assert.deepEqual(Object.fromEntries(h.localStorage.map), old);
  assert.equal(h.window.BSDStore.status().rev, 3);
  assert.equal(h.window.BSDStore.getItem("bsd_b"), old.bsd_b);
});

test("sync replacement retains the local snapshot when desktop storage fails", async () => {
  const { S, ls } = store({
    bootData: { status: "ok", rev: 3, data: { bsd_original: "local" } }, failSave: true,
  });
  await assert.rejects(S.replaceSnapshot({ bsd_original: "remote" }, new Set()), /could not be saved/);
  assert.equal(S.getItem("bsd_original"), "local");
  assert.equal(ls.getItem("bsd_original"), "local");
});

test("recovery notice names the backup when the backup is used", async () => {
  const { S } = store({ bootData: { status: "recovered", rev: 3, data: { bsd_x_v1: "b" },
    source: "C:\\d\\planner-data.prev.json", aside: "C:\\d\\planner-data.corrupt-1.json" } });
  assert.equal(S.status().source, "backup");
  assert.match(S.notice(), /kept as C:\\d\\planner-data\.corrupt-1\.json/);
  assert.match(S.notice(), /Restored from C:\\d\\planner-data\.prev\.json/);
});

test("recovery prefers newer localStorage and says so truthfully", async () => {
  const { S, saves } = store({
    bootData: { status: "recovered", rev: 0, data: { bsd_x_v1: "old" },
      source: "C:\\d\\planner-data.prev.json", aside: "C:\\d\\planner-data.corrupt-1.json" },
    storage: { bsd_x_v1: "newer", bsd_store_rev: "1" },
  });
  assert.equal(S.getItem("bsd_x_v1"), "newer");
  assert.equal(S.status().source, "local");
  assert.doesNotMatch(S.notice(), /prev\.json/);
  assert.match(S.notice(), /internal copy/);
  await tick();
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].data, { bsd_x_v1: "newer" });
});

test("corrupt file with nothing to recover says the planner started empty", async () => {
  const { S } = store({ bootData: { status: "corrupt", aside: "C:\\d\\x.json" } });
  assert.match(S.notice(), /started empty/);
});

test("routine loads have no notice", async () => {
  const { S } = store({ bootData: { status: "ok", rev: 1, data: {} } });
  assert.equal(S.notice(), "");
});

const program = (name, code) => ({ name, code, updated: 1 });
const library = (...scripts) => JSON.stringify({ scripts, lastOpen: null });

test("website: lab files move into the planner data, even when both copies would not fit", () => {
  const old = library(program("RC", "x".repeat(500)));
  const h = boot({ storage: { "planner:numlab": old, bsd_store_rev: "1" }, scripts: [] });
  fillUp(h.localStorage, { max: old.length + 60 });
  const w = boot({ scripts: ["bsd-store.js"], globals: { localStorage: h.localStorage } }).window;
  assert.equal(w.BSDStore.getItem("bsd_numlab_v1"), old);
  assert.equal(h.localStorage.getItem("bsd_numlab_v1"), old);
  assert.equal(h.localStorage.getItem("planner:numlab"), null);
});

test("Windows: old lab files are deleted only after the data file holds them", async () => {
  const old = library(program("RC", "1"));
  const bootData = { status: "ok", rev: 5, data: {} };
  const storage = { "planner:numlab": old, bsd_store_rev: "5" };
  const good = store({ bootData, storage });
  assert.equal(good.ls.getItem("planner:numlab"), old);
  await tick();
  assert.equal(good.saves[0].data.bsd_numlab_v1, old);
  assert.equal(good.ls.getItem("planner:numlab"), null);
  const bad = store({ bootData, storage, failSave: true });
  await tick();
  assert.equal(bad.S.getItem("bsd_numlab_v1"), old);
  assert.equal(bad.ls.getItem("planner:numlab"), old);
});

test("lab files already synced from another device are merged, keeping both versions", () => {
  const { S, ls } = store({ storage: {
    bsd_numlab_v1: library(program("RC", "theirs"), program("Same", "1")),
    "planner:numlab": library(program("RC", "mine"), program("Same", "1"), program("New", "2")),
    bsd_circuit_lab_v1: JSON.stringify({ lastOpen: "a", schematics: [{ id: "a", name: "Amp", doc: 1 }] }),
    "planner:circuit-lab": JSON.stringify({ lastOpen: "a", schematics: [{ id: "a", name: "Amp", doc: 2 }] }),
    "planner:cpp-lab": "{ damaged",
  } });
  assert.deepEqual(JSON.parse(S.getItem("bsd_numlab_v1")).scripts.map(x => [x.name, x.code]),
    [["RC", "theirs"], ["Same", "1"], ["RC (this device)", "mine"], ["New", "2"]]);
  assert.deepEqual(JSON.parse(S.getItem("bsd_circuit_lab_v1")).schematics.map(x => [x.id, x.name, x.doc]),
    [["a", "Amp", 1], ["a-device-1", "Amp (this device)", 2]]);
  assert.equal(ls.getItem("planner:cpp-lab"), "{ damaged", "an unreadable library is left alone");
});

test("website: a synced copy that fits replaces the old one in a nearly full browser", async () => {
  const h = boot({ storage: { bsd_a_v1: "a".repeat(100), bsd_b_v1: "b", bsd_store_rev: "1" }, scripts: ["bsd-store.js"] });
  fillUp(h.localStorage, { max: 150 });
  await h.window.BSDStore.replaceSnapshot({ bsd_a_v1: "a", bsd_b_v1: "b".repeat(100) }, new Set());
  assert.equal(h.localStorage.getItem("bsd_b_v1").length, 100);
});

test("website: an import that runs out of storage puts the whole planner back", async () => {
  let exported, reloads = 0;
  const alerts = [];
  const globals = {
    TextEncoder, Blob: class { constructor(parts) { exported = parts[0]; } },
    FileReader: class { readAsText(text) { this.onload({ target: { result: text } }); } },
    alert: text => alerts.push(text), location: { href: "", search: "", reload() { reloads++; } },
  };
  const scripts = ["bsd-store.js", "planner-tools.js", "sessional.js", "app.js", "programming-labs.js"];
  const mark = n => JSON.stringify([{ id: n, course: "EEE 201", title: n, earned: 1, total: 2, date: "2026-12-01" }]);
  const from = boot({ scripts, globals, storage: { bsd_active_sem_v1: "L2T2", bsd_marks_v1: mark("new"), bsd_marks_l2t2_v1: mark("new"), bsd_numlab_v1: library(program("Big", "x".repeat(5000))) } });
  from.window.__BSD_TEST__.exportData();
  const storage = { bsd_active_sem_v1: "L2T2", bsd_marks_v1: mark("old"), bsd_marks_l2t2_v1: mark("old"), bsd_numlab_v1: library(program("Mine", "1")) };
  const to = boot({ scripts, globals, storage });
  await tick();
  const planner = () => JSON.stringify(Object.entries(to.window.BSDStore.snapshot()).sort());
  const before = planner();
  fillUp(to.localStorage, { max: 4000 });
  to.window.__BSD_TEST__.importData(exported);
  await tick();
  assert.equal(planner(), before);
  for (const [key, value] of Object.entries(storage)) assert.equal(to.localStorage.getItem(key), value);
  assert.equal(reloads, 1);
  assert.match(alerts[0], /put back as it was[\s\S]*storage is full/);
});

test("a deleted record does not come back from an old mirror after a reload", async () => {
  const first = store({
    bootData: { status: "ok", rev: 5, data: { bsd_keep: "file" } },
    storage: { bsd_deleted: "stale", bsd_store_rev: "3", other: "untouched" },
  });
  assert.equal(first.ls.getItem("bsd_deleted"), null);
  assert.equal(first.ls.getItem("other"), "untouched");
  first.S.setItem("bsd_keep", "edited");
  // Reload before the save: the mirror is newer than the file and wins.
  const second = store({ bootData: { status: "ok", rev: 5, data: { bsd_keep: "file" } }, storage: Object.fromEntries(first.ls.map) });
  assert.deepEqual(plain(second.S.snapshot()), { bsd_keep: "edited" });
});

test("recovery from a missing file says so", () => {
  const { S } = store({ bootData: { status: "recovered", rev: 3, data: { bsd_x_v1: "b" }, source: "C:\\d\\b.json", aside: null } });
  assert.equal(S.notice(), "Your data file was missing. Restored from C:\\d\\b.json.");
});

// A data file whose saves finish only when told to.
function slowStore(data) {
  const saves = [];
  const invoke = (_cmd, args) => new Promise((resolve, reject) => saves.push({ data: plain(args.data), ok: resolve, fail: () => reject(new Error("disk full")) }));
  const h = boot({ scripts: ["bsd-store.js"], globals: { __BSD_STORE_BOOT__: { status: "ok", rev: 1, data }, __TAURI__: { core: { invoke } } } });
  return { S: h.window.BSDStore, ls: h.localStorage, saves };
}

test("an edit made while an import is saving survives, whether or not the import does", async () => {
  for (const works of [true, false]) {
    const { S, ls, saves } = slowStore({ bsd_marks: "old", bsd_notes: "old", bsd_gone: "x" });
    S.begin();
    S.setItem("bsd_marks", "imported");
    const done = S.commit();
    S.setItem("bsd_notes", "new note");
    S.removeItem("bsd_gone");
    assert.equal(S.getItem("bsd_notes"), "new note", "the page reads its own edit back");
    assert.equal(S.getItem("bsd_gone"), null);
    assert.deepEqual(saves[0].data, { bsd_marks: "imported", bsd_notes: "old", bsd_gone: "x" });
    if (works) { saves[0].ok(); await done; }
    else { saves[0].fail(); await assert.rejects(done, error => error.reload === true && error.lost === false); }
    const expected = { bsd_marks: works ? "imported" : "old", bsd_notes: "new note" };
    assert.deepEqual(plain(S.snapshot()), expected);
    assert.equal(ls.getItem("bsd_notes"), "new note", "a reload finds it too");
    assert.equal(ls.getItem("bsd_gone"), null);
    if (works) {
      assert.deepEqual(saves[1].data, expected);
      saves[1].ok();
      await tick();
      assert.equal(S.status().pending, false);
    }
  }
});

test("a failed import says when an edit to the imported data went with it", async () => {
  const { S, saves } = slowStore({ bsd_marks: "old" });
  S.begin();
  S.setItem("bsd_marks", "imported");
  const done = S.commit();
  S.setItem("bsd_marks", "imported and edited");
  saves[0].fail();
  await assert.rejects(done, error => error.lost === true);
  assert.equal(S.getItem("bsd_marks"), "old");
});

test("an edit made while a synced copy is saving brings the old planner back with the edit", async () => {
  for (const works of [true, false]) {
    const { S, ls, saves } = slowStore({ bsd_marks: "old", bsd_notes: "old" });
    const done = S.replaceSnapshot({ bsd_marks: "remote", bsd_notes: "remote" }, new Set());
    S.setItem("bsd_notes", "new note");
    works ? saves[0].ok() : saves[0].fail();
    await assert.rejects(done, works ? /Sync again/ : /could not be saved/);
    assert.deepEqual(plain(S.snapshot()), { bsd_marks: "old", bsd_notes: "new note" });
    assert.equal(ls.getItem("bsd_marks"), "old");
    if (works) assert.deepEqual(saves[1].data, { bsd_marks: "old", bsd_notes: "new note" });
  }
});

test("a device-only write does not stop a synced copy", async () => {
  const { S, saves } = slowStore({ bsd_marks: "old", bsd_sent: "1" });
  const done = S.replaceSnapshot({ bsd_marks: "remote" }, new Set(["bsd_sent"]));
  S.setItem("bsd_sent", "2");
  saves[0].ok();
  await done;
  assert.deepEqual(plain(S.snapshot()), { bsd_sent: "2", bsd_marks: "remote" });
});

test("changes saved to localStorage are not left pending", async () => {
  const { S, ls } = store({ bootData: { status: "error", message: "no access" } });
  S.setItem("bsd_x_v1", "1");
  assert.equal(ls.getItem("bsd_x_v1"), "1");
  assert.equal(S.status().pending, false);
  // With a data file that stops working, they stay pending but the mirror has them.
  const broken = store({ bootData: { status: "ok", rev: 1, data: {} }, failSave: true });
  broken.S.setItem("bsd_x_v1", "1");
  await tick();
  assert.deepEqual([broken.S.status().pending, broken.S.status().mirrored], [true, true]);
});

for (const notify of [false, true]) {
  test("shared storage protects changed, deleted and cleared records " + (notify ? "after events" : "before events"), () => {
    const { S: first, ls } = store({ storage: { bsd_x: "old", bsd_y: "old", bsd_z: "old" } });
    let receive;
    const { BSDStore: second } = boot({ scripts: ["bsd-store.js"], globals: {
      localStorage: ls, addEventListener(type, fn) { if (type === "storage") receive = fn; },
    } }).window;
    const send = key => { if (notify) receive({ key }); };
    first.setItem("bsd_ai_log_v1", "new");
    send("bsd_ai_log_v1");
    assert.equal(second.getItem("bsd_ai_log_v1"), "new");
    second.setItem("bsd_ai_log_v1", "next");
    assert.equal(second.status().problem, "");
    first.setItem("bsd_x", "new");
    send("bsd_x");
    if (notify) assert.equal(second.status().problem, "outdated");
    assert.throws(() => second.setItem("bsd_x", "old"));
    assert.throws(() => second.removeItem("bsd_x"));
    assert.equal(ls.getItem("bsd_x"), "new");
    first.removeItem("bsd_y");
    send("bsd_y");
    assert.throws(() => second.setItem("bsd_y", "back"));
    assert.equal(ls.getItem("bsd_y"), null);
    second.setItem("bsd_other", "ok");
    assert.equal(ls.getItem("bsd_other"), "ok");
    ls.clear();
    send(null);
    assert.throws(() => second.setItem("bsd_z", "back"));
    assert.equal(ls.length, 0);
    assert.equal(second.status().problem, "outdated");
  });
}

test("a synced replacement cannot overwrite another tab before its event arrives", async () => {
  const { S, ls } = store({ storage: { bsd_x: "old" } });
  ls.setItem("bsd_x", "new");
  await assert.rejects(S.replaceSnapshot({ bsd_x: "remote" }, new Set()), /reload/i);
  assert.equal(ls.getItem("bsd_x"), "new");
  assert.equal(S.snapshot().bsd_x, "new");
  assert.throws(() => S.setItem("bsd_x", "again"));
});

for (const mode of ["null", "getter", "setItem"]) {
  test("blocked storage reports every save and keeps memory unchanged: " + mode, async () => {
    const { window, localStorage } = boot({ scripts: [], storage: { bsd_x: "old" } });
    if (mode === "null") window.localStorage = null;
    if (mode === "getter") Object.defineProperty(window, "localStorage", { get() { throw Error("denied"); } });
    if (mode === "setItem") localStorage.setItem = () => { throw Error("denied"); };
    require("node:vm").runInContext(require("node:fs").readFileSync(require("node:path").join(require("./harness").ROOT, "scripts", "bsd-store.js"), "utf8"), window);
    const S = window.BSDStore, before = plain(S.snapshot()), errors = [];
    window.document.addEventListener("planner:storage-error", e => errors.push(e.detail));
    assert.throws(() => S.setItem("bsd_x", "new"));
    assert.throws(() => S.removeItem("bsd_x"));
    await assert.rejects(S.replaceSnapshot({ bsd_x: "remote" }, new Set()));
    assert.equal(errors.length, 3);
    assert.equal(S.status().problem, "blocked");
    assert.deepEqual(plain(S.snapshot()), before);
    assert.equal(localStorage.getItem("bsd_x"), "old");
  });
}

test("a group saves one complete file and marks the mirror last", async () => {
  const { S, saves, ls } = store({ bootData: { status: "ok", rev: 1, data: {} } });
  const writes = [], put = ls.setItem.bind(ls);
  ls.setItem = (k, v) => { writes.push(k); put(k, v); };
  const pair = n => S.group(() => { S.setItem("bsd_a", n); S.setItem("bsd_b", n); });
  pair(1);
  assert.deepEqual(writes, ["bsd_a", "bsd_b", "bsd_store_rev"]);
  pair(2);
  await tick();
  S.begin();
  pair(3);
  assert.equal(saves.length, 2);
  const commit = S.commit();
  pair(4);
  await commit;
  await tick();
  assert.deepEqual(saves.map(s => s.data), ["1", "2", "3", "4"].map(n => ({ bsd_a: n, bsd_b: n })));
  assert.throws(() => S.group(() => { S.setItem("bsd_a", "bad"); throw Error("stop"); }));
  await tick();
  assert.equal(saves.length, 4);
  assert.equal(S.getItem("bsd_a"), "4");
});

test("a web group restores the values and revision on each failure", () => {
  const storage = { bsd_a: "old", bsd_b: "old", bsd_store_rev: "7" };
  for (const fail of Object.keys(storage)) {
    const { S, ls } = store({ storage }), put = ls.setItem.bind(ls);
    ls.setItem = (key, value) => { if (key === fail) throw Error("full"); put(key, value); };
    assert.throws(() => S.group(() => { S.setItem("bsd_a", "new"); S.setItem("bsd_b", "new"); }), /full/);
    assert.deepEqual(Object.fromEntries(ls.map), storage);
    assert.equal(S.status().rev, 7);
    assert.deepEqual(plain(S.snapshot()), { bsd_a: "old", bsd_b: "old" });
  }
});

test("a failed import drops the whole group that edited imported data", async () => {
  const data = { bsd_a: "old", bsd_b: "old" };
  const { S, saves } = store({ bootData: { status: "ok", rev: 1, data }, failSave: true });
  S.begin();
  S.setItem("bsd_a", "import");
  const rejected = assert.rejects(S.commit(), { lost: true });
  S.group(() => { S.setItem("bsd_a", "new"); S.setItem("bsd_b", "new"); });
  await rejected;
  assert.deepEqual(plain(S.snapshot()), data);
  assert.deepEqual(saves.at(-1).data, data);
});

test("a partial mirror cannot win over a file save already in flight", async () => {
  const { S, ls, saves } = store({ bootData: { status: "ok", rev: 3, data: {} } });
  S.setItem("bsd_first", "1");
  const put = ls.setItem.bind(ls);
  ls.setItem = (key, value) => {
    if (key === "bsd_b") throw Error("full");
    put(key, value);
  };
  S.group(() => { S.setItem("bsd_a", "2"); S.setItem("bsd_b", "2"); });
  assert.equal(ls.getItem("bsd_store_rev"), null);
  assert.equal(S.status().mirrored, false);
  await tick();
  assert.deepEqual(saves.map(s => s.data), [{ bsd_first: "1" }, { bsd_first: "1", bsd_a: "2", bsd_b: "2" }]);
});

test("lab adoption renames repeated conflicts and keeps script contents intact", () => {
  const code = "  α = 2;\r\n% exact text\n";
  const old = library(program("A", code), program("A", "third"));
  const synced = library(program("A", "first"), program("A (this device)", "other"));
  const { window, localStorage } = boot({scripts:["bsd-store.js"], storage:{
    bsd_numlab_v1:synced, "planner:numlab":old,
  }});
  const rows = JSON.parse(window.BSDStore.getItem("bsd_numlab_v1")).scripts;
  assert.equal(rows[2].name, "A (this device 2)");
  assert.equal(rows[3].name, "A (this device 3)");
  assert.equal(rows[2].code,code);
  assert.equal(localStorage.getItem("planner:numlab"),null);
});

test("lab adoption keeps both original libraries when the merge would exceed capacity", () => {
  const synced = library(...Array.from({length:200},(_,i)=>program(String(i), "x")));
  const old = library(program("extra", "y"));
  const { window, localStorage } = boot({scripts:["bsd-store.js"],storage:{
    bsd_numlab_v1:synced, "planner:numlab":old,
  }});
  assert.equal(window.BSDStore.getItem("bsd_numlab_v1"),synced);
  assert.equal(localStorage.getItem("planner:numlab"),old);
});
