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

// The frame is flush with the crop. A wide lab is divided between two groups.
// Stripes simulate a line of dense type within the neighbouring lecture.
function themedGrid(paper, rule) {
  const w = 401, h = 241, px = new Uint8Array(w * h * 4);
  for (let i = 0; i < px.length; i += 4) px.set([...paper, 255], i);
  function line(x, y, width, height) {
    for (let j = y; j < y + height; j++) {
      for (let i = x; i < x + width; i++) px.set(rule, (j * w + i) * 4);
    }
  }
  for (const y of [0, 40, 140, 240]) line(0, y, w, 1);
  for (const x of [0, 100, 200, 400]) line(x, 0, 1, h);
  line(300, 0, 1, 41);
  line(300, 140, 1, 101);
  line(200, 90, 201, 1);
  for (let x = 110; x < 190; x += 8) line(x, 85, 4, 12);
  for (const y of [60, 110, 180]) line(240, y, 44, 10);
  return core.read(core.scan_grid, px, w, h);
}

for (const [theme, paper, rule] of [
  ["light", [255, 255, 255], [0, 0, 0]],
  ["dark", [23, 36, 54], [149, 175, 228]],
  ["colour", [222, 236, 255], [147, 19, 72]],
]) {
  test(theme + " edge borders, dense text and split labs", () => {
    const grid = themedGrid(paper, rule);
    assert.deepEqual(plain(grid.cells.map(c => [c.dayRow, c.colStart, c.colEnd, c.h])),
      [[0, 0, 0, 100], [0, 1, 2, 50], [0, 1, 2, 50], [1, 1, 1, 100]]);
  });
}

const label = (id, text) => ({ id, words: [word(text, 15, 20)], width: 180, height: 70 });

test("weekday columns and time rows can be reordered and span noon", () => {
  const grid = themedGrid([255, 255, 255], [0, 0, 0]);
  const result = core.records(core.read_scan, {
    grid, courses: ["EEE 205"],
    crops: [label("header_0", "Wed"), label("header_1", "Sat"), label("header_2", "Mon"),
      label("day_0", "09:30-10:20"), label("day_1", "12:50-1:40"), label(grid.cells[3].id, "EEE 205")],
  });
  assert.equal(result.periodCount, 2);
  assert.equal(result.dayRowCount, 3);
  assert.deepEqual(plain(result.entries.map(e => [e.day, e.start, e.end])), [[6, "12:50", "13:40"]]);
});

test("separate header and subgroup crops recover unreadable labels in a merged lab", () => {
  const grid = themedGrid([255, 255, 255], [0, 0, 0]);
  const id = grid.cells[1].id;
  const result = core.records(core.read_scan, {
    grid, courses: ["EEE 206"],
    crops: [label("header_1", "2:30-3:20"), label("header_2", "3:20-4:10"),
      label("day_0", "Tue"), label(id, "EEE 206"), label("group_" + id, "Cl")],
  });
  assert.deepEqual(plain(result.entries.map(e => [e.day, e.start, e.end, e.subgroup])), [[2, "14:30", "16:10", "C1"]]);
});

test("room and multiple teachers remain editable per weekly slot and per date", () => {
  const base = { id:"a", day:6, course:"MATH 357", start:"08:00", end:"08:50", place:"R235", teacher:"A / B" };
  const other = { ...base, id:"b", start:"10:00", end:"10:50", teacher:"C" };
  const sem = "L2T2";
  const changes = [{sem, id:"a", originalDate:"2027-01-23", cancelled:true}];
  const fields = core.ask("planner_form", "series", {fields:{start:"08:15",end:"09:05",place:"AML",teacher:"D / E"}});
  const next = core.ask("planner_form", "future", {routine:[base,other], changes, base, cut:"2027-01-09", sem, id:"new", fields});
  const on = date => plain(core.records(core.routine_occurrences, {...next, sem, date, held:true}).map(({row,change})=>{
    const item = {...next.routine[row], ...next.changes[change]};
    return [item.start,item.place,item.teacher];
  }));
  const late = ["10:00","R235","C"];
  assert.deepEqual(on("2027-01-02"), [["08:00","R235","A / B"],late]);
  assert.deepEqual(on("2027-01-09"), [["08:15","AML","D / E"],late]);
  assert.deepEqual(on("2027-01-16"), [["08:15","AML","D / E"],late]);
  assert.deepEqual(on("2027-01-23"), [late]);
  const date = "2027-01-16";
  next.changes.push({sem,id:"new",originalDate:date,...core.ask("planner_form","move",{fields:{date,start:"08:15",end:"09:05",teacher:"F",place:"R222"}})});
  assert.deepEqual(on(date), [["08:15","R222","F"],late]);
  assert.deepEqual(on("2027-01-30"), [["08:15","AML","D / E"],late]);
});

test("scanner preserves separate lab room and teacher names through import", () => {
  const grid = themedGrid([255,255,255], [0,0,0]);
  const id = grid.cells[1].id;
  const {entries} = core.records(core.read_scan,{grid,courses:["EEE 206"],crops:[
    {id, width:400, height:200, words:[word("AML",330,20),word("EEE",140,90),word("206",190,90),word("ARJ",220,160),word("/",250,160),word("MHUR",280,160)]}
  ]});
  const {next} = core.records(core.routine_batch, {routine:[],replace:false,ids:["one"],items:entries});
  assert.equal(next[0].place,"AML");
  assert.equal(next[0].teacher,"ARJ / MHUR");
});
