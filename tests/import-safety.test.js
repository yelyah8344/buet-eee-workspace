// Importing a backup: incomplete files keep what they leave out, damaged files change nothing,
// and on Windows success is reported only once the data file is saved.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");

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

// `day` is the weekday of a weekly class; a class with a date is shown on that date.
const lesson = (id, day, more) => ({ id, course: "EEE 205", day, start: "09:00", end: "10:00", place: "", ...more });

test("a class on a day that is not a whole weekday is refused and the stored routine stays", () => {
  const storage = { ...STORED, bsd_routine_v1: JSON.stringify([lesson("old", 1)]) };
  for (const day of [2.5, -1, 7, "2", null]) {
    for (const data of [
      { semesters: { L2T2: { routine: [lesson("ok", 2), lesson("bad", day)] } } },
      { routine: [lesson("bad", day)], events: [], marks: [] },
    ]) {
      const p = planner({ storage });
      const before = plain(p.S.snapshot());
      p.import(data);
      assert.match(p.status.textContent, /Invalid routine entry/, String(day));
      assert.deepEqual(plain(p.S.snapshot()), before, String(day));
      assert.deepEqual(plain(p.window.__BSD_TEST__.getState().routine).map(x => x.id), ["old"]);
    }
  }
});

test("classes on every weekday and dated classes still import", () => {
  const p = planner();
  const routine = [0, 1, 2, 3, 4, 5, 6].map(day => lesson("d" + day, day));
  routine.push(lesson("extra", 3, { extra: true, date: "2026-12-02" }));
  p.import({ semesters: { L2T2: { routine } } });
  assert.equal(p.status.textContent, "Data imported successfully.");
  assert.deepEqual(p.read("bsd_routine_v1"), routine);
});

test("typed work not yet stored survives an import that fails halfway", () => {
  const p = planner();
  p.window.document.addEventListener("planner:save-work", () => p.S.setItem("bsd_laboratory_v1", "typed"));
  p.window.TUITIONS = { setAll() { throw new Error("broken"); } };
  p.import({ semesters: { L2T2: { marks: [mark("new")] } }, tuitions: [] });
  assert.equal(p.S.getItem("bsd_laboratory_v1"), "typed");
  assert.deepEqual(p.ids("bsd_marks_v1"), ["old"]);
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

test("an outdated tab refuses import before changing any lists or reloading", async () => {
  const p = planner();
  p.ls.setItem("bsd_marks_v1", JSON.stringify([mark("newer")]));
  p.import({ semesters: { L2T2: { marks: [], events: [] } } });
  await tick();
  assert.equal(p.S.status().problem, "outdated");
  assert.deepEqual(p.ids("bsd_marks_v1"), ["newer"]);
  assert.deepEqual(p.ids("bsd_events_v1"), ["old"]);
  assert.match(p.status.textContent, /reload/i);
  assert.equal(p.reloads.length, 0);
});

for (const legacy of [true, false]) {
  for (const [field, item] of Object.entries({
    routine: { id: "x", course: "EEE 205", day: 2, start: "09:00", end: "10:00" },
    events: event("x"), marks: mark("x"), assignments: task("x"),
  })) {
    test((legacy ? "legacy " : "") + field + " refuses duplicate IDs but accepts missing IDs", () => {
      const p = planner(), before = plain(p.S.snapshot());
      const load = row => {
        const record = { routine: [], events: [], marks: [], [field]: [row, row] };
        p.import(legacy ? record : { semesters: { L2T1: record } });
      };
      load(item);
      assert.match(p.status.textContent, new RegExp(field + ".*" + (legacy ? "L2T2" : "L2T1"), "i"));
      assert.deepEqual(plain(p.S.snapshot()), before);
      load({ ...item, id: undefined });
      assert.match(p.status.textContent, /success/);
      const ids = p.read("bsd_" + field + (legacy ? "_v1" : "_v1_L2T1")).map(r => r.id);
      assert.ok(ids[0] && ids[1] && ids[0] !== ids[1]);
    });
  }

  test("repair bad assignment scores in " + (legacy ? "legacy" : "semester") + " backups", () => {
    const p = planner();
    let question;
    p.window.confirm = text => { question = text; return true; };
    const row = {
      routine: [], events: [], marks: [{ ...mark("x"), slotKey: "EEE 205::asgn::0" }],
      assignments: [[25, 20], ["-1", 10], [1, 0], ["bad", ""], [11, ""], ["9", ""], [0, 10], ["", ""]]
        .map(([earned, total], i) => ({ ...task(String(i)), earned, total })),
    };
    p.import(legacy ? row : { semesters: { L2T2: row, L2T1: { marks: [{ ...mark("x"), slotKey: "EEE 205::asgn::1" }] } } });
    assert.match(question, /5 .*score/);
    assert.match(p.status.textContent, /5 .*score/);
    assert.deepEqual(p.read("bsd_assignments_v1").map(a => [a.earned, a.total]),
      [["1", "2"], ["", ""], ["", ""], ["", ""], ["", ""], ["9", ""], [0, 10], ["", ""]]);
  });
}

function dirtyNotebook(full) {
  const document = stub(), nodes = {}, listeners = {}, status = {};
  document.getElementById = id => {
    if (id === "status") return status;
    if (!nodes[id]) {
      const node = nodes[id] = stub();
      node.value = "";
      node.on = {};
      node.addEventListener = (type, fn) => { node.on[type] = fn; };
    }
    return nodes[id];
  };
  document.addEventListener = (type, fn) => (listeners[type] ||= []).push(fn);
  document.dispatchEvent = e => { for (const fn of listeners[e.type] || []) fn(e); };
  let file;
  const { window, localStorage } = boot({ scripts: [...SCRIPTS, "notebooks.js"], storage: STORED, globals: {
    document, crypto, LearnUI: { md: stub }, Blob: class { constructor([json]) { file = JSON.parse(json); } },
    FileReader: class { readAsText(text) { this.onload({ target: { result: text } }); } },
  } });
  nodes["notebooks-new"].on.click();
  nodes["notebooks-body"].on.input({ target: { value: "Just typed" } });
  if (full) localStorage.setItem = () => { throw Object.assign(Error("full"), { name: "QuotaExceededError" }); };
  return { api: window.__BSD_TEST__, status, file: () => file, store: window.BSDStore };
}

test("import stops if a notebook page cannot be saved", () => {
  const p = dirtyNotebook(true), before = plain(p.store.snapshot());
  p.api.importData(JSON.stringify({ version: 1, semesters: { L2T2: { marks: [] } } }));
  assert.match(p.status.textContent, /save or close your notes page/i);
  assert.deepEqual(plain(p.store.snapshot()), before);
});

for (const full of [true, false]) {
  test("export with a dirty notebook, storage full " + full, () => {
    const p = dirtyNotebook(full);
    p.api.exportData();
    assert.ok(p.file());
    if (full) assert.match(p.status.textContent, /notes page/);
    else assert.equal(p.file().notebooks.notes[0].body, "Just typed");
  });
}

test("file mode saves an assignment and its deadline in one call", async () => {
  const p = planner({ save: () => true });
  await tick();
  p.saves.length = 0;
  p.window.__BSD_TEST__.addCourseAssignment("EEE 205", "Lab", "2026-12-30");
  await tick();
  assert.equal(p.saves.length, 1);
  for (const key of ["bsd_assignments_v1", "bsd_events_v1"]) assert.equal(JSON.parse(p.saves[0].data[key]).length, 2);
});

for (const legacy of [true, false]) {
  test("conflicting valid linked scores and due dates are disclosed and reconciled, legacy=" + legacy, () => {
    const p = planner(), slotKey = "EEE 205::asgn::x";
    const row = { routine: [], assignments: [{ ...task("x"), date: "2026-12-28", earned: "8", total: "10" }],
      marks: [{ ...mark("m"), slotKey, earned: 4, total: 10 }],
      events: [{ ...event("e"), type: "assignment", slotKey, date: "2026-12-30" }] };
    const backup = legacy ? row : { semesters: { L2T2: row } };
    let prompt;
    p.window.confirm = message => { prompt = message; return false; };
    p.import(backup);
    assert.match(prompt, /Linked marks.*conflicting assignment deadline/);
    assert.deepEqual(p.ids("bsd_assignments_v1"), ["old"]);
    p.window.confirm = () => true;
    p.import(backup);
    const [a] = p.read("bsd_assignments_v1");
    assert.deepEqual([a.earned, a.total, a.date], ["4", "10", "2026-12-30"]);
    p.import({ semesters: { L2T2: { marks: [{ ...mark("m"), slotKey }] } } });
    assert.match(p.status.textContent, /Conflicting partial backup/);
    assert.equal(p.read("bsd_marks_v1")[0].earned, 4);
  });
}
