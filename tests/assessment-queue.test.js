"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

test("assessmentQueue sorts work into late, upcoming and waiting for marks", () => {
  const { window } = boot();
  const event = (id, type, date, slotKey) => ({ id, type, date, slotKey, course: "EEE 205", title: id });
  const queue = window.PlannerTools.assessmentQueue({
    sem: "L2T2",
    assignments: [{ id: "done", course: "EEE 205", done: true }],
    marks: [{ slotKey: "EEE 205::ct::1" }, { slotKey: "EEE 205::asgn::scored" }],
    events: [
      event("later", "exam", "2027-02-01"),
      event("today", "ct", "2027-01-10", "EEE 205::ct::3"),
      event("held", "ct", "2027-01-05", "EEE 205::ct::2"),
      event("marked", "ct", "2027-01-02", "EEE 205::ct::1"),
      event("late", "assignment", "2027-01-08", "EEE 205::asgn::late"),
      event("scored", "assignment", "2027-01-08", "EEE 205::asgn::scored"),
      event("done", "assignment", "2027-01-08", "EEE 205::asgn::done"),
      event("old", "other", "2027-01-01")
    ]
  }, "2027-01-10");
  const ids = list => list.map(e => e.id).join();
  assert.equal(ids(queue.late), "late");
  assert.equal(ids(queue.upcoming), "today,later");
  assert.equal(ids(queue.unmarked), "held");
});

test("Blood keeps same-time stable order and filters completed labs before deadline limits", () => {
  const { window } = boot();
  const S = window.Sessional;
  const item = S.addWork({ sem: "L2T2", course: "EEE 208", kind: "quiz" });
  S.updateWork(item.id, { done: true });
  const date = "2027-01-01";
  const events = [
    { date, slotKey: S.workKey(item), type: "lab" },
    { date, type: "exam" },
    { date, time: "09:30", type: "ct" },
    { date, time: "09:30", type: "assignment" },
    { date: "2027-02-29", type: "ct" }
  ];
  const queue = window.PlannerTools.assessmentQueue({ sem: "L2T2", events, marks: [], assignments: [] }, date);
  assert.equal(queue.upcoming.length, 3);
  assert.equal(queue.upcoming[0], events[2]);
  assert.equal(queue.upcoming[1], events[3]);
  assert.equal(queue.upcoming[2], events[1]);
});
