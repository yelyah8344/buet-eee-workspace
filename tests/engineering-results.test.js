"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../web/scripts/planner-blood");
const screen = (op, input) => PlannerBlood.records(PlannerBlood.screen_tool, { op, ...input });
const result = (panel, fields) => screen("engineeringResult", { panel, fields });
const words = node => typeof node === "string" ? node : node[2].map(words).join("");

test("one engineering reply includes pods, data, chart options and status", () => {
  const reply = result("math", { query: "differentiate x^2" });
  assert.deepEqual(reply.view.map(node => node[1].class), Array(4).fill("ask-pod"));
  assert.deepEqual(reply.view.map(node => words(node[2][0])), ["Your question", "Result", "The derivative", "The function"]);
  assert.equal(reply.status, 'Add "at x = 2" to get a number.');
  assert.deepEqual(reply.charts.map(c => [c.xLabel, c.zeroLines, c.height, c.points[0]]),
    [["x", true, 180, [-5, -10]], ["x", true, 180, [-5, 25]]]);
  const control = result("control", { gain: "0", frequency: "5", damping: "0" });
  assert.equal(control.charts.length, 1);
  assert.equal(control.status, "Undamped. The poles lie on the imaginary axis. Zero gain has no finite dB magnitude.");
  assert.equal(control.copies[0][1]["aria-label"], "Copy System poles as TSV");
});

test("matrix replies keep walkthrough order, exact fractions and stale-result policy", () => {
  const reply = result("matrix", { operation: "inverse", matrixA: "3 0\n0 2" });
  assert.equal(reply.view[0][0], "details");
  assert.equal(reply.view[0][1].open, true);
  assert.ok(reply.steps.length > 1);
  assert.match(words(reply.view.at(-1)), /1\/3.*1\/2/);
  assert.equal(result("matrix", { operation: "inverse", matrixA: "bad" }).clear, true);
  assert.deepEqual(screen("engineeringResult", { panel: "control", label: '<&"', invalid: "Required" }),
    { error: '<&": Required', clear: false });
});

test("matrix paste respects square and locked dimensions, tabs, overflow and expressions", () => {
  const grid = data => screen("engineering", { part: "gridEdit", name: "A", rows: 1, cols: 1,
    maxRows: 3, maxCols: 3, cells: [["1"]], ...data });
  assert.equal(grid({ paste: "1/2" }), null);
  const block = grid({ paste: "1/2\t\t3\n4 5", lockSquare: true });
  assert.equal(block.source, "0.5 0 3\n4 5 0\n0 0 0");
  assert.equal(block.view.cells[1][1].value, "");
  const fixed = grid({ paste: 'a <&"\t2;3', lockRows: true, lockCols: true });
  assert.equal(fixed.view.cells[0][1].value, 'a <&"');
  assert.equal(fixed.source, 'a_<&"');
  assert.equal(fixed.view.note, "Some pasted values did not fit in A and were left out.");
});
