"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness.js");

const { window } = boot({ scripts: ["planner-tools.js", "planner-week.js"] });
const row = (id, day, start, end) => ({ id, course: "EEE 205", day, start, end, place: "" });
const plan = (routine, today) => window.PlannerWeek.weekPlan({ sem: "L2T2", routine }, today);
const dates = result => result.days.map(day => day.date).join(" ");

test("the week runs Saturday to Wednesday and spans 8 to 5 at least", () => {
  const result = plan([row("a", 1, "09:00", "09:50")], "2026-12-21");
  assert.equal(dates(result), "2026-12-19 2026-12-20 2026-12-21 2026-12-22 2026-12-23");
  assert.deepEqual([result.from, result.to, result.count], [8, 17, 1]);
});

test("a free Thursday shows the coming week, a Thursday with a class stays", () => {
  assert.equal(plan([row("a", 1, "09:00", "09:50")], "2026-12-24").days[0].date, "2026-12-26");
  const busy = plan([row("a", 4, "07:30", "18:10")], "2026-12-24");
  assert.equal(busy.days[0].date, "2026-12-19");
  assert.equal(busy.days.at(-1).date, "2026-12-24");
  assert.deepEqual([busy.from, busy.to], [7, 19]);
});

test("an empty timetable still gives five days", () => {
  assert.deepEqual([plan([], "2026-12-21").days.length, plan([], "2026-12-21").count], [5, 0]);
});
