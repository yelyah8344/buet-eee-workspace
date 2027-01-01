"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("App routine grid draws literal teachers, rooms, dated series, moved/extra pills and slot actions", () => {
  const start = "2026-12-26";
  const end = "2027-01-01";
  const days = [start, "2026-12-27"];
  const entries = [
    { id: "r1", course: special, start: "08:00", end: "09:50", place: special, teacher: special,
      moved: true, extra: true, validFrom: "2026-12-01", validUntil: "2027-02-01", seriesId: "s1" },
  ];
  const span = { first: 8, last: 10, overlaps: ["r1"], blocks: [{ date: start, hour: 8, span: 2, rows: [0] }] };
  const drawn = ask("app", {
    part: "routineGrid", start, end, today: start, days, entries, span,
    hasRoutine: true, courses: [{ code: special, name: special, theory: false }],
    weekNote: special, nextIndex: 0,
  });
  assert.equal(drawn.dailyMain, false);
  assert.equal(text(drawn.week[1]), special);
  const table = drawn.grid[0];
  assert.equal(table[1].class, "timetable-grid");
  assert.equal(table[1].style, "--hours:2");
  const row = table[2][1][2][0];
  assert.equal(row[1].class, "is-today");
  const cell = row[2][1];
  assert.equal(cell[1].colspan, "2");
  const block = cell[2][0];
  assert.equal(block[1].class, "tt-block is-lab is-extra is-overlap is-next");
  assert.deepEqual(block[1].do.click, ["edit", "0"]);
  assert.equal(block[0], "button");
  assert.ok(block[1]["aria-label"].startsWith(special));
  assert.deepEqual(block[2].map(text), [special, "Moved", "Extra", "08:00–09:50", special + " · " + special]);

  const empty = ask("app", {
    part: "routineGrid", start, end, today: "2026-12-20", days: [start], entries: [],
    span: { first: 8, last: 9, overlaps: [], blocks: [] }, hasRoutine: false, courses: [], weekNote: "", nextIndex: null,
  });
  assert.equal(empty.dailyMain, true);
  assert.equal(text(empty.grid[0]), "Pick your routine above, press a slot to add a class, or scan a picture below.");
  const slot = empty.grid[1][2][1][2][0][2][1][2][0];
  assert.equal(slot[1].tabindex, undefined);
  assert.deepEqual(slot[1].do.click, ["add", start, "8"]);

  const prefill = ask("app", { part: "addClassDialog", date: start, hour: 8 });
  assert.deepEqual([prefill.day, prefill.start, prefill.end], ["6", "08:00", "08:50"]);
  const entry = { ...entries[0], date: start, originalDate: start };
  const panel = ask("app", { part: "occurrenceDialog", base: entry, entry });
  assert.deepEqual(panel.actions.map(n => n[1].do.click[0]), ["move", "delete"]);
  assert.equal(text(panel.actions[0][2][0]), "Change");
  assert.ok(panel.detail.endsWith(special + ", " + special));
});

test("App events, marks, assessments head and tracker keep literal text and blank scores", () => {
  const events = [{ id: "e1", course: special, type: "ct", title: special, date: "2026-12-30", time: "10:00", place: special }];
  const evNodes = ask("app", { part: "events", events, today: "2026-12-29" });
  assert.equal(evNodes[0][1]["data-event"], "e1");
  assert.equal(text(evNodes[0][2][0][2][0]), "CT");
  assert.equal(evNodes[0][2][0][2][3][1].class, "upcoming");
  assert.match(text(evNodes[0][2][0]), new RegExp(special.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  const marks = [{ id: "m1", course: special, title: special, earned: 0, total: 20, date: "2026-12-29", slotKey: special + "::ct::1" }];
  const mkNodes = ask("app", { part: "marks", marks });
  assert.equal(text(mkNodes[0][2][0]), special + " — " + special + "2026-12-29 | 0/20 (0.0%)");

  const head = ask("app", {
    part: "assessHead",
    head: { fact: special },
    lead: events[0],
    rows: [{ list: "late", when: "Overdue", ev: events[0] }],
    queueAll: false,
    marks,
    cards: [{ code: special, pill: "0/20", pct: 74.6, level: "warn", pipKeys: [special + "::ct::1", special + "::ct::2"] }],
  });
  assert.equal(head.fact, special);
  assert.equal(text(head.when[1]), "Open " + special);
  assert.equal(head.queue[0][2][0][1].class, "is-late");
  assert.equal(head.cards[0].att, "75% attended");
  assert.equal(head.cards[0].pips[0].marked, true);
  assert.equal(head.cards[0].pips[1].marked, false);

  const cards = ask("app", {
    part: "assessTracker",
    courses: [{ code: special, name: special, pill: "0/20", open: true, cfg: { ctCount: 2, labCount: 0, isHum: false } }],
    events: [{ slotKey: special + "::ct::1", date: "2026-12-30", time: "10:00", place: special }],
    marks,
    assignments: [{ id: "a1", course: special, title: special, date: "2026-12-31", done: true, earned: 0, total: "" }],
  });
  assert.equal(cards[0][1].open, true);
  assert.equal(text(cards[0][2][0][2][0][2][0]), special);
  const slot1 = cards[0][2][1][2][0][2][0];
  const slot2 = cards[0][2][1][2][0][2][1];
  assert.equal(slot1[2][4][2][0][1].value, "0");
  assert.equal(slot2[2][4][2][0][1].value, "");
  assert.equal(slot1[2][3][1].value, special);
  const asgn = cards[0][2][1][2][1][2][1];
  assert.equal(asgn[1].class, "assess-asgn-row is-done");
  assert.equal(asgn[2][1][1].value, special);
  assert.equal(asgn[2][3][2][0][1].value, "0");
  assert.equal(asgn[2][3][2][2][1].value, "");
  assert.equal(ask("app", { part: "message", key: "editEventTitle", course: special }), "Edit " + special + " assessment");
});

test("PlannerTools draws changes, grade courses, summary and CT targets with literal text", () => {
  const changes = ask("plannerTools", {
    part: "changes",
    changes: [
      { id: "c1", course: special, originalDate: "2026-12-27", baseStart: "08:00", cancelled: false, date: "2026-12-28", start: "10:00", place: special },
      { id: "c2", course: special, originalDate: "2026-12-29", baseStart: "11:00", cancelled: true, date: "2026-12-29", start: "", place: "" },
    ],
  });
  assert.equal(changes.hidden, false);
  assert.match(text(changes.items[0]), / → .* 10:00 · A < B & "C"Put back/);
  assert.match(text(changes.items[1]), / cancelledPut back/);
  assert.deepEqual(changes.items[0][2][1][1].do.click, ["restore", "c1", "2026-12-27"]);

  const courses = ask("plannerTools", {
    part: "gradeCourses",
    previous: "missing",
    courses: [{ code: special, name: special }],
  });
  assert.equal(courses.value, special);
  assert.equal(text(courses.options[0]), special + " · " + special);

  const summary = ask("plannerTools", {
    part: "gradeSummary",
    bestCt: 3,
    result: { earned: 16, total: 20, ungradedCt: 1, ungradedLab: 2, adjustedEarned: 16, adjustedTotal: 20, countedCt: 1 },
    marks: [{ title: special, earned: 16, total: 20 }],
  });
  assert.equal(text(summary[0]), "Recorded total · 16 / 20");
  assert.equal(text(summary[1]), "1 ungraded class test · 2 ungraded lab tests");
  assert.equal(text(summary[2]), "Adjusted recorded total · 16 / 20 · 1 CT counted");
  assert.equal(text(summary[3]), special + " · 16 / 20");

  const target = ask("plannerTools", {
    part: "ctTarget",
    ctCount: 4,
    plan: { status: "needed", target: 77, counted: 3, remaining: 2, needMarks: 16, total: 20, needPct: 79.1 },
  });
  assert.equal(target.hidden, false);
  assert.equal(target.value, "77");
  assert.equal(text(target.options.at(-1)), "Custom · 77%");
  assert.equal(target.text, "Need 16 / 20 (80%) on each of the 2 remaining CTs for a best 3 CT average of 77%.");
});

test("RoutineScan draws literal courses, rooms, teachers, toolbar pills and empty state", () => {
  const review = ask("routineScan", {
    part: "review",
    entries: [{ course: special, day: 1, start: "08:00", end: "08:50", place: special, teacher: special, checked: true, isConsultation: true }],
    courses: [{ code: "EEE 101" }],
    groups: [special],
    activeGroup: special,
    includeConsultations: true,
    periodCount: 9,
    dayRowCount: 5,
    detectedSemester: "L3T2",
    detectedLabel: special,
    activeSemester: "L1T1",
  });
  assert.equal(review.summary, special + " · 9 periods · 5 days · 0 classes found · 1 consultation skipped by default");
  assert.equal(text(review.semSwitch[0]), "Switch to " + special);
  assert.equal(review.toolbar[1][1].class, "scan-pill active");
  assert.equal(text(review.toolbar[2]), "Include Consultations (1)");
  const row = review.rows[0];
  assert.equal(row[1].class, "is-consult");
  assert.equal(row[2][1][2][0][1].value, special);
  assert.equal(text(row[2][1][2][0][2][0]), special);
  assert.equal(row[2][2][2][0][1].value, "1");
  assert.equal(row[2][5][2][0][1].value, special);
  assert.equal(row[2][6][2][0][1].value, special);
  assert.equal(review.applyText, "Add Selected (1) to Routine");
  assert.equal(review.applyDisabled, false);

  const empty = ask("routineScan", {
    part: "review", entries: [], courses: [], groups: [], activeGroup: "ALL",
    includeConsultations: false, periodCount: 0, dayRowCount: 0,
    detectedSemester: "", detectedLabel: "", activeSemester: "L1T1",
  });
  assert.equal(empty.applyDisabled, true);
  assert.equal(empty.rows[0][2][0][1].colspan, "6");

  // Two lab groups and no answer yet: nothing can be added until the student picks one.
  const unasked = ask("routineScan", {
    part: "review", entries: [{ course: "EEE 205", day: 1, start: "09:00", end: "09:50", checked: true }], courses: [], groups: ["B1", "B2"], activeGroup: "",
    includeConsultations: false, periodCount: 9, dayRowCount: 5, detectedSemester: "", detectedLabel: "", activeSemester: "L1T1",
  });
  assert.deepEqual(unasked.toolbar.map(text), ["Which lab group are you in?", "B1", "B2"]);
  assert.equal(unasked.applyText, "Choose your lab group first");
  assert.equal(unasked.applyDisabled, true);
  const apply = activeGroup => ask("routineScan", { part: "apply", count: 2, groups: ["B1", "B2"], activeGroup });
  assert.deepEqual([apply("").disabled, apply("B1").disabled], [true, false]);
  const shared = ask("routineScan", { part: "review", entries: [{ course: "EEE 208", day: 6, start: "14:30", end: "17:00", weeks: 2, checked: true }], courses: [], groups: ["B1", "B2"], activeGroup: "B1" });
  assert.match(text(shared.rows[0]), /Every other week, from week 2/);
});

test("AccountSync draws sign-in, unlock, conflict and ready states without storing credentials", () => {
  const emailForm = ask("accountSync", {
    part: "render", signedIn: false, handoff: false, hasKey: false, hasSalt: false,
    pending: false, conflict: false, firstTime: false, email: "", ago: "",
    lastEmail: special, digits: 8, min: 10, verify: false,
  });
  assert.equal(emailForm.checkHuman, true);
  const input = emailForm.body[0][2][0][2][1];
  assert.equal(input[1].spellcheck, "false");
  assert.equal(input[1].value, special);

  const codeForm = ask("accountSync", {
    part: "render", signedIn: false, handoff: false, hasKey: false, hasSalt: false,
    pending: true, conflict: false, firstTime: false, email: "", ago: "",
    lastEmail: "", digits: 8, min: 10,
  });
  assert.equal(codeForm.focusCode, true);
  assert.equal(codeForm.body[0][2][0][2][1][1].pattern, "\\d{8}");

  const conflict = ask("accountSync", {
    part: "render", signedIn: true, handoff: false, hasKey: true, hasSalt: true,
    pending: false, conflict: true, firstTime: true, email: special, ago: "just now",
    lastEmail: "", digits: 8, min: 10,
  });
  assert.equal(conflict.hint, "Signed in as " + special + ". Encrypted sync is on; last synced just now.");
  assert.equal(text(conflict.body[0]), "This browser already has planner data, and so does your account. Which copy should both keep?");
  assert.deepEqual(conflict.body[1][2][0][1].do.click, ["useRemote"]);

  const hints = ask("accountSync", { part: "hints", on: false, desktop: false });
  assert.equal(hints.fact, "Saved in this browser.");
  assert.match(hints.backup, /this browser/);
});

test("AcademicLibrary returns its error messages from Blood", () => {
  assert.equal(ask("academicLibrary", { key: "missing" }), "This PDF is no longer in the library.");
  assert.equal(ask("academicLibrary", { key: "unavailable" }), "This saved PDF is unavailable on this device.");
});
