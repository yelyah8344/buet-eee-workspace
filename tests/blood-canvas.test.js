"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../web/scripts/planner-blood");
const plan = (spec, extra) => PlannerBlood.ask("screen_tool", "canvas", {
  width: 480, ink: "#111", trace: "#234", grid: "#eee", bg: "#fff", spec, ...extra
});
const labels = drawing => drawing.commands.filter(c => c[0] === "fillText").map(c => c[1]);

test("Blood plans the axes, gaps, area, markers and cursor in drawing order", () => {
  const spec = { points: [[0, 1], [1, null], [2, -1]], zeroLines: true, area: [0, 2], cursor: 1,
    xLabel: '<&"', markers: [{ x: 1, y: 0, kind: "circle" }] };
  const drawing = plan(spec);
  assert.equal(drawing.height, 216);
  assert.deepEqual(drawing.xDrawn, [0, 2]);
  assert.equal(labels(drawing)[1], '<&"');
  assert.ok(drawing.commands.some(c => c[0] === "setLineDash" && c[1].join() === "4,4"));
  const i = drawing.commands.findIndex(c => c[0] === "fill");
  assert.deepEqual(drawing.commands.slice(i + 6, i + 9).map(c => c[0]), ["moveTo", "moveTo", "stroke"]);
  assert.deepEqual(drawing.commands.at(-3), ["arc", 263, 100, 4.2, 0, 2 * Math.PI]);
  assert.equal(plan(spec, { width: 74 }), null);
  assert.deepEqual(plan({ xy: true, points: [[null, null]] }).commands, []);
});

test("timing, electric field and antenna diagrams include CSS heights and original annotations", () => {
  const timing = plan({ kind: "timing", data: { cycles: 2, signals: [{ name: "Q", kind: "state", values: [1, 0, 1] }] } });
  assert.equal(timing.height, 114);
  assert.deepEqual(labels(timing), ["t0", "t1", "Final", "CLK", "Q"]);
  const field = plan({ kind: "fieldmap", data: { grid: [], span: 2, gridN: 5,
    sources: [{ x: 0, y: 0, value: -1 }], probe: { x: 1, y: 1 } } });
  assert.equal(field.height, 340);
  assert.deepEqual(labels(field), ["-2 m", "0", "+2 m", "+2", "0", "-2", "-"]);
  assert.deepEqual(field.commands.at(-2).slice(0, 4), ["arc", 313, 91, 5]);
  const polar = plan({ kind: "polar", data: { polarPoints: [{ db: 0, deg: 0 }] } });
  assert.deepEqual(polar.commands.slice(-3), [["moveTo", 240, 28], ["closePath"], ["stroke"]]);
  assert.deepEqual(labels(polar), ["0 dB", "-10", "-20", "0 deg", "90 deg", "180 deg", "270 deg"]);
});

test("Numeric Lab plans log ticks, clipping, dark colors, markers and a measured legend", () => {
  const drawing = plan({ kind: "numlab", grid: [1, 1], axes: { 1: {
    series: [{ kind: "loglog", x: [0, 1, 10, 100], y: [1, 10, 100, 1000], spec: "r--x" }],
    title: 'x < y & "z"', xlabel: "x", ylabel: "y", legend: ["Measured"], grid: true,
  } } }, { space: 330, widths: { 1: [60] }, dark: true, surface: "#000" });
  assert.equal(drawing.height, 330);
  assert.deepEqual(drawing.commands[1], ["fillRect", 0, 0, 480, 330]);
  assert.deepEqual(labels(drawing).slice(0, 6), ['x < y & "z"', "y", "x", "1", "10", "100"]);
  const clip = drawing.commands.findIndex(c => c[0] === "clip");
  assert.deepEqual(drawing.commands[clip + 1], ["fillStyle", "#ef8391"]);
  assert.deepEqual(drawing.commands[clip + 4], ["setLineDash", [6, 4]]);
  assert.deepEqual(drawing.commands.at(-1), ["fillText", "Measured", 384, 53, 64]);
});

test("CGPA bars retain accessible tabs, grade selection and target placement", () => {
  const terms = [
    { sem: "L1T1", label: 'One <&"', courses: [{ code: "A", theory: true, grade: "A+" }, { code: "B", grade: "C" }] },
    { sem: "L1T2", label: "Two", courses: [{ code: "C", grade: "" }] },
  ];
  const { chart, panel, headline } = PlannerBlood.ask("screen_tool", "cgResults", { terms, target: 3.5, grades: ["A+", "C"] });
  assert.equal(headline, "Your CGPA is 3.42.");
  assert.equal(chart[0][1]["aria-label"], 'One <&", GPA 3.42');
  assert.equal(chart[0][1].style, "--v:" + (15.375 / 4.5 / 4));
  assert.equal(chart[0][1].do.keydown[1].ArrowRight, "L1T2");
  assert.equal(chart[1][1]["aria-label"], "Two, no grades");
  assert.equal(chart[2][1].style, "--v:0.875");
  const select = panel[0][2][1][2][0][2][1][2][0][2][3][2][0];
  assert.equal(select[1].value, "A+");
  assert.equal(select[2][0][1].value, "");
});
