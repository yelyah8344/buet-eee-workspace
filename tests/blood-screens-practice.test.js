"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("Laboratory draws readings rows, results, cover sheet, report paper and messages literally", () => {
  const lab = (part, data) => ask("laboratory", { part, ...data });

  const rows = lab("rows", { rows: [[special, "2.5"]] });
  assert.equal(rows.length, 6);
  assert.equal(rows[0][0], "tr");
  assert.equal(text(rows[0][2][0]), "1");
  assert.equal(rows[0][2][0][1].scope, "row");
  assert.equal(rows[0][2][1][2][0][1].value, special);
  assert.equal(rows[0][2][1][2][0][1]["aria-label"], "Changed, row 1");
  assert.equal(rows[0][2][2][2][0][1].value, "2.5");
  assert.equal(rows[0][2][2][2][0][1]["aria-label"], "Measured, row 1");

  const empty = lab("result", { any: false, example: false, ready: false, names: [special, ""] });
  assert.equal(empty.hideExample, false);
  assert.equal(empty.hideClear, true);
  assert.equal(empty.status, "Your graph and result will show here.");
  assert.deepEqual(empty.labels, [special, "Measured"]);

  const ready = lab("result", {
    any: true, example: false, ready: true, names: [special, special], repeated: false,
    skipped: ["3"], headline: special, lines: [special],
  });
  assert.equal(ready.hideExample, true);
  assert.equal(ready.hideClear, false);
  assert.equal(ready.status, "Row 3 is left out until both boxes are filled.");
  assert.equal(ready.chartTitle, special + " against " + special);
  assert.equal(text(ready.headline), special);
  assert.equal(ready.headline[1].class, "lab-headline");
  assert.equal(text(ready.list), special);

  const courses = lab("courses", { courses: [{ code: special, name: special }] });
  assert.equal(courses[0][1].value, special);
  assert.equal(courses[0][1].label, special);

  const cover = lab("cover", { cover: {
    courseNo: special, courseTitle: special, experimentNo: "1", experimentName: special,
    level: "2", term: "2", section: "C", performed: "2026-12-28", submitted: "2027-01-05",
    name: special, studentId: "2400000", group: "4", partners: special, first: true,
  } });
  assert.equal(cover[1].class, "lab-cover-page");
  assert.match(text(cover), /28 December 2026/);
  assert.match(text(cover), /5 January 2027/);
  assert.ok(text(cover).includes(special));
  assert.equal(cover[2][1][0], "img");
  assert.equal(cover[2][1][1].src, "assets/buet-eee-logo.svg");

  const paper = lab("paper", {
    report: { title: special, aim: special, method: "", discussion: "", conclusion: special },
    cover: { first: false }, hasReadings: true,
    typed: [[special, "2.5"]], labels: ["X", "Y"], results: [["Slope", special]], caption: special,
  });
  assert.equal(paper[0][0], "h1");
  assert.equal(text(paper[0]), special);
  assert.equal(text(paper[1]), "Aim");
  assert.equal(text(paper[2]), special);
  assert.equal(text(paper[3]), "Readings");
  assert.equal(paper[4][0], "table");
  assert.equal(paper[5][0], "figure");
  assert.equal(paper[5][2][0][0], "canvas");
  assert.equal(text(paper[5][2][1]), special);
  assert.equal(text(paper[6]), "Results");
  assert.equal(text(paper[8]), "Conclusion");
  assert.deepEqual(lab("open", { report: { aim: "x" }, cover: {} }), { openWrite: true, openCover: false });
  assert.equal(lab("message", { key: "tooManyRows" }), "Use at most 1000 rows.");
});

test("Command Palette draws dialog, literal result rows, selection state, steps and metadata", () => {
  const cp = (part, data) => ask("commandPalette", { part, ...data });

  const meta = cp("meta", {});
  assert.deepEqual(meta.categories, ["view", "engineering", "course", "notebook", "deck"]);
  assert.equal(meta.categoryLabels.notebook, "Notes");

  const dialog = cp("dialog", {});
  assert.equal(dialog[0][1].class, "cmd-palette-head");
  assert.equal(dialog[1][2][1][1].role, "combobox");
  assert.equal(dialog[3][1].id, "cmd-palette-results");

  const results = cp("results", {
    activeIndex: 1,
    items: [
      { title: "First", subtitle: "Sub", badge: "View" },
      { title: special, subtitle: special, badge: special },
    ],
  });
  assert.equal(results.status, "2 results (Enter to jump, Up/Down to move)");
  assert.equal(results.activeId, "cmd-palette-opt-1");
  assert.equal(results.rows[0][1]["aria-selected"], "false");
  assert.equal(results.rows[1][1]["aria-selected"], "true");
  assert.deepEqual(results.rows[1][1].do.click, ["pick", "1"]);
  assert.equal(text(results.rows[1]), special + special + special);

  const empty = cp("results", { activeIndex: -1, items: [] });
  assert.equal(empty.status, "No matching views, tools, courses, or items.");
  assert.equal(empty.activeId, "");

  assert.equal(cp("step", { count: 3, activeIndex: 0, key: "ArrowUp" }), 2);
  assert.equal(cp("step", { count: 3, activeIndex: 2, key: "ArrowDown" }), 0);

  const described = cp("items", {
    items: [{ uid: "course:L1T1:EEE 101", category: "course", id: "EEE 101", sem: "L1T1", semLabel: special, code: "EEE 101", name: special, theory: false, active: true }],
  });
  assert.equal(described[0].title, "EEE 101 - " + special);
  assert.equal(described[0].subtitle, special + " (Active term) · Sessional");
  assert.equal(described[0].badge, "Course");
});

test("Welcome Tour draws cards, safe rich text with literal special characters, SVG icons and steps", () => {
  const wt = (part, data) => ask("welcomeTour", { part, ...data });

  const sections = wt("sections", {});
  assert.ok(Array.isArray(sections) && sections.length >= 15);
  assert.equal(sections[0].id, "today");

  const splash = wt("card", { kind: "splash", terms: [{ id: "L1T1", label: special }] });
  assert.equal(splash[1][0], "svg");
  assert.equal(splash[1][2][0][0], "use");
  assert.equal(text(splash[5][2][0]), "Which term are you in? " + special);

  const section = wt("card", { kind: "section", icon: "study", name: special, lead: special, titles: [special] });
  assert.equal(section[1][2][0][0], "svg");
  assert.equal(text(section[3]), special);
  assert.equal(text(section[4]), special);
  assert.equal(text(section[5][2][0]), special);
  assert.deepEqual(section[6][2][0][1].do.click, ["next"]);

  const done = wt("card", { kind: "done", name: "Study · " + special });
  assert.equal(text(done[2]), "That\u{2019}s " + special);

  const tip = wt("tip", {
    icon: "routine", name: special, pos: 2, total: 4, idx: 2,
    title: special, text: "Press <b>Next</b> for " + special, click: true, target: "nav [data-view=\"routine\"]",
  });
  assert.equal(tip[0][2][0][1].style, "width:50%");
  assert.equal(text(tip[1]), special + " · 2 of 4");
  assert.equal(text(tip[2]), special);
  assert.equal(tip[3][2][1][0], "b");
  assert.equal(text(tip[3][2][1]), "Next");
  assert.equal(tip[3][2][2], " for " + special);
  assert.equal(text(tip[4]), "Click the highlighted tab to continue");
  assert.equal(tip[5][2][0][1]["data-wt"], "back");
  assert.equal(text(tip[5][2][3]), "Skip");

  assert.equal(wt("guideLabel", { name: special }), "Help with " + special);
  assert.equal(wt("shell", {}).length, 7);
});

test("Term Final Practice draws blank choices with value='', pickers, pagination and literal questions", () => {
  const tfp = (part, data) => ask("termFinalPractice", { part, ...data });

  const sel = tfp("select", { previous: "missing", placeholder: "All chapters", items: [{ value: "0", label: special }] });
  assert.equal(sel.options[0][1].value, "");
  assert.equal(text(sel.options[0]), "All chapters");
  assert.equal(sel.options[1][1].value, "0");
  assert.equal(text(sel.options[1]), special);
  assert.equal(sel.value, "");
  assert.equal(sel.disabled, false);

  const emptySel = tfp("select", { previous: "", placeholder: "All lessons", items: [] });
  assert.equal(emptySel.options[0][1].value, "");
  assert.equal(emptySel.disabled, true);

  const pickers = tfp("pickers", {
    hasCourse: true, chapter: "1", lesson: "1.2", total: 5,
    chapters: [{ index: "1", label: special, total: 5, lessons: [{ section: "1.1", title: "One", count: 2 }, { section: "1.2", title: special, count: 3 }] }],
  });
  assert.equal(pickers.stage, "questions");
  assert.equal(pickers.hideAllCourses, false);
  assert.equal(pickers.chapters[0][1]["data-key"], "");
  assert.equal(pickers.chapters[0][1]["aria-pressed"], "false");
  assert.equal(pickers.chapters[1][1]["aria-pressed"], "true");
  assert.equal(pickers.chapters[3][1].class, "tf-lesson-row");
  assert.equal(pickers.chapters[3][1]["aria-pressed"], "true");
  assert.ok(text(pickers.chapters[3]).includes(special));

  const q = tfp("question", {
    index: 0, idPrefix: "tf-a-", reveal: true, isCt: false,
    course: special, exam: special, q: "Check " + special, a: "Ans " + special, by: "solved",
  });
  assert.equal(text(q.head), "Item 1 · " + special + " · " + special);
  assert.equal(text(q.question), "Check " + special);
  assert.equal(q.button[1]["aria-controls"], "tf-a-0");
  assert.equal(q.answer[1].hidden, true);
  assert.equal(text(q.answer[2][0]), "Not from your handbook. Worked out for this app, so check it before you rely on it.");
  assert.equal(text(q.answer[2][1]), "Ans " + special);

  const state = tfp("listState", { state: "list", total: 45, course: special, pageSize: 20, page: 1, book: 1, solved: 2 });
  assert.equal(state.fact, "45 questions in " + special);
  assert.equal(state.status, "1 has a handbook answer. 2 have answers worked out for this app.");
  assert.equal(state.pageLabel, "21–40 of 45");
  assert.equal(state.disablePrev, false);
  assert.equal(state.disableNext, false);

  const overview = tfp("listState", { state: "overview", count: 1234, hasTerms: true });
  assert.equal(overview.fact, "1,234 past questions");
  assert.deepEqual(tfp("mode", { pageSize: 20 }), { prev: "Previous page", next: "Next page" });
  assert.equal(tfp("backTopic", { section: "1.2", title: special }), "Back to 1.2 " + special);
});

test("CT Archive draws blank filter options with value='', literal questions, exam labels and analytics", () => {
  const cta = (part, data) => ask("ctArchive", { part, ...data });

  const sel = cta("select", { previous: "none", hasBlank: true, blankLabel: "All courses", entries: [{ value: "EEE 101", label: special }] });
  assert.equal(sel.options[0][1].value, "");
  assert.equal(text(sel.options[0]), "All courses");
  assert.equal(sel.value, "");
  assert.equal(text(sel.options[1]), special);

  const list = cta("list", {
    savedCount: 2,
    rows: [{
      id: "q1", semLabel: "L-2 T-2", course: special, year: "2024-25", ctNumber: 1,
      questionNumber: "1(a)", marks: 1, teacher: special, topic: special, chapter: special,
      question: special, solution: special, hasImage: true,
    }],
  });
  assert.equal(list.fact, "2 CT questions");
  assert.equal(list.hideFilters, false);
  assert.equal(list.status, "1 of 2 shown");
  const li = list.items[0];
  assert.equal(text(li[2][0]), "L-2 T-2 · " + special + " · 2024-25 · CT 1 · Q1(a) · 1 mark · " + special);
  assert.equal(text(li[2][1]), "Topic: " + special + " · Chapter: " + special);
  assert.equal(text(li[2][2]), special);
  assert.equal(li[2][3][0], "figure");
  assert.equal(li[2][3][2][0][1].alt, special + " CT 1 Q1(a)");
  assert.equal(li[2][4][1]["aria-controls"], "ct-ans-0");
  assert.deepEqual(li[2][4][1].do.click, ["toggle", "0"]);
  assert.equal(li[2][5][1].hidden, true);
  assert.equal(text(li[2][5]), special);
  assert.deepEqual(li[2][6][2][0][1].do.click, ["edit", "q1"]);
  assert.deepEqual(li[2][6][2][1][1].do.click, ["delete", "q1"]);

  const an = cta("analytics", {
    totalQuestions: 5, ctQuestions: 2, finalQuestions: 3, marksText: "45",
    topicCount: 2, gapCount: 1, nYears: 3, referenceYear: 2025, cutoffYear: 2023, unmarkedQuestions: 1,
    hasTop: true, topTopic: special, topFrequency: 1, hasTopYear: true, topLastYear: 2024,
    sem: "L2T2", semLabel: "L-2 T-2", hasFinals: true, semHasFinals: true,
    hasCourse: true, topPriorityCount: 2, topMarksCount: 2,
  });
  assert.equal(an.fact, special);
  assert.equal(an.lead, "Highest priority topic, asked 1 time, last in 2024.");
  assert.equal(an.status, "Reference year: 2025. Lookback window: 2023 to 2025. 1 archive entries have no printed marks (counted as 0 marks).");
  assert.equal(an.countsCaption, "Term-final questions in each chapter");
  assert.deepEqual(an.countsHeaders, ["Chapter", "Questions"]);
  assert.equal(an.kpis.length, 5);
  assert.equal(text(an.kpis[0]), "5Total questions");

  assert.equal(cta("message", { key: "imported", added: 1, skipped: 2 }), "Imported 1 CT question (2 duplicate skipped).");
  assert.equal(cta("message", { key: "deleteConfirm", course: special, ctNumber: 2, questionNumber: "3" }), "Delete " + special + " CT 2 Q3?");
});
