// Routine screenshots: the grid is found in the pixels, then each cell is read from its OCR words.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const core = boot({ scripts: ["planner-tools.js"] }).window.PlannerBlood;
const plain = value => JSON.parse(JSON.stringify(value));

// A header row and two day rows, a day column and three periods. The first class spans two periods.
function screenshot() {
  const w = 340, h = 180, px = new Uint8Array(w * h * 4).fill(255);
  const box = (x0, y0, x1, y1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  };
  for (const y of [12, 42, 102, 162]) box(12, y, 314, y + 2);
  for (const x of [12, 72, 312]) box(x, 12, x + 2, 164);
  box(152, 12, 154, 42);
  box(232, 12, 234, 164);
  box(152, 102, 154, 164);
  box(100, 60, 130, 70);
  box(260, 120, 290, 130);
  return { px, w, h };
}

const word = (text, x, y) => ({ text, x, y, w: 20, h: 12 });

test("a timetable grid keeps joined periods together and skips empty cells", () => {
  const { px, w, h } = screenshot();
  const grid = core.read(core.scan_grid, px, w, h);
  assert.equal(grid.numPeriods, 3);
  assert.equal(grid.numDayRows, 2);
  assert.deepEqual(plain(grid.cells.map(c => [c.dayRow, c.colStart, c.colEnd])), [[0, 0, 1], [1, 2, 2]]);
  assert.equal(core.read(core.scan_grid, new Uint8Array(w * h * 4).fill(255), w, h), null);
  assert.equal(core.read(core.scan_grid, px, w + 1, h), null);
});

test("misread cells give the course, room, subgroup and time", () => {
  const { px, w, h } = screenshot();
  const grid = core.read(core.scan_grid, px, w, h);
  const [first, second] = grid.cells;
  const result = core.records(core.read_scan, {
    grid,
    courses: ["EEE 206", "EEE 205"],
    crops: [
      { id: "full", width: w * 2, height: h * 2, words: [word("L-2/T-2", 0, 0), word("8.00-8:80", 200, 50), word("900", 340, 50), word("950", 380, 50), word("2:00", 500, 50)] },
      { id: "day_0", width: 100, height: 100, words: [word("Sun", 10, 10)] },
      { id: first.id, width: 500, height: 200, words: [word("Cl/C2", 20, 20), word("@23S", 300, 20), word("ccc", 180, 90), word("20s", 220, 90), word("ABC", 200, 160)] },
      { id: second.id, width: 300, height: 200, words: [word("Consultation", 100, 20), word("EEE", 100, 90), word("206", 140, 90)] },
    ],
  });
  assert.equal(result.detectedSemester, "L2T2");
  assert.deepEqual(plain(result.groups), ["C1", "C2"]);
  assert.deepEqual(plain(result.entries.map(e => [e.course, e.day, e.start, e.end, e.place, e.checked])), [
    ["EEE 205", 0, "08:00", "09:50", "R235 (C1/C2)", true],
    ["EEE 206", 1, "14:00", "14:50", "Consultation", false],
  ]);
});
