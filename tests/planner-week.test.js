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

test("the Blood board keeps a moved Friday lab during a break and includes its end hour", () => {
  const changes = [{ id: "lab", sem: "L2T2", originalDate: "2027-02-20", date: "2027-03-05",
    start: "15:00", end: "18:10", place: "Lab 2" }];
  const h = boot({ scripts: ["bsd-store.js", "planner-tools.js", "term-calendar.js", "planner-week.js"],
    storage: { bsd_planner_tools_v1: JSON.stringify({ changes }) } });
  const snapshot = { sem: "L2T2", routine: [row("lab", 6, "08:00", "10:50")] };
  const result = h.window.PlannerWeek.weekPlan(snapshot, "2027-03-05");
  assert.equal(result.days[0].date, "2027-02-27");
  assert.equal(result.days.at(-1).date, "2027-03-05");
  assert.equal(result.days.at(-1).classes[0].place, "Lab 2");
  assert.equal(result.count, 1);
  assert.equal(result.to, 19);
  assert.equal(h.window.PlannerTools.weekBoard(snapshot, "2027-03-05").picked, "2027-03-05");
});
