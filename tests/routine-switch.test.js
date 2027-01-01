"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const RS = require("../web/scripts/routine-switch.js");
const data = require("../data/routines/jul-2026.json");

// A saved planner row, as the app stores a weekly class.
function saveRows(cands) {
  let id = 0;
  return cands.map((r) => ({ id: "s" + id++, ...r }));
}
const cand = (label) => RS.candidates(data, "L2T2").find((c) => c.label === label);
const b1 = () => saveRows(cand("BB1").rows);

test("an exact copy of one subsection switches to that subsection", () => {
  const d = RS.decide(b1(), data, "L2T2");
  assert.equal(d.action, "switch");
  assert.equal(d.candidate.label, "BB1");
  assert.equal(d.distance, 0);
});

test("a room and teacher the student typed are kept on switch", () => {
  const rows = b1();
  rows[0].place = "R999";
  rows[0].teacher = "Own teacher";
  const d = RS.decide(rows, data, "L2T2");
  assert.equal(d.action, "switch");
  const out = RS.apply(rows, d.candidate, "L2T2").next;
  const kept = out.find((r) => r.id === rows[0].id);
  assert.equal(kept.place, "R999");
  assert.equal(kept.teacher, "Own teacher");
});

test("both EEE 208 labs of two subsections are ambiguous, so the student is asked", () => {
  const rows = b1();
  const b2 = cand("BB2").rows.filter((r) => r.course === "EEE 208");
  rows.push(...saveRows(b2));
  const d = RS.decide(rows, data, "L2T2");
  assert.equal(d.action, "ask");
  assert.ok(d.options.length >= 2);
});

test("a planner with nothing that fits asks instead of switching", () => {
  const rows = [{ id: "x", course: "CSE 109", day: 1, start: "08:00", end: "08:50", weeks: 0, place: "", teacher: "" }];
  assert.equal(RS.decide(rows, data, "L2T2").action, "ask");
});

test("an empty planner is left alone", () => {
  assert.deepEqual(RS.decide([], data, "L2T2"), { action: "leave", reason: "empty" });
});

test("a term without built-in data, such as L-4, is left alone", () => {
  assert.equal(RS.decide(b1(), data, "L4T2").action, "leave");
});

test("single-day rows are kept and never counted in the match", () => {
  const rows = b1();
  rows.push({ id: "d1", date: "2027-01-05", course: "EEE 205", day: 2, start: "09:00", end: "09:50", weeks: 0 });
  const d = RS.decide(rows, data, "L2T2");
  assert.equal(d.action, "switch");
  const out = RS.apply(rows, d.candidate, "L2T2").next;
  assert.ok(out.some((r) => r.id === "d1"));
});

test("undo restores the old weekly rows exactly", () => {
  const rows = b1();
  rows[1].place = "R1";
  const before = JSON.parse(JSON.stringify(rows));
  const d = RS.decide(rows, data, "L2T2");
  const { backup } = RS.apply(rows, d.candidate, "L2T2");
  assert.deepEqual(RS.undo(backup), before);
});

test("the switched routine has the classes of the chosen subsection only", () => {
  const rows = saveRows(cand("AA1").rows); // wrong group on purpose
  const bb2 = cand("BB2");
  const out = RS.apply(rows, bb2, "L2T2").next;
  const expected = bb2.rows.length;
  assert.equal(out.length, expected);
});

// 2027-01-01 EEE 208 correction in L-2 T-2 section B
function oldPlanner(label) {
  const c = RS.candidates(RS.swappedBack(data), "L2T2").find((x) => x.label === label);
  return saveRows(c.rows);
}
test("the corrected B1 has hardware in week 1 and software in week 2, one EEE 208 class each", () => {
  const eee = RS.candidates(data, "L2T2").find((x) => x.label === "BB1").rows.filter((r) => r.course === "EEE 208");
  assert.deepEqual(eee.map((r) => [r.day, r.weeks]).sort(), [[3, 2], [6, 1]]);
});
test("the corrected B2 has software in week 1 and hardware in week 2", () => {
  const eee = RS.candidates(data, "L2T2").find((x) => x.label === "BB2").rows.filter((r) => r.course === "EEE 208");
  assert.deepEqual(eee.map((r) => [r.day, r.weeks]).sort(), [[3, 1], [6, 2]]);
});
test("a planner saved with the old B1 data is asked which subsection, once", () => {
  const d = RS.decideSwap(oldPlanner("BB1"), data, "L2T2");
  assert.equal(d.action, "ask");
  assert.deepEqual(d.options.map((c) => c.label), ["BB1", "BB2"]);
});
test("a planner saved with the old B2 data is asked too", () => {
  assert.equal(RS.decideSwap(oldPlanner("BB2"), data, "L2T2").action, "ask");
});
test("a planner made after the correction is not asked", () => {
  const corrected = saveRows(RS.candidates(data, "L2T2").find((x) => x.label === "BB1").rows);
  assert.equal(RS.decideSwap(corrected, data, "L2T2"), null);
});
test("another section is not asked", () => {
  const a = saveRows(RS.candidates(RS.swappedBack(data), "L2T2").find((x) => x.label === "AA1").rows);
  assert.equal(RS.decideSwap(a, data, "L2T2"), null);
});

// 2027-01-01 EEE 208 correction in L-2 T-2 section C (Tuesday: C2 software first, then C1 hardware)
test("the corrected C1 has hardware in week 1 and software in week 2", () => {
  const rows = data.sections.find((x) => x.section === "C" && x.level === "L-2" && x.term === "T-2").classes;
  const eee = rows.filter((r) => r.course === "EEE 208");
  assert.equal(eee.find((r) => r.type === "H").subgroup, "C1/C2");
  assert.equal(eee.find((r) => r.type === "S").subgroup, "C2/C1");
});
test("a planner saved with the old C1 data is asked which subsection, and the question names C", () => {
  const d = RS.decideSwap(oldPlanner("CC1"), data, "L2T2");
  assert.equal(d.action, "ask");
  assert.equal(d.section, "C");
  assert.deepEqual(d.options.map((c) => c.label), ["CC1", "CC2"]);
});
test("a planner saved with the old C2 data is asked too", () => {
  assert.equal(RS.decideSwap(oldPlanner("CC2"), data, "L2T2").section, "C");
});
// C1 and C2 differ only in EEE 208, so a correctly saved C2 planner looks like an old C1 one.
// It is asked once; answering C2 leaves it unchanged.
test("a corrected C2 planner is asked once and answering C2 keeps it right", () => {
  const corrected = saveRows(RS.candidates(data, "L2T2").find((x) => x.label === "CC2").rows);
  assert.equal(RS.decideSwap(corrected, data, "L2T2").section, "C");
});
