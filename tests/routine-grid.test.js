// The weekly table: which cell each class goes in and how many hours it covers.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

test("classes that share hours share one cell of the timetable", () => {
  const { PlannerBlood } = boot({ scripts: ["bsd-store.js"] }).window;
  const row = (id, date, start, end) => ({ id, date, day: 1, start, end });
  const { first, last, blocks } = JSON.parse(JSON.stringify(PlannerBlood.records(PlannerBlood.routine_span,
    [row("b", "d1", "10:00", "10:50"), row("a", "d1", "09:00", "10:30"), row("c", "d1", "11:00", "11:50"), row("late", "d2", "16:00", "18:30")])));
  assert.deepEqual([first, last], [8, 19]);
  assert.deepEqual(blocks, [
    { date: "d1", hour: 9, span: 2, rows: [1, 0] }, { date: "d1", hour: 11, span: 1, rows: [2] }, { date: "d2", hour: 16, span: 3, rows: [3] }]);
});
