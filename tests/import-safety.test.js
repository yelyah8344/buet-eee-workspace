// Importing a backup: incomplete files keep what they leave out, damaged files change nothing,
// and on Windows success is reported only once the data file is saved.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const SCRIPTS = ["bsd-store.js", "planner-tools.js", "sessional.js", "app.js"];
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };
const plain = value => JSON.parse(JSON.stringify(value));
const mark = id => ({ id, course: "EEE 205", title: id, earned: 1, total: 2, date: "2026-12-01" });
const event = id => ({ id, course: "EEE 205", type: "ct", title: id, date: "2026-12-02" });
const task = id => ({ id, course: "EEE 205", title: id, date: "", earned: "", total: "", done: false });
const work = id => ({ id, sem: "L2T1", course: "EEE 202", kind: "report", title: id, date: "" });
const STORED = {
  bsd_active_sem_v1: "L2T2",
  bsd_marks_v1: JSON.stringify([mark("old")]),
  bsd_events_v1: JSON.stringify([event("old")]),
  bsd_assignments_v1: JSON.stringify([task("old")]),
  bsd_marks_v1_L2T1: JSON.stringify([mark("older")]),
};

// `save` answers each write to the data file; leave it out for the website.
function planner({ save, storage = STORED } = {}) {
  const status = { textContent: "" }, alerts = [], reloads = [], saves = [];
  const globals = {
    FileReader: class { readAsText(text) { this.onload({ target: { result: text } }); } },
    alert: text => alerts.push(text),
    location: { href: "", search: "", reload() { reloads.push(1); } },
  };
  if (save) {
    globals.__BSD_STORE_BOOT__ = { status: "ok", rev: 1, data: storage };
    globals.__TAURI__ = { core: { invoke: async (_, args) => { saves.push(plain(args)); return save(args); } } };
  }
  const h = boot({ scripts: SCRIPTS, storage: save ? {} : storage, globals });
  const byId = h.window.document.getElementById;
  h.window.document.getElementById = id => id === "status" ? status : byId(id);
  const S = h.window.BSDStore;
  return {
    S, status, alerts, reloads, saves, ls: h.localStorage, window: h.window,
    read: key => JSON.parse(S.getItem(key)),
    ids: key => JSON.parse(S.getItem(key)).map(x => x.id),
    import: data => h.window.__BSD_TEST__.importData(JSON.stringify({ version: 1, ...data })),
  };
}

test("an import with only events keeps the stored marks, assignments and semester", () => {
  const p = planner();
  p.import({ semesters: { L2T2: { events: [event("new")] } } });
  assert.equal(p.status.textContent, "Data imported successfully.");
  assert.deepEqual(p.ids("bsd_events_v1"), ["new"]);
  assert.deepEqual(p.ids("bsd_marks_v1"), ["old"]);
  assert.deepEqual(p.ids("bsd_assignments_v1"), ["old"]);
  assert.deepEqual(p.ids("bsd_marks_v1_L2T1"), ["older"]);
  assert.equal(p.S.getItem("bsd_active_sem_v1"), "L2T2");
  assert.deepEqual(plain(p.window.__BSD_TEST__.getState().marks).map(x => x.id), ["old"]);
});

test("an empty list in the file still clears that list", () => {
  const p = planner();
  p.import({ semesters: { L2T2: { marks: [] } } });
  assert.deepEqual(p.ids("bsd_marks_v1"), []);
});

test("an old single-semester file without assignments keeps the stored ones", () => {
  const p = planner();
  p.import({ routine: [], events: [event("new")], marks: [mark("new")] });
  assert.deepEqual(p.ids("bsd_marks_v1"), ["new"]);
  assert.deepEqual(p.ids("bsd_assignments_v1"), ["old"]);
});

test("a section with a missing list keeps the stored one", () => {
  const p = planner();
  p.window.Sessional.restoreBackup({ attendance: [], work: [work("quiz")] });
  const before = p.window.Sessional.getBackup().work.length;
  assert.equal(before, 1);
  p.import({ semesters: {}, sessional: { attendance: [] } });
  assert.equal(p.status.textContent, "Data imported successfully.");
  assert.equal(p.window.Sessional.getBackup().work.length, 1);
});

test("a damaged file is refused before anything is written", () => {
  const good = { events: [event("new")] };
  const bad = {
    "semesters not a record": { semesters: [] },
    "semesters null": { semesters: null },
    "unknown semester": { semesters: { L2T2: good, L9T9: good } },
    "semester null": { semesters: { L2T2: good, L2T1: null } },
    "marks null": { semesters: { L2T2: { ...good, marks: null } } },
    "marks an object": { semesters: { L2T2: { ...good, marks: {} } } },
    "null mark in a later semester": { semesters: { L2T1: good, L2T2: { marks: [null] } } },
    "assignment without a course": { semesters: { L2T2: { ...good, assignments: [{ id: "a", title: "A" }] } } },
    "assignment with a bad date": { semesters: { L2T2: { ...good, assignments: [{ ...task("a"), date: "2026-13-40" }] } } },
    "sessional null": { semesters: { L2T2: good }, sessional: null },
    "sessional list damaged": { semesters: { L2T2: good }, sessional: { work: null } },
    "tuitions damaged": { semesters: { L2T2: good }, tuitions: {} },
  };
  for (const [name, data] of Object.entries(bad)) {
    const p = planner();
    const before = plain(p.S.snapshot());
    p.import(data);
    assert.deepEqual(plain(p.S.snapshot()), before, name);
    assert.match(p.status.textContent, /Invalid|Unknown/, name);
    assert.equal(p.reloads.length, 0, name);
  }
});

test("Windows: success is reported only after the file is saved, in one save", async () => {
  let finish;
  const p = planner({ save: () => new Promise(resolve => { finish = resolve; }) });
  const changes = [];
  p.window.document.addEventListener("planner:store-change", e => changes.push(e.detail.key));
  await tick();
  const mirror = plain(Object.fromEntries(p.ls.map));
  p.import({ semesters: { L2T2: { events: [event("new")], marks: [mark("new")] } } });
  await tick();
  assert.equal(p.status.textContent, "Saving the imported data...");
  assert.deepEqual(plain(Object.fromEntries(p.ls.map)), mirror, "the mirror waits for the file");
  assert.deepEqual(changes, [], "sync waits for the file");
  finish();
  await tick();
  assert.equal(p.status.textContent, "Data imported successfully.");
  assert.equal(p.saves.length, 1);
  assert.deepEqual(JSON.parse(p.saves[0].data.bsd_marks_v1).map(x => x.id), ["new"]);
  assert.equal(p.ls.getItem("bsd_marks_v1"), p.S.getItem("bsd_marks_v1"));
  assert.equal(p.ls.getItem("bsd_store_rev"), String(p.saves[0].rev));
  assert.ok(changes.includes("bsd_marks_v1"));
});

test("Windows: a full disk puts the old planner back and never reports success", async () => {
  const p = planner({ save: () => { throw new Error("disk full"); } });
  const before = plain(p.S.snapshot());
  p.import({ semesters: { L2T2: { events: [event("new")], marks: [mark("new")] } } });
  await tick();
  assert.deepEqual(plain(p.S.snapshot()), before);
  assert.notEqual(p.status.textContent, "Data imported successfully.");
  assert.match(p.alerts[0], /put back as it was[\s\S]*disk full/);
  assert.equal(p.reloads.length, 1);
  // The reload boots with the same file: the old records must still be the ones shown.
  const mirror = Object.fromEntries(p.ls.map);
  const again = boot({ scripts: ["bsd-store.js"], storage: mirror, globals: {
    __BSD_STORE_BOOT__: { status: "ok", rev: 1, data: STORED }, __TAURI__: { core: { invoke: async () => {} } } } });
  assert.deepEqual(plain(again.window.BSDStore.snapshot()), before);
});

test("Windows: an import that fails halfway is put back without reaching the file", async () => {
  const p = planner({ save: () => {} });
  const before = plain(p.S.snapshot());
  p.window.TUITIONS = { getAll: () => [], setAll() { throw new Error("broken"); } };
  p.import({ semesters: { L2T2: { marks: [mark("new")] } }, tuitions: [] });
  await tick();
  assert.deepEqual(plain(p.S.snapshot()), before);
  for (const save of p.saves) assert.deepEqual(save.data, before);
  assert.match(p.alerts[0], /broken/);
});

test("Windows: when only the file holds the old planner, the app must be reopened", async () => {
  const p = planner({ save: () => { throw new Error("disk full"); } });
  p.ls.setItem = () => { throw new Error("quota"); };
  const before = plain(p.S.snapshot());
  p.import({ semesters: { L2T2: { marks: [mark("new")] } } });
  await tick();
  assert.match(p.alerts[0], /Close and reopen the app/);
  assert.equal(p.reloads.length, 0);
  assert.throws(() => p.S.setItem("bsd_marks_v1", "[]"));
  assert.deepEqual(plain(p.S.snapshot()), before);
});
