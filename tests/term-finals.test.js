// Term Final Practice: Term > Course > Chapter > Lesson tree and question lookup.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const SCRIPTS = ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js", "study-catalog.js",
  "term-finals-L1T1.js", "term-finals-L1T2.js", "term-finals-L2T1.js", "term-finals-L2T2.js", "term-finals-L3T1.js", "term-final-practice.js"];

test("terms with questions come in curriculum order", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const terms = w.TermFinals.terms();
  assert.ok(terms.includes("L2T2"));
  const order = w.BUET_CATALOG.SEM_ORDER;
  assert.deepEqual([...terms], [...order.filter(t => terms.includes(t))]);
});

test("L2T2 lessons are the Study tab's sections under their handbook chapter", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const tree = w.TermFinals.tree("L2T2");
  assert.deepEqual([...tree.map(c => c.code)], ["EEE 205", "EEE 207", "EEE 209", "MATH 357", "ME 267"]);
  const study = new Set(w.BUET_STUDY.L2T2.flatMap(c => c.topics.map(t => c.code + "/" + t.section)));
  for (const c of tree) for (const ch of c.chapters) for (const l of ch.lessons) {
    assert.ok(study.has(c.code + "/" + l.section), c.code + " " + l.section);
    assert.equal(Number(l.section.split(".")[0]), Number(ch.label.match(/^Ch (\d+)/)[1]), c.code + " " + l.section);
  }
  assert.equal(tree[0].chapters[1].label, "Ch 2: Synchronous Machines");
  assert.equal(tree[0].title, "Energy Conversion II");
});

test("every question in every term has an id, exam tag and text, and ids are unique per course", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  for (const [sem, courses] of Object.entries(w.BUET_TERM_FINALS)) {
    assert.ok(w.BUET_CATALOG.SEMESTERS[sem], sem);
    for (const [code, course] of Object.entries(courses)) {
      const ids = new Set();
      for (const ch of course.chapters) for (const l of ch.lessons) for (const q of l.questions) {
        assert.ok(q.q.trim() && q.exam && q.id, sem + " " + code + " " + q.id);
        assert.match(q.exam, /\d{4}-\d{2} Q\d/);
        assert.ok(!ids.has(q.id), "duplicate " + q.id);
        ids.add(q.id);
      }
    }
  }
});

test("questionsFor finds a lesson's questions and skips blanks", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  w.BUET_TERM_FINALS.L1T1 = { "EEE 101": { chapters: [{ label: "Ch 1: DC", lessons: [{ id: "1.1", title: "All past questions",
    questions: [{ id: "x", exam: "2019-20 Q1(a)", q: "Find R.", a: "4 Ω" }, { id: "y", exam: "2019-20 Q1(b)", q: " " }] }] }] } };
  assert.equal(w.TermFinals.questionsFor("L1T1", "EEE 101", "1.1").length, 1);
  assert.equal(w.TermFinals.questionsFor("L1T1", "EEE 101", "9.9").length, 0);
  const course = w.TermFinals.tree("L1T1")[0];
  assert.equal(course.title, "Electrical Circuit I");
  assert.equal(course.chapters[0].lessons[0].count, 1);
});

test("every handbook figure a question names ships as an SVG, and no figure placeholder is left", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { window: w } = boot({ scripts: SCRIPTS });
  const all = w.BUET_TERM_FINALS;
  const used = new Set();
  let placeholders = 0;
  for (const sem in all) for (const code in all[sem]) for (const ch of all[sem][code].chapters)
    for (const l of ch.lessons) for (const q of l.questions) for (const t of [q.q, q.a || ""]) {
      for (const m of t.matchAll(/\[\[fig:([^|\]]+)/g)) used.add(m[1]);
      if (t.includes("[Figure in the handbook]")) placeholders++;
    }
  assert.ok(used.size > 1000, "figures referenced: " + used.size);
  assert.equal(placeholders, 0);
  const dir = path.join(__dirname, "..", "web", "assets", "term-figures");
  for (const key of used) {
    assert.match(key, /^[A-Z]+\d+\/[\w.-]+\.svg$/);
    assert.ok(fs.existsSync(path.join(dir, key)), key);
  }
});

test("EEE 203 starter diagram belongs to the 2017 question, not the 2021 timing answer", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const bank = w.BUET_TERM_FINALS.L2T1["EEE 203"].chapters.flatMap(ch => ch.lessons.flatMap(l => l.questions));
  const starter = bank.find(q => q.id === "EEE203-2017-18-Q2(c)");
  const timer = bank.find(q => q.id === "EEE203-2021-22-Q7(a)");
  const figures = w.TermFinals.parts(starter.q).filter(part => part.src);
  assert.equal(figures.length, 1);
  assert.match(figures[0].caption, /magnetic starter/i);
  assert.ok(!w.TermFinals.parts(timer.a).some(part => part.src === figures[0].src));
  assert.match(timer.a, /Time-delay relays/);
  assert.match(timer.a, /3, 5 and 6 s/);
  assert.equal(timer.by, "solved");
});

test("transformer test tables keep paired columns and app solutions stay out of prompts", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const rows = Object.values(w.BUET_TERM_FINALS.L2T1).flatMap(c => c.chapters.flatMap(ch => ch.lessons.flatMap(l => l.questions)));
  for (const id of ["EEE203-2014-15-Q2(b)", "EEE203-2010-11-Q3(b)"]) {
    const { q } = rows.find(item => item.id === id);
    assert.match(q, /Open[- ]circuit test .* \| Short[- ]circuit test/);
    assert.match(q, /V_\{OC\}.* \| .*V_\{SC\}/);
    assert.doesNotMatch(q, /\\(?:begin\{tabular\}|hline|textbf)/);
  }
  for (const item of rows) {
    assert.doesNotMatch(item.q, /Worked out for the app|\\itshape/, item.id);
    assert.doesNotMatch(item.a || "", /Worked out for the app|\\itshape/, item.id);
  }
});

test("EEE 203 theory answers belong to their own question", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const rows = new Map(w.BUET_TERM_FINALS.L2T1["EEE 203"].chapters.flatMap(ch => ch.lessons.flatMap(l => l.questions)).map(q => [q.id.slice(7), q]));
  for (const [id, words] of [["2022-23-Q2(a)", /derat/i], ["2024-25-Q8(c)", /CTs scale current/], ["2016-17-Q8(c)", /Oil provides insulation/],
    ["2014-15-Q3(a)", /KVL gives/], ["2021-22-Q6(b)", /air gap/], ["2018-19-Q8(b)", /DC injection/]]) assert.match(rows.get(id).a, words, id);
  const motor = rows.get("2022-23-Q7(a)");
  assert.equal(motor.by, "solved");
  assert.match(motor.a, /4ed5a839f3e2\.svg[\s\S]+e9f10eadc874\.svg/);
  const users = [...rows.values()].filter(q => (q.a || "").includes("8c8c27a8ebfe")).map(q => q.id.slice(7));
  assert.deepEqual(users, ["2024-25-Q2(b)"]);
});

test("shared exam drawings stay in prompts and worked diagrams stay in answers", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const rows = new Map();
  for (const term of Object.values(w.BUET_TERM_FINALS)) for (const course of Object.values(term))
    for (const chapter of course.chapters) for (const lesson of chapter.lessons)
      for (const q of lesson.questions) {
        rows.set(q.id, q);
        assert.doesNotMatch(q.q + (q.a || ""), /the handbook figure|Fig\. [.,]|Figures and \./i, q.id);
      }

  const images = (id, field = "q") => w.TermFinals.parts(rows.get(id)[field] || "").filter(p => p.src).map(p => p.src);
  for (const prefix of ["PHY165-2014-15-Q5", "PHY165-2016-17-Q5", "EEE207-2013-14-Q5"]) {
    const [source, reused] = prefix.startsWith("PHY") ? ["(b)", "(c)"] : ["(a)", "(b)"];
    assert.ok(images(prefix + source).length);
    assert.deepEqual(images(prefix + reused), images(prefix + source));
  }
  for (const id of ["CSE109-2016-17-Q8(a)", "EEE201-2015-16-Q6(b)", "EEE201-2015-16-Q1(b)",
    "EEE207-2022-23-Q7(b)", "EEE203-2022-23-Q1(c)"]) assert.equal(images(id).length, 1, id);
  assert.doesNotMatch(rows.get("EEE207-2022-23-Q7(b)").q, /omits/);
  assert.match(rows.get("EEE203-2022-23-Q1(c)").q, /Scott transformer/);
  assert.match(rows.get("EEE203-2024-25-Q8(b)").a, /Open delta/);
  assert.ok(!images("EEE203-2024-25-Q8(b)", "a").includes(images("EEE203-2022-23-Q1(c)")[0]));
  assert.equal(images("EEE203-2021-22-Q7(a)").length, 0);
  assert.equal(images("EEE203-2021-22-Q7(a)", "a").length, 2);
});

test("a figure line becomes an image part with its caption, and text around it stays", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const parts = w.TermFinals.parts("Find \\(I\\) in the circuit.\n[[fig:EEE207/exam-2018-19-001.svg|Fig for Q 1(b)]]\nAssume ideal op-amp.");
  assert.equal(parts.length, 3);
  assert.equal(parts[0], "Find \\(I\\) in the circuit.");
  assert.equal(parts[1].src, "assets/term-figures/EEE207/exam-2018-19-001.svg");
  assert.equal(parts[1].caption, "Fig for Q 1(b)");
  assert.equal(parts[2], "Assume ideal op-amp.");
  assert.equal(w.TermFinals.parts("[[fig:../x.svg|bad]]").length, 0);
  assert.equal(w.TermFinals.parts("[[fig:EEE311/an22b.svg|The sequence \\(r[n]\\).]]")[0].caption, "The sequence \\(r[n]\\).");
  assert.deepEqual([...w.TermFinals.parts("plain text")], ["plain text"]);
});

test("the index gives the same terms, chapters and counts as the questions themselves", () => {
  const { window: full } = boot({ scripts: SCRIPTS });
  const { window: index } = boot({ scripts: SCRIPTS.map(name => name === "term-finals-L1T1.js" ? "term-finals-index.js" : name)
    .filter(name => !/^term-finals-L/.test(name)) });
  assert.equal(index.BUET_TERM_FINALS, undefined);
  assert.deepEqual([...index.TermFinals.terms()], [...full.TermFinals.terms()]);
  for (const sem of full.TermFinals.terms()) {
    assert.equal(JSON.stringify(index.TermFinals.tree(sem)), JSON.stringify(full.TermFinals.tree(sem)), sem + ": run node tools/split-term-finals.mjs");
  }
});

test("an answer worked out for the app says so, and a handbook answer does not", () => {
  const { window: w } = boot({ scripts: ["bsd-store.js", "term-final-practice.js"] });
  const node = () => ({ children: [], dataset: {}, append(...items) { this.children.push(...items); }, setAttribute() {}, addEventListener() {} });
  w.document.createElement = node;
  const answer = question => w.TermFinals.questionNode({ question: { id: "x", q: "Find R.", a: "4", ...question }, ref: { sem: "L1T1", course: "EEE 101", id: "x" } })
    .children.at(-1).children.map(child => child.textContent ?? child);
  assert.deepEqual(answer({}), ["4"]);
  assert.deepEqual(answer({ by: "solved" }), ["Not from your handbook. Worked out for this app, so check it before you rely on it.", "4"]);
});

test("a term loads once, on demand, and a failed load can be retried", async () => {
  const { window: w } = boot({ scripts: ["bsd-store.js", "term-finals-index.js", "term-final-practice.js"] });
  const added = [];
  w.document.createElement = () => ({ remove() {} });
  w.document.head.append = script => added.push(script);
  const told = [];
  w.document.addEventListener("planner:term-finals", event => { told.push(event.detail); });
  const node = { replaceChildren(...items) { this.items = items; } };
  let press;
  w.document.createElement = () => ({ remove() {}, addEventListener(type, run) { press = run; } });
  const first = w.TermFinals.load("L1T1");
  assert.equal(w.TermFinals.waiting(node, ["L1T1", "L1T1", "L3T2"]), "loading");
  assert.deepEqual(added.map(script => script.src), ["scripts/term-finals-L1T1.js"]);
  added[0].onerror();
  await first;
  assert.equal(w.TermFinals.waiting(node, ["L1T1"]), "failed");
  assert.equal(added.length, 1, "a failed term waits for the button");
  press();
  assert.equal(w.TermFinals.waiting(node, ["L1T1"]), "loading");
  assert.equal(added.length, 2);
  // Another term picked before the first one arrives.
  const other = w.TermFinals.load("L2T2");
  w.BUET_TERM_FINALS = { L2T2: {} };
  added[2].onload();
  await other;
  assert.deepEqual([...w.TermFinals.missing(["L1T1", "L2T2"])], ["L1T1"]);
  w.BUET_TERM_FINALS.L1T1 = {};
  added[1].onload();
  await w.TermFinals.load("L1T1");
  assert.equal(w.TermFinals.waiting(node, ["L1T1", "L2T2"]), "");
  assert.deepEqual([added.length, told], [3, ["L1T1", "L1T1", "L2T2", "L1T1"]]);
});

test("L3T1 practice follows Study sections and keeps the HUM graphs", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const courses = w.BUET_STUDY.L3T1;
  const tree = w.TermFinals.tree("L3T1");
  assert.deepEqual([...tree.map(c => c.code)], ["EEE 305", "EEE 307", "EEE 309", "EEE 311", "HUM 279"]);
  for (const c of tree) {
    const topics = courses.find(item => item.code === c.code).topics;
    const book = w.BUET_HANDBOOKS.L3T1[c.code];
    for (const chapter of c.chapters) {
      const number = Number(chapter.label.match(/^Ch (\d+)/)[1]);
      assert.equal(book.chapters[number - 1].label, chapter.label);
      for (const lesson of chapter.lessons) {
        const topic = topics.find(t => t.section === lesson.section);
        assert.equal(topic.title, lesson.title);
        assert.ok(topic.reading.length && topic.goal);
      }
    }
  }
  const bank = JSON.stringify(w.BUET_TERM_FINALS.L3T1);
  for (const graph of ["sc14", "cvp21", "cvpg"]) assert.ok(bank.includes("[[fig:HUM279/" + graph + ".svg"));
  assert.doesNotMatch(bank, /\[Figure[: ]|Coincident spectral lines|Should Royal outsource/);
});

test("every formula in the past questions can be shown", () => {
  const katex = require("katex");
  const { window: w } = boot({ scripts: SCRIPTS });
  const bad = [];
  for (const term of Object.values(w.BUET_TERM_FINALS)) for (const course of Object.values(term))
    for (const chapter of course.chapters) for (const lesson of chapter.lessons) for (const q of lesson.questions)
      for (const m of `${q.q}\n${q.a || ""}`.matchAll(/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g))
        try { katex.renderToString(m[1] ?? m[2], { strict: false }); } catch (error) { bad.push(`${q.id}: ${error.message}`); }
  assert.deepEqual(bad, []);
});

test("L2T2 includes worked answers and the corrected combined-cycle diagram", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  const questions = Object.values(w.BUET_TERM_FINALS.L2T2)
    .flatMap(c => c.chapters.flatMap(ch => ch.lessons.flatMap(l => l.questions)));
  for (const q of questions) assert.ok(q.a?.trim(), q.id);
  const cycle = questions.find(q => q.id === "ME267-2021-22-Q8(b)");
  assert.equal(cycle.by, "solved");
  assert.ok(cycle.a.includes("6\\to 7\\) for heat addition in the HRSG"));
  assert.ok(cycle.a.includes("[[fig:ME267/worked-combined.svg|"));
});

test("no LaTeX words are left in the text around the formulas", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  for (const term of Object.values(w.BUET_TERM_FINALS)) for (const c of Object.values(term))
    for (const ch of c.chapters) for (const l of ch.lessons) for (const q of l.questions) {
      const text = `${q.q} ${q.a}`.replace(/\\\(.*?\\\)|\\\[.*?\\\]|\\begin\{(align\*?|aligned|cases|array)\}.*?\\end\{\1\}/gs, "");
      assert.doesNotMatch(text, /\\(text[a-z]+|emph|underline|dots|cmidrule|small)|\\ \S/, q.id);
    }
});

test("every figure marker in the bank becomes a figure, so none shows as text", () => {
  const { window: w } = boot({ scripts: SCRIPTS });
  for (const term of Object.values(w.BUET_TERM_FINALS)) for (const c of Object.values(term))
    for (const ch of c.chapters) for (const l of ch.lessons) for (const q of l.questions) for (const text of [q.q, q.a || ""]) {
      const parts = [...w.TermFinals.parts(text)];
      assert.equal(parts.filter(p => p.src).length, text.split("[[fig:").length - 1, q.id);
      assert.ok(!parts.some(p => typeof p === "string" && p.includes("[[fig:")), q.id);
    }
});
