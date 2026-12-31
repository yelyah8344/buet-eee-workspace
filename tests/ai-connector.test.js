// The AI connector device half: prepare() dedupe and undo, the copy allowlist and
// the export exclusion. Each test boots a fresh planner; "devices" share storage.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const SCRIPTS = ["bsd-store.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js", "planner-actions.js", "assistant-nlu.js", "assistant.js", "ai-connector.js"];
const plain = value => JSON.parse(JSON.stringify(value));

test("the study address copies without a planner account on web and desktop", async () => {
  for (const web of [true, false]) {
    const fields = {};
    let copied;
    boot({ scripts: ["ai-connector.js"], globals: {
      PLANNER_WEB: web, location: { origin: "https://planner.test" },
      navigator: { clipboard: { writeText(text) { copied = text; } } },
      document: { getElementById(id) { return fields[id] ||= { addEventListener(name, fn) { this[name] = fn; } }; } }
    } });
    await fields["ai-study-copy"].click();
    assert.equal(copied, (web ? "https://planner.test" : "https://workspace.bueteee.workers.dev") + "/study");
    assert.equal(fields["ai-study-status"].textContent, "Address copied.");
  }
});

const device = (storage = {}) => boot({ scripts: SCRIPTS, storage: { bsd_active_sem_v1: "L2T2", ...storage } });
const markChange = id => ({ id, app: "claude", sem: "L2T2", actions: [{ type: "record_mark", course: "EEE 207", slotKind: "ct", slotNumber: 1, earned: 16 }] });

test("a change is applied once when two devices share the log", () => {
  const a = device();
  const entry = a.apply("L2T2", [], { change: markChange("c1") });
  assert.ok(entry, "first device applied it");
  assert.equal(a.snapshot().marks.length, 1);

  const b = device({ ...Object.fromEntries(a.localStorage.map) }); // same log, same planner
  assert.equal(b.apply("L2T2", [], { change: markChange("c1") }), undefined, "second device skips it");
  assert.equal(b.snapshot().marks.length, 1, "and does not apply it twice");
});

test("a lost ack does not double the change", () => {
  const h = device();
  h.apply("L2T2", [], { change: markChange("c1") });
  assert.equal(h.apply("L2T2", [], { change: markChange("c1") }), undefined);
  assert.equal(h.snapshot().marks.length, 1);
  assert.equal(JSON.parse(h.localStorage.map.get("bsd_ai_log_v1")).length, 1);
});

test("undo works after a reload", () => {
  const a = device();
  a.apply("L2T2", [], { change: markChange("c1") });
  assert.equal(a.snapshot().marks.length, 1);

  const b = device(Object.fromEntries(a.localStorage.map)); // the reload
  const entry = b.apply("L2T2", [], { undo: "c1" });
  assert.ok(entry.undone);
  assert.equal(b.snapshot().marks.length, 0);
  assert.equal(JSON.parse(b.localStorage.map.get("bsd_ai_log_v1"))[0].undone, true);
});

test("undo is refused once a touched record changed again", () => {
  const h = device();
  h.apply("L2T2", [], { change: markChange("c1") });
  // a second change to the same slot updates the mark (same id) and reloads it in memory
  h.apply("L2T2", [], { change: { id: "c2", app: "claude", sem: "L2T2", actions: [{ type: "record_mark", course: "EEE 207", slotKind: "ct", slotNumber: 1, earned: 19 }] } });
  assert.throws(() => h.apply("L2T2", [], { undo: "c1" }), /changed again/);
  assert.equal(h.snapshot().marks[0].earned, 19);
});

test("a change for another semester is logged as an error, not applied", () => {
  const h = device();
  const entry = h.apply("L2T2", [], { change: Object.assign(markChange("c1"), { sem: "L3T1" }) });
  assert.match(entry.error, /another semester/);
  assert.equal(h.snapshot().marks.length, 0);
  assert.equal(JSON.parse(h.localStorage.map.get("bsd_ai_log_v1"))[0].error, entry.error);
});

test("undo waits for the semester the change was made in", () => {
  const a = device();
  a.apply("L2T2", [], { change: markChange("c1") });
  const b = device({ ...Object.fromEntries(a.localStorage.map), bsd_active_sem_v1: "L3T1" });
  assert.throws(() => b.apply("L3T1", [], { undo: "c1" }), /Switch back/);
});

const ROUTINE = JSON.stringify([{ id: "r1", course: "EEE 205", day: 0, start: "10:00", end: "10:50", place: "" }]);

test("a delete is applied only with confirmation, and Undo brings the class back", () => {
  const h = device({ bsd_routine_v1: ROUTINE });
  const del = { id: "c1", app: "Claude", sem: "L2T2", receipt: "10:00 · EEE 205", actions: [{ type: "delete_item", id: "r1" }] };
  assert.match(h.apply("L2T2", [], { change: del }).error, /confirmation/);
  assert.equal(h.snapshot().routine.length, 1);
  h.apply("L2T2", [], { change: { ...del, id: "c2" }, confirmed: true });
  assert.equal(h.snapshot().routine.length, 0);
  h.apply("L2T2", [], { undo: "c2" });
  assert.deepEqual(plain(h.snapshot().routine), JSON.parse(ROUTINE));
});

test("Keep changes nothing and is remembered", () => {
  const h = device({ bsd_routine_v1: ROUTINE });
  const change = { id: "c1", app: "Claude", sem: "L2T2", receipt: "10:00 · EEE 205", actions: [{ type: "delete_item", id: "r1" }] };
  assert.equal(h.apply("L2T2", [], { change, keep: true }).kept, true);
  assert.equal(h.snapshot().routine.length, 1);
  assert.equal(h.apply("L2T2", [], { change, confirmed: true }), undefined);
});

test("cancelling two dates of one weekly class can be undone one at a time", () => {
  const h = device({ bsd_routine_v1: ROUTINE });
  const cancel = (id, originalDate) => h.apply("L2T2", [], { change: { id, app: "Claude", sem: "L2T2", receipt: "x",
    actions: [{ type: "cancel_class", course: "EEE 205", originalDate }] } });
  assert.equal(cancel("c1", "2027-01-10").error, undefined);
  assert.equal(cancel("c2", "2027-01-17").error, undefined);
  h.apply("L2T2", [], { undo: "c1" });
  const changes = h.window.PlannerTools.getBackup().changes;
  assert.deepEqual(plain(changes.map(x => x.originalDate)), ["2027-01-17"]);
});

test("the copy has only the allowed fields, never marks", () => {
  const h = device({
    bsd_assignments_v1: JSON.stringify([{ course: "EEE 205", title: "PS3 to sir@buet.ac.bd", date: "", earned: 8, total: 10, done: false }]),
    bsd_marks_v1: JSON.stringify([{ id: "m1", course: "EEE 207", title: "CT 1", earned: 16, total: 20 }]),
    bsd_events_v1: JSON.stringify([{ id: "e1", course: "EEE 205", type: "seminar", title: "Talk", date: "2027-01-10", secret: "no" }]),
  });
  const id = () => JSON.parse(h.localStorage.map.get("bsd_assignments_v1"))[0].id;
  h.apply("L2T2", [], { ids: true });
  assert.ok(id());
  const kept = id();
  assert.equal(h.apply("L2T2", [], { ids: true }), undefined);
  assert.equal(id(), kept);
  const copy = plain(h.window.PlannerAI.buildCopy(h.snapshot()));
  assert.deepEqual(Object.keys(copy).sort(), ["assignments", "changes", "classDates", "courses", "events", "routine", "sem"]);
  assert.deepEqual(copy.assignments, [{ id: kept, course: "EEE 205", title: "PS3 to [email]", date: "", done: false }]);
  assert.deepEqual(copy.events, [{ id: "e1", course: "EEE 205", type: "other", title: "Talk", date: "2027-01-10", time: "", place: "" }]);
  assert.doesNotMatch(JSON.stringify(copy), /earned|total|EEE 207.*\b16\b/);
});

test("the JSON export excludes the AI log", () => {
  let exported = "";
  const h = boot({
    scripts: SCRIPTS, storage: { bsd_active_sem_v1: "L2T2" },
    globals: { Blob: class { constructor(parts) { exported = parts.join(""); } } },
  });
  h.apply("L2T2", [], { change: markChange("c1") });
  assert.ok(h.localStorage.map.has("bsd_ai_log_v1"));
  h.window.__BSD_TEST__.exportData();
  assert.ok(exported.includes("Recorded mark") === false);
  assert.equal(exported.includes("bsd_ai_log_v1"), false);
});

for (const once of [false, true]) {
  test("changing a " + (once ? "one-day date" : "weekly weekday") + " drops old exceptions and AI undo restores them", () => {
    const mon = "2027-01-11", tue = "2027-01-12";
    const row = { ...JSON.parse(ROUTINE)[0], day: 1, ...(once ? { date: mon } : {}) };
    const changes = [{ id: row.id, sem: "L2T2", originalDate: mon, cancelled: true }];
    if (!once) changes.push({ id: row.id, sem: "L2T2", originalDate: "2027-01-18", date: "2027-01-20", start: "13:00", end: "14:00", place: "" });
    const h = device({ bsd_routine_v1: JSON.stringify([row]), bsd_planner_tools_v1: JSON.stringify({ changes }) });
    const action = { type: "update_item", id: row.id, ...(once ? { date: tue } : { weekday: 2 }) };
    const entry = h.apply("L2T2", [], { change: { id: "edit", sem: "L2T2", app: "Claude", actions: [action] } });
    assert.match(entry.receipt, /one-day change.*removed/);
    assert.equal(h.snapshot().routine[0].day, 2);
    assert.deepEqual(plain(h.window.PlannerTools.getBackup().changes), []);
    h.apply("L2T2", [], { undo: "edit" });
    assert.deepEqual(plain(h.snapshot().routine), [row]);
    assert.deepEqual(plain(h.window.PlannerTools.getBackup().changes), changes);
  });
}
