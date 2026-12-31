"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");
const scripts = ["bsd-store.js", "planner-plots.js", "laboratory.js"];
const { window } = boot({ scripts });
const { splitTable, readRows, analyze, explain, splitExperiment, formatCoverDate } = window.Laboratory;
const BLANK_COVER = { courseNo: "", courseTitle: "", experimentNo: "", experimentName: "", level: "", term: "", section: "", performed: "", submitted: "", name: "", studentId: "", group: "", partners: "", first: false };
const copy = value => JSON.parse(JSON.stringify(value));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + " vs " + b);
const OHM = [[0.1, 0.49], [0.2, 1.04], [0.3, 1.48], [0.4, 2.02], [0.5, 2.51]];

test("pasted cells and CSV files keep zeros and optional names", () => {
  assert.deepEqual(copy(splitTable("\uFEFFTime\tVoltage\r\n0\t0\r\n1.5\t3")), { names: ["Time", "Voltage"], rows: [["0", "0"], ["1.5", "3"]] });
  assert.deepEqual(copy(splitTable("1,2\n2,4")), { names: null, rows: [["1", "2"], ["2", "4"]] });
  assert.deepEqual(copy(splitTable("5.1\n5.2\n")).rows, [["5.1"], ["5.2"]]);
  assert.throws(() => splitTable("1,2,3\n3,4,5"), /two columns/);
  assert.throws(() => splitTable("1,2\n".repeat(1001)), /at most 1000/);
});

test("blank rows are ignored, half-filled rows are left out, and an empty first column means repeats", () => {
  assert.deepEqual(copy(readRows([["1", "2"], ["", ""], ["3", ""], [" 0 ", "−4.0"]])), { points: [[1, 2], [0, -4]], typed: [["1", "2"], ["0", "−4.0"]], repeated: false, skipped: [3] });
  assert.deepEqual(copy(readRows([["", "5"], ["", ""], ["", "6"]])), { points: [[1, 5], [2, 6]], typed: [["1", "5"], ["2", "6"]], repeated: true, skipped: [] });
  assert.throws(() => readRows([["1", "2"], ["2", "0,5"]]), /Row 2.*not a number/);
});

test("the line fit and spread agree with hand calculations", () => {
  const result = analyze([[1, 3], [2, 5], [3, 7]]);
  close(result.meanY, 5);
  close(result.deviation, 2);
  close(result.standardError, 2 / Math.sqrt(3));
  close(result.slope, 2);
  close(result.intercept, 1);
  close(result.r2, 1);
  assert.equal(analyze([[7, 2], [7, 4]]).fit, null);
});

test("results say what the numbers mean", () => {
  const ohm = explain(OHM, false, ["Current (A)", "Voltage (V)"], 5);
  assert.equal(ohm.headline, "Slope: 5.02 Ω");
  assert.ok(ohm.lines.includes("Voltage goes up by 5.02 V when Current goes up by 1 A."));
  assert.ok(ohm.lines.some(line => line.includes("the resistance is 5.02 Ω")));
  assert.ok(ohm.lines.some(line => line.includes("0.4% away from the 5 Ω")));
  assert.ok(copy(ohm.rows).some(([name, value]) => name === "Best-fit line" && value === "Voltage = 5.02 × Current + 0.002"));

  const swapped = explain([[0, 0], [1, 0.002], [2, 0.004]], false, ["V (V)", "I (A)"], null);
  assert.ok(swapped.lines.some(line => line.includes("1 ÷ slope = 500 Ω")));
  const curve = explain([[0, 0], [0.5, 0], [0.6, 0.001], [0.7, 0.05]], false, ["V (V)", "I (A)"], null);
  assert.ok(curve.lines.some(line => line.includes("do not fit a straight line")));
  assert.ok(!curve.lines.some(line => line.includes("resistance")));

  const repeats = explain([[1, 5], [2, 7]], true, ["", "Length (cm)"], 0);
  assert.equal(repeats.headline, "Average: 6 cm");
  assert.ok(repeats.lines.some(line => line.includes("6 ± 1 cm")));
  assert.ok(repeats.lines.some(line => line.includes("6 cm away from the 0 cm")));
});

test("readings and report text survive a restart and a backup, and damaged data is dropped", () => {
  const cover = { ...BLANK_COVER, courseNo: "EEE 206", courseTitle: "Energy Conversion II Laboratory", experimentNo: "3",
    experimentName: "Load Test on a Single Phase Transformer", level: "2", term: "2", section: "C",
    performed: "2026-12-21", submitted: "2026-12-28", name: "Student Name", studentId: "2400000", group: "4",
    partners: "2400001, 2400002", first: true };
  const saved = { names: ["Current (A)", "Voltage (V)"], expected: "5", rows: [["1", "5"], ["2", "10"]],
    report: { title: "Ohm", aim: "a", method: "", discussion: "", conclusion: "c" }, cover, latex: "\\documentclass{article}" };
  const first = boot({ scripts });
  first.window.Laboratory.restoreBackup(saved);
  const raw = first.localStorage.getItem("bsd_laboratory_v1");
  assert.deepEqual(JSON.parse(raw), saved);
  assert.deepEqual(copy(boot({ scripts, storage: { bsd_laboratory_v1: raw } }).window.Laboratory.getBackup()), saved);

  // Old saved data and backups without cover load as blank cover.
  const old = { names: ["Current (A)", "Voltage (V)"], expected: "5", rows: [["1", "5"]],
    report: { title: "Ohm", aim: "a", method: "", discussion: "", conclusion: "" } };
  assert.deepEqual(copy(boot({ scripts, storage: { bsd_laboratory_v1: JSON.stringify(old) } }).window.Laboratory.getBackup().cover), BLANK_COVER);
  first.window.Laboratory.restoreBackup(old);
  assert.deepEqual(copy(first.window.Laboratory.getBackup().cover), BLANK_COVER);

  // Over-long and non-string cover values are cleaned.
  const badCover = copy(boot({ scripts, storage: { bsd_laboratory_v1: JSON.stringify({ cover: {
    courseNo: "X".repeat(80), courseTitle: "T".repeat(200), experimentNo: 3, experimentName: "E".repeat(200),
    level: "L".repeat(30), term: null, section: "S".repeat(40), performed: "2026-12-28-extra",
    submitted: 20261228, name: "N".repeat(90), studentId: "1".repeat(60), group: [], partners: "P".repeat(250), first: "yes",
  } }) } }).window.Laboratory.getBackup().cover);
  assert.deepEqual(badCover, {
    courseNo: "X".repeat(40), courseTitle: "T".repeat(160), experimentNo: "", experimentName: "E".repeat(160),
    level: "L".repeat(10), term: "", section: "S".repeat(20), performed: "2026-12-28",
    submitted: "", name: "N".repeat(60), studentId: "1".repeat(30), group: "", partners: "P".repeat(200), first: false,
  });

  const bad = copy(boot({ scripts, storage: { bsd_laboratory_v1: '{"names":3,"rows":[null,[1,"2"]],"report":[]}' } }).window.Laboratory.getBackup());
  assert.deepEqual(bad.rows, [["", ""], ["", "2"]]);
  assert.equal(bad.report.title, "");
  assert.deepEqual(bad.cover, BLANK_COVER);
});

test("splitExperiment handles sheet titles, separators, numbers, and hyphens in names", () => {
  assert.deepEqual(copy(splitExperiment("Experiment 3: Diode curves")), { no: "3", name: "Diode curves" });
  assert.deepEqual(copy(splitExperiment("Experiment 3")), { no: "3", name: "" });
  assert.deepEqual(copy(splitExperiment("Practice problems")), { no: "", name: "Practice problems" });
  assert.deepEqual(copy(splitExperiment("Experiment 1A: Op-Amp Basics")), { no: "1A", name: "Op-Amp Basics" });
  assert.deepEqual(copy(splitExperiment("Experiment 3 & 4: RC-RL Circuits")), { no: "3 & 4", name: "RC-RL Circuits" });
  assert.deepEqual(copy(splitExperiment("Experiment 2 - Low-Pass Filter")), { no: "2", name: "Low-Pass Filter" });
  assert.deepEqual(copy(splitExperiment("Experiment 2 – High-Pass Filter")), { no: "2", name: "High-Pass Filter" });
  assert.deepEqual(copy(splitExperiment("Experiment 2. Band-Pass Filter")), { no: "2", name: "Band-Pass Filter" });
  assert.deepEqual(copy(splitExperiment("Experiment W3: Spring Constant")), { no: "W3", name: "Spring Constant" });
  assert.deepEqual(copy(splitExperiment("Experiment 1(a): Gas Calorimetry")), { no: "1(a)", name: "Gas Calorimetry" });
  assert.deepEqual(copy(splitExperiment("Experiment 2: MATLAB Control Flow and Functions (Part 2)")), { no: "2", name: "MATLAB Control Flow and Functions (Part 2)" });
  assert.deepEqual(copy(splitExperiment("Offline 3: Strings and Pointers")), { no: "3", name: "Strings and Pointers" });
  assert.deepEqual(copy(splitExperiment("")), { no: "", name: "" });
  assert.deepEqual(copy(splitExperiment(null)), { no: "", name: "" });
});

test("formatCoverDate prints full date without time zone shift", () => {
  assert.equal(formatCoverDate("2026-12-28"), "28 December 2026");
  assert.equal(formatCoverDate("2026-01-05"), "5 January 2026");
  assert.equal(formatCoverDate("2026-02-30"), "");
  assert.equal(formatCoverDate("2026-13-01"), "");
  assert.equal(formatCoverDate(""), "");
  assert.equal(formatCoverDate("not-a-date"), "");
  assert.equal(formatCoverDate(null), "");
});

test("work a failed save left behind stays unsaved until a save succeeds", () => {
  const nodes = new Map(), listeners = {}, document = stub();
  const listen = (type, fn) => { listeners[type] = fn; };
  document.getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, stub());
    return nodes.get(id);
  };
  document.addEventListener = listen;
  document.getElementById("lab-report").addEventListener = (type, fn) => { listeners["report " + type] = fn; };
  const { window, localStorage } = boot({ scripts, globals: { document, addEventListener: listen } });
  const lab = window.Laboratory, setItem = localStorage.setItem;
  const type = value => listeners["report input"]({ target: { name: "aim", value } });
  const unsaved = event => { const detail = { unsaved: [] }; listeners[event]({ detail }); return detail.unsaved.length; };
  const stored = () => JSON.parse(localStorage.getItem("bsd_laboratory_v1"))?.report.aim;
  const full = () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); };

  type("first");
  localStorage.setItem = full;
  for (const event of ["planner:unsaved-work", "planner:unsaved-work", "planner:save-work"]) assert.equal(unsaved(event), 1, event);
  assert.equal(lab.getBackup().report.aim, "first");

  // A restore that cannot be stored leaves the unsaved work in place, so closing the page never writes the file's copy.
  assert.throws(() => lab.restoreBackup({ report: { aim: "from a file" } }), /full/);
  assert.equal(lab.getBackup().report.aim, "first");
  assert.equal(unsaved("planner:unsaved-work"), 1);

  localStorage.setItem = setItem;
  listeners.pagehide();
  assert.equal(stored(), "first");
  localStorage.setItem = full;
  assert.equal(unsaved("planner:unsaved-work"), 0);

  // With nothing unsaved, a failed restore leaves nothing to write either.
  assert.throws(() => lab.restoreBackup({ report: { aim: "from a file" } }), /full/);
  assert.equal(unsaved("planner:unsaved-work"), 0);
  localStorage.setItem = setItem;
  listeners.pagehide();
  assert.equal(stored(), "first");

  // A restore that works replaces unsaved work.
  type("second");
  lab.restoreBackup({ report: { aim: "from a file" } });
  assert.equal(unsaved("planner:unsaved-work"), 0);
  assert.equal(stored(), "from a file");
});
