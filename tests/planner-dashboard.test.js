"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { boot, ROOT } = require("./harness");
const scripts = ["bsd-store.js", "planner-tools.js", "planner-dashboard.js"];
const plain = value => JSON.parse(JSON.stringify(value));

test("dashboard work merges linked records and retains undated unfinished items", () => {
  const { window } = boot({ scripts });
  const assignments = [
    { id: "a", course: "EEE 205", title: "Problem set", date: "2026-12-20", done: false },
    { id: "b", course: "EEE 205", title: "Reading submission", date: "", done: false },
    { id: "c", course: "EEE 205", title: "Submitted worksheet", date: "2026-12-12", done: true },
  ];
  const reports = [
    { id: "r", course: "EEE 206", title: "Lab report", date: "2026-12-10", done: false },
    { id: "s", course: "EEE 206", title: "Submitted report", date: "2026-12-11", done: true },
  ];
  const pending = [
    { id: "e1", type: "assignment", slotKey: "EEE 205::asgn::a", course: "EEE 205", title: "Problem set", date: "2026-12-20", time: "10:00" },
    { id: "e2", type: "assignment", slotKey: "EEE 205::asgn::c", course: "EEE 205", title: "Submitted worksheet", date: "2026-12-12" },
    { id: "e3", type: "assignment", slotKey: "EEE 206::sess::r", course: "EEE 206", title: "Lab report", date: "2026-12-10" },
    { id: "e4", type: "assignment", slotKey: "EEE 206::sess::s", course: "EEE 206", title: "Submitted report", date: "2026-12-11" },
    { id: "ct", type: "ct", course: "EEE 205", title: "CT 2", date: "2026-12-21" },
  ];
  const items = plain(window.PlannerDashboard.workItems({ assignments }, pending, reports));
  assert.deepEqual(items.map(item => [item.title, item.kind]), [
    ["Lab report", "Lab report"], ["Problem set", "Assignment"], ["Reading submission", "Assignment"],
  ]);
  assert.equal(items[1].time, "10:00");
});

test("dashboard course progress counts done and review topics, and leaves out courses without topics", () => {
  const { window } = boot({ scripts });
  const courses = [{ code: "EEE 205", name: "Energy Conversion II" }, { code: "EEE 206", name: "Energy Conversion II Lab" }];
  const outline = [{ code: "EEE 205", topics: [{ section: "1.1" }, { section: "1.2" }, { section: "1.3" }] }];
  const progress = window.PlannerDashboard.courseProgress({ sem: "L2T2", courses }, outline,
    (_, section) => ({ "1.1": "ready", "1.2": "review" })[section]);
  assert.deepEqual(plain(progress.map(item => [item.code, item.topics, item.done, item.review])),
    [["EEE 205", 3, 1, 1]]);
});

test("planner backups retain saved study plans without including them in Assistant context", () => {
  const plan = { sem: "L2T2", course: "EEE 205", event: "exam", files: ["one", "two"],
    days: 3, minutes: 30, done: [1] };
  const { window } = boot({ scripts, storage: { bsd_planner_tools_v1: JSON.stringify({ plans: [plan] }) } });
  assert.deepEqual(plain(window.PlannerTools.getBackup().plans), [plan]);
  const snapshot = { sem: "L2T2", routine: [], assignments: [], events: [] };
  assert.equal(Object.hasOwn(window.PlannerTools.assistantContext(snapshot), "studyPlans"), false);
});

test("dashboard boxes swap places, and a saved order survives missing, unknown and damaged entries", () => {
  const ids = ["work", "exams", "recent"];
  const load = storage => boot({ scripts, storage }).window.PlannerDashboard;
  const order = saved => plain(load({ bsd_dashboard_v1: saved }).savedOrder(ids));
  assert.deepEqual(plain(load({}).swapped(ids, "work", "recent")), ["recent", "exams", "work"]);
  assert.deepEqual(plain(load({}).savedOrder(ids)), ids);
  assert.deepEqual(order('["recent","today","work","recent"]'), ["recent", "work", "exams"]);
  assert.deepEqual(order("{broken"), ids);
});

test("every Dashboard box starts hidden, and an empty one can be filled from a button", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const boxes = [...html.matchAll(/<\w+ class="card" data-box="(\w+)"([^>]*)>/g)];
  assert.ok(boxes.every(([, , rest]) => rest.includes(" hidden")));
  const fills = [...html.matchAll(/data-fills="([^"]+)"/g)].flatMap(match => match[1].split(" "));
  // Course progress fills itself from the term's Study topics.
  assert.deepEqual(boxes.map(match => match[1]).filter(id => id !== "courses").sort(), fills.sort());
});

test("planner preferences preserve extensions and reject malformed legacy rows", () => {
  const p = { sem: "L2T2", course: "EEE 205", event: "exam", files: ["set"], days: 3, minutes: 30,
    done: [0, -1, 1.5, "2", 2, 3], note: { custom: true } };
  const g = { sem: p.sem, course: p.course, bestCt: 2, ctTarget: 70, extra: 123 };
  const changes = [{ sem: p.sem, id: "a", originalDate: "2027-02-01", cancelled: true, extra: 1 }];
  const input = {
    plans: [p, { ...p, days: 15 }, { ...p, done: "bad" }, { ...p, files: [3] }],
    grades: [{ ...g, ctPoints: 22 }, { ...g, bestCt: "2" }, { ...g, bestCt: 2.5 }],
    changes: [...changes, { ...changes[0], originalDate: "2027-02-30" }],
    reminders: { classes: "true", tests: true, assignments: 1, bad: true }
  };
  const { window } = boot({ scripts, storage: { bsd_planner_tools_v1: JSON.stringify(input) } });
  assert.deepEqual(plain(window.PlannerTools.getBackup()), {
    changes, plans: [{ ...p, done: [0, 2] }], grades: [g],
    reminders: { classes: false, tests: true, assignments: false, tuitions: false }
  });
});
