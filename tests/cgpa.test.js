// CGPA tracker: BUET scale, credit-weighted term GPA and CGPA, target planning,
// grade sheet import, and JSON backup wiring. All grades here are made up.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const L1T1 = ["EEE 101", "EEE 102", "CSE 109", "CSE 110", "CE 106", "PHY 121", "MATH 157", "MATH 159"];
const close = (actual, expected, msg) => assert.ok(Math.abs(actual - expected) < 1e-9, `${msg}: ${actual} != ${expected}`);

test("credits follow the 2023 term tables (theory 3, sessional 1.5, thesis 3)", () => {
  const { window } = boot();
  const { SEMESTERS, SEM_ORDER } = window.BUET_CATALOG;
  for (const sem of SEM_ORDER) {
    const total = SEMESTERS[sem].courses.reduce((sum, c) => sum + window.CGPA.credits(c), 0);
    assert.equal(total, SEMESTERS[sem].totalCredits, sem);
  }
});

test("term GPA is credit weighted; CGPA uses points, not the average of term GPAs", () => {
  const C = boot().window.CGPA;
  const l1t1 = { "EEE 101": "A", "EEE 102": "B+", "CSE 109": "A+", "CSE 110": "A-", "CE 106": "B", "PHY 121": "A", "MATH 157": "C+", "MATH 159": "A+" };
  for (const [course, grade] of Object.entries(l1t1)) assert.ok(C.setGrade("L1T1", course, grade));
  // 3*3.75 + 1.5*3.25 + 3*4 + 1.5*3.5 + 1.5*3 + 3*3.75 + 3*2.5 + 3*4 = 68.625 over 19.5
  close(C.termSummary("L1T1").gpa, 68.625 / 19.5, "L1T1 GPA");
  assert.equal(C.termSummary("L1T1").earned, 19.5);
  assert.ok(C.setGrade("L1T2", "EEE 105", "A+"));
  assert.ok(C.setGrade("L1T2", "EEE 106", "A+"));
  const all = C.overall();
  close(all.cgpa, (68.625 + 3 * 4 + 1.5 * 4) / 24, "CGPA");
  assert.equal(all.earned, 24);
  assert.equal(all.terms, 2);
});

test("F counts in neither GPA nor earned credits; I/X/W carry no point", () => {
  const C = boot().window.CGPA;
  C.setGrade("L2T1", "EEE 201", "A");
  C.setGrade("L2T1", "EEE 203", "F");
  C.setGrade("L2T1", "EEE 202", "W");
  C.setGrade("L2T1", "EEE 211", "I");
  const t = C.termSummary("L2T1");
  assert.equal(t.gpa, 3.75);
  assert.equal(t.earned, 3);
  assert.equal(t.failed, 1);
  assert.equal(t.pending, 1);
});

test("setGrade rejects unknown grades and courses outside the term; '' removes", () => {
  const C = boot().window.CGPA;
  assert.equal(C.setGrade("L1T1", "EEE 101", "A++"), false);
  assert.equal(C.setGrade("L1T1", "EEE 105", "A"), false, "EEE 105 is L1T2");
  assert.equal(C.setGrade("L9T9", "EEE 101", "A"), false);
  assert.ok(C.setGrade("L1T1", "EEE 101", "A"));
  assert.ok(C.setGrade("L1T1", "EEE 101", "B"));
  assert.equal(C.gradeOf("L1T1", "EEE 101"), "B");
  assert.ok(C.setGrade("L1T1", "EEE 101", ""));
  assert.equal(C.gradeOf("L1T1", "EEE 101"), "");
});

test("target plan gives the GPA needed over the next ungraded term", () => {
  const C = boot().window.CGPA;
  for (const c of L1T1) C.setGrade("L1T1", c, "A"); // 3.75 over 19.5
  assert.ok(C.setTarget(3.8));
  let p = C.targetPlan();
  assert.equal(p.nextSem, "L1T2");
  assert.equal(p.nextCredits, 19.5);
  close(p.needed, 3.85, "needed");
  assert.equal(p.status, "reachable");
  p = C.targetPlan(4);
  close(p.needed, 4.25, "4.00 after a 3.75 term");
  assert.equal(p.status, "out-of-reach");
});

test("target plan flags out-of-reach and any-pass targets", () => {
  const C = boot().window.CGPA;
  for (const c of L1T1) C.setGrade("L1T1", c, "B"); // 3.00
  let p = C.targetPlan(3.9);
  assert.equal(p.status, "out-of-reach");
  close(p.best, 3.5, "best after a 4.00 term");
  p = C.targetPlan(2.4);
  assert.equal(p.status, "any-pass");
  assert.equal(C.setTarget(4.5), false);
  assert.ok(C.setTarget(""));
  assert.equal(C.targetPlan(), null);
});

test("parseSheet reads pasted result tables and trusts the grade point", () => {
  const C = boot().window.CGPA;
  const rows = C.parseSheet([
    "Course No\tCourse Title\tCredit Hours\tGrade\tGrade Point",
    "EEE 101\tElectrical Circuits I\t3.00\tA+\t4.00",
    "EEE102 Electrical Circuits I Laboratory 1.50 A - 3.50",
    "CSE 109 Computer Programming 3.00 A 3.75",
    "MATH 157 Calculus I 3.00 B 3.25",
    "HUM 277 Fundamentals of Economics 3.00 F 0.00",
    "PHY 121 Waves and Oscillations 3.00 3.50",
    "GPA: 3.87",
  ].join("\n"));
  assert.deepEqual([...rows.map(r => r.code + " " + r.grade)], ["EEE 101 A+", "EEE 102 A-", "CSE 109 A", "MATH 157 B+", "HUM 277 F", "PHY 121 A-"]);
});

test("importSheet detects the term, maps HUM choices, and reports unknown courses", () => {
  const C = boot().window.CGPA;
  const res = C.importSheet("EEE 105 Electrical Circuits II 3.00 A 3.75\nHUM 277 Fundamentals of Economics 3.00 A+ 4.00\nEEE 999 Mystery 3.00 A 3.75");
  assert.equal(res.sem, "L1T2");
  assert.equal(res.applied, 2);
  assert.deepEqual([...res.unmatched], ["EEE 999"]);
  assert.equal(C.gradeOf("L1T2", "HUM 127/277/137"), "A+");
  assert.equal(C.importSheet("nothing here").applied, 0);
});

test("ocrLines rebuilds rows from word boxes", () => {
  const C = boot().window.CGPA;
  const w = (text, x, y) => ({ text, x, y, w: 20, h: 12 });
  const out = C.ocrLines([w("A+", 300, 41), w("EEE", 10, 40), w("101", 40, 42), w("3.00", 250, 40), w("4.00", 350, 40), w("CSE", 10, 70), w("109", 40, 70)]);
  assert.equal(out.split("\n")[0], "EEE 101 3.00 A+ 4.00");
});

test("grades persist and survive JSON export/import", () => {
  let exported;
  const globals = { Blob: class { constructor(parts) { exported = parts.join(""); } } };
  const first = boot({ globals });
  first.window.CGPA.setGrade("L2T2", "EEE 207", "A-");
  first.window.CGPA.setTarget(3.5);
  first.window.__BSD_TEST__.exportData();
  const data = JSON.parse(exported);
  assert.deepEqual(JSON.parse(JSON.stringify(data.cgpa)), { grades: [{ sem: "L2T2", course: "EEE 207", grade: "A-" }], target: 3.5 });

  const reloaded = boot({ storage: { bsd_cgpa_v1: first.localStorage.getItem("bsd_cgpa_v1") } }).window.CGPA;
  assert.equal(reloaded.gradeOf("L2T2", "EEE 207"), "A-");

  class FileReader { readAsText(file) { this.onload({ target: { result: file } }); } }
  const second = boot({ globals: { FileReader } });
  second.window.__BSD_TEST__.importData(JSON.stringify(data));
  assert.equal(second.window.CGPA.gradeOf("L2T2", "EEE 207"), "A-");
  const old = { ...data }; delete old.cgpa;
  second.window.__BSD_TEST__.importData(JSON.stringify(old));
  assert.equal(second.window.CGPA.gradeOf("L2T2", "EEE 207"), "A-", "older exports leave grades alone");
});

test("termIn reads level/term headings in the forms result pages and OCR give", () => {
  const C = boot().window.CGPA;
  assert.equal(C.termIn("Level-2 Term-1 Result"), "L2T1");
  assert.equal(C.termIn("Level 1, Term II"), "L1T2");
  assert.equal(C.termIn("L-4 T-2"), "L4T2");
  assert.equal(C.termIn("L3T1"), "L3T1");
  assert.equal(C.termIn("Total credits 3.00"), null);
});

test("importSheet splits a transcript at term headings and saves each term", () => {
  const C = boot().window.CGPA;
  const res = C.importSheet([
    "Level-1 Term-1",
    "EEE 101 Electrical Circuits I 3.00 A+ 4.00",
    "CSE 109 Computer Programming 3.00 A 3.75",
    "Level-1 Term-2",
    "EEE 105 Electrical Circuits II 3.00 B+ 3.25",
  ].join("\n"));
  assert.equal(res.applied, 3);
  assert.deepEqual([...res.terms.map(t => t.sem + ":" + t.applied)], ["L1T1:2", "L1T2:1"]);
  assert.equal(C.gradeOf("L1T1", "EEE 101"), "A+");
  assert.equal(C.gradeOf("L1T2", "EEE 105"), "B+");
});

test("parseSheet ignores table-border noise from OCR", () => {
  const C = boot().window.CGPA;
  const rows = C.parseSheet("|EEE 201 | Electronic Circuits | [3.00 |A+ ~~ |4.00]\n|EEE 205 | Energy Conversion 11{3.00 |B |3.00]");
  assert.deepEqual([...rows.map(r => r.code + " " + r.grade + " " + r.credits)], ["EEE 201 A+ 3", "EEE 205 B 3"]);
});

test("parseSheet copes with OCR slips and never takes a title number for the credits", () => {
  const C = boot().window.CGPA;
  const read = line => C.parseSheet(line).map(r => r.code + " " + r.grade).join();
  assert.equal(read("EEE 101 Electrical Circuits 1 3.00 A+ 4.00"), "EEE 101 A+");
  assert.equal(read("EEE 101 Electrical Circuits 1 3.00"), "", "no grade is better than a wrong one");
  assert.equal(read("|cse109 | computer Programming | 300 | aA | 375 |"), "CSE 109 A");
  assert.equal(read("MATH 157 Calculus I 300 a+ 400"), "MATH 157 A+");
  assert.equal(read("EEE 1O5 Electrical Circuits II 3,00 A 3. 75"), "EEE 105 A");
  assert.equal(read("EEE 101 Electrical Circuits I 3 A+"), "EEE 101 A+");
});

test("ocrLines keeps a row together when a border is read as a tall letter", () => {
  const C = boot().window.CGPA;
  const w = (text, x, y, h = 30) => ({ text, x, y, w: 40, h });
  const out = C.ocrLines([w("|", 0, 80, 64), w("CE", 10, 101), w("106", 60, 100), w("1.50", 300, 104), w("A", 400, 105, 26), w("3.75", 500, 106),
    w("CSE", 10, 165), w("109", 60, 164), w("3.00", 300, 168), w("A", 400, 168), w("3.75", 500, 170)]);
  assert.deepEqual([...C.parseSheet(out).map(r => r.code + " " + r.grade)], ["CE 106 A", "CSE 109 A"]);
});

test("clearRules removes the whole grid but keeps a minus sign", () => {
  const C = boot().window.CGPA;
  const width = 400, height = 300, px = new Uint8ClampedArray(width * height * 4).fill(255);
  const ink = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.set([0, 0, 0], (y * width + x) * 4); };
  for (let y = 10; y < 300; y += 60) ink(10, y, 390, y + 3); // rows are shorter than the shortest rule
  for (const x of [10, 200, 387]) ink(x, 10, x + 3, 253);
  ink(50, 14, 70, 16);  // sliver beside a border
  ink(100, 40, 112, 43); // minus sign inside a cell
  C.clearRules(px, width, height);
  let left = 0;
  for (let i = 0; i < width * height; i++) if (px[i * 4] === 0) left++;
  assert.equal(left, 12 * 3);
  assert.equal(px[(41 * width + 105) * 4], 0);
});

test("results list the first three terms in BIIS order and leave the catalog alone", () => {
  const { CGPA: C, BUET_CATALOG } = boot().window;
  const codes = sem => [...C.resultCourses(sem).map(c => c.code)];
  assert.deepEqual(codes("L1T1"), ["CE 106", "CSE 109", "CSE 110", "EEE 101", "EEE 102", "MATH 157", "MATH 159", "PHY 121"]);
  assert.deepEqual(codes("L1T2"), ["CHEM 101", "CHEM 114", "EEE 105", "EEE 106", "HUM 127/277/137", "MATH 257", "PHY 102", "PHY 165"]);
  assert.deepEqual(codes("L2T1"), ["EEE 201", "EEE 202", "EEE 203", "EEE 211", "EEE 212", "HUM 135", "HUM 272", "MATH 259"]);
  assert.equal(codes("L2T2")[0], "EEE 205");
  assert.equal(BUET_CATALOG.SEMESTERS.L1T1.courses[0].code, "EEE 101");
});

test("Windows OCR drops lone letters: the grade point decides, and a bare 0.00 is left alone", () => {
  const C = boot().window.CGPA;
  const w = (text, x, y) => ({ text, x, y, w: 60, h: 27 });
  const rows = C.parseSheet(C.ocrLines([w("EEE", 40, 335), w("101", 120, 336), w("I", 635, 336), w("3.00", 1491, 339), w("4.00", 1916, 339),
    w("CE", 40, 135), w("106", 100, 135), w("1.50", 1494, 134), w("3.75", 1918, 134), w("PHY", 40, 606), w("121", 120, 606), w("3.00", 1491, 609), w("0.00", 1916, 609)]));
  assert.deepEqual([...rows.map(r => r.code + " " + r.grade)], ["CE 106 A", "EEE 101 A+"]);
});

test("Blood aggregates nonconsecutive terms and validates targets without coercing backups", () => {
  const C = boot().window.CGPA;
  assert.equal(C.overall().lastIndex, -1);
  assert.equal(C.overall().cgpa, null);
  assert.ok(C.setGrade("L1T1", "EEE 101", "F"));
  assert.ok(C.setGrade("L2T2", "EEE 207", "A-"));
  assert.deepEqual({ ...C.overall() }, { gpaCredits: 3, points: 10.5, earned: 3, terms: 2, lastIndex: 3, cgpa: 3.5 });
  for (const target of ["3.25", 0, -1, 4.01, Infinity, NaN]) {
    assert.equal(C.targetPlan(target), null);
    C.restoreBackup({ target });
    assert.equal(C.getBackup().target, null);
  }
  assert.equal(C.setTarget("4"), true);
  assert.equal(C.getBackup().target, 4);
});

test("Blood imports the first valid course row and preserves labels across record buffers", () => {
  const C = boot().window.CGPA;
  const first = { sem: "L2T2", course: "  বৈদ্যুতিক  ", grade: "X" };
  const many = Array.from({ length: 1500 }, (_, i) => ({ sem: "L1T1", course: "課程 " + i, grade: "B+" }));
  const raw = { grades: [null, [], { ...first, grade: "A++" }, { ...first, extra: "drop" },
    { ...first, grade: "A" }, { ...first, course: "  " }, { ...first, sem: 4 }, ...many], target: 3.125 };
  assert.ok(C.restoreBackup(raw));
  assert.deepEqual(JSON.parse(JSON.stringify(C.getBackup())), { grades: [first, ...many], target: 3.125 });
  for (const bad of [null, [], 0, { grades: {} }, { grades: [false], target: "3.1" }]) {
    assert.ok(C.restoreBackup(bad));
    assert.deepEqual(JSON.parse(JSON.stringify(C.getBackup())), { grades: [], target: null });
  }
});

test("sheet OCR preserves equal-coordinate order and removes only flat fragments near a rule", () => {
  const C = boot().window.CGPA;
  const at = text => ({ x: 1, y: 2, h: 10, text });
  assert.equal(C.ocrLines([at("EEE"), at("১০১"), at(""), at("A+")]), "EEE ১০১ A+");
  const width = 180, height = 100;
  const px = new Uint8ClampedArray(width * height * 4).fill(255);
  const paint = (x, y, n) => px.fill(0, (y * width + x) * 4, (y * width + x + n) * 4);
  paint(0, 30, width);
  paint(10, 33, 10);
  paint(10, 55, 10);
  for (let y = 32; y <= 38; y++) paint(50, y, 7);
  C.clearRules(px, width, height);
  const dark = (x, y) => px[(y * width + x) * 4] === 0;
  assert.equal(dark(12, 30), false);
  assert.equal(dark(12, 33), false);
  assert.equal(dark(12, 55), true);
  assert.equal(dark(52, 33), true);
  assert.throws(() => C.clearRules(px, width + 1, height), /dimensions/);
});

test("Blood transcript import honors explicit terms, numeric grades and save failures", () => {
  const { window } = boot();
  const C = window.CGPA;
  assert.deepEqual([...C.codesOf("HUM 127/277/137")], ["HUM 127", "HUM 277", "HUM 137"]);
  assert.equal(C.termIn("Level IV / Term I"), "L4T1");
  assert.equal(C.termIn("L2T10"), null);
  assert.equal(C.parseSheet("EEE 101 Title 3.00 a1 3.75").length, 0);
  const store = window.BSDStore;
  let saved = 0;
  window.BSDStore = { ...store, setItem(key, value) {
    if (++saved === 2) throw Error("disk full");
    return store.setItem(key, value);
  } };
  try {
    const result = C.importSheet("L1T1\nEEE 101 Title 3.00 B 3.75\nL1T2\nEEE 105 Other 3.00 A+ 4.00");
    assert.equal(result.applied, 1);
    assert.equal(C.gradeOf("L1T1", "EEE 101"), "A");
    assert.equal(C.gradeOf("L1T2", "EEE 105"), "");
  } finally { window.BSDStore = store; }
});
