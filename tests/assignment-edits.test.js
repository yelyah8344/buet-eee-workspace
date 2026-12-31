"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

test("assignment defaults count only this course and keep the live form record", () => {
  const { window } = boot();
  const app = window.__BSD_TEST__;
  app.addCourseAssignment("EEE 207", "Lab", "");
  const first = app.addCourseAssignment("EEE 205", "  ", "2026-02-29");
  assert.equal(first.title, "Assignment 1");
  assert.equal(first.date, "");
  assert.equal(app.getState().events.length, 0);
  const second = app.addCourseAssignment("EEE 205", "", "2028-02-29");
  assert.equal(second.title, "Assignment 2");
  assert.equal(app.saveAssignmentMeta(second.id, "  ", "2028-03-01"), true);
  assert.equal(second.date, "2028-03-01");
  assert.equal(app.saveAssignmentMark(second.id, "7", ""), true);
  assert.equal(second.total, "10");
  assert.equal(app.getState().marks[0].total, 10);
  assert.equal(app.saveAssignmentMark(second.id, "11", ""), false);
  assert.equal(second.earned, "7");
  assert.equal(app.getState().marks[0].earned, 7);
  app.removeCourseAssignment(second.id);
  const state = app.getState();
  assert.equal(state.assignments.length, 2);
  assert.equal(state.events.length, 0);
  assert.equal(state.marks.length, 0);
});

test("assistant removal only unlinks the exact assignment and rejects stale requests", () => {
  const { window } = boot();
  const item = { id: "a", course: "EEE 205" };
  const links = [{slotKey:"EEE 205::asgn::a"}, {slotKey:"EEE 205::asgn::ab"}, {id:"manual"}];
  const draft = { assignments:[item], events:links.slice(), marks:links.slice() };
  const action = { field:"assignments", record:JSON.stringify(item) };
  window.AssistantEdits.delete_record(draft, action);
  assert.equal(draft.assignments.length, 0);
  for (const rows of [draft.events, draft.marks]) {
    assert.equal(JSON.stringify(rows), JSON.stringify(links.slice(1)));
  }
  assert.throws(() => window.AssistantEdits.delete_record(draft, action), /changed/);
});
