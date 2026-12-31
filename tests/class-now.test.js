// Weekly routine headline and red block: the class running now, or else the next one.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { classNow } = boot({ scripts: ["bsd-store.js", "planner-tools.js"] }).window.PlannerTools;
const entry = (course, date, start, end) => ({ course, date, start, end });
const week = [
  entry("B", "2026-12-20", "09:00", "09:50"),
  entry("A", "2026-12-19", "08:00", "08:50"),
];

test("classNow finds the running class, then the next, then nothing", () => {
  const at = (date, time) => { const n = classNow(week, date, time); return n && n.entry.course + (n.on ? " on" : " next"); };
  assert.equal(at("2026-12-19", "07:59"), "A next");
  assert.equal(at("2026-12-19", "08:00"), "A on");
  assert.equal(at("2026-12-19", "08:50"), "B next");
  assert.equal(at("2026-12-20", "09:50"), null);
});

test("ongoing selection is stable for tied starts and returns the original object", () => {
  const a = entry("A", "2027-01-02", "08:00", "09:00");
  const b = entry("B", "2027-01-02", "08:00", "10:00");
  assert.equal(classNow([a, b], a.date, "08:15").entry, a);
  assert.equal(classNow([a, b], a.date, "09:00").entry, b);
  assert.equal(classNow([], a.date, "08:15"), null);
});
