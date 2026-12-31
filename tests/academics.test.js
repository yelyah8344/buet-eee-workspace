"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");

const scripts = ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js", "term-final-practice.js", "academics.js"];

test("question counts group the same valid entries shown in Term Final Practice", () => {
  const { window } = boot({ scripts });
  window.BUET_TERM_FINALS = { L2T2: { "EEE 207": { chapters: [
    { label: "Op-amps", lessons: [{ id: "1.1", questions: [
      { exam: "2019-20 Q1(a)", q: "Find the gain." },
      { exam: "2019-20 Q1(b)", q: "Find the bandwidth." },
      { exam: "2020-21 Q3(a)", q: " " }
    ] }] },
    { label: "Filters", lessons: [{ id: "2.1", questions: [
      { exam: "2020-21 Q5(a)", q: "Find the cutoff." },
      { q: "Draw the response." }
    ] }] }
  ] } } };
  const counts = (...args) => JSON.parse(JSON.stringify(window.TermFinals.counts(...args)));
  assert.deepEqual(counts("L2T2", "EEE 207"), [["Op-amps", 2], ["Filters", 2]]);
  assert.deepEqual(counts("L2T2", ""), [["EEE 207", 4]]);
  assert.deepEqual(counts("", "EEE 207"), counts("L2T2", "EEE 207"));
  assert.deepEqual(counts("L2T2", "EEE 999"), []);
});

test("a lab course opens its own sheets, and one without sheets opens its notes", () => {
  const { window } = boot({
    globals: { AbortController }, storage: { bsd_active_sem_v1: "L2T1" },
    scripts: ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js",
      "study-catalog.js", "study.js", "term-final-practice.js", "lab-sheets.js", "academics.js"],
  });
  const node = () => ({ children: [], style: { setProperty() {} }, dataset: {}, classList: { add() {} },
    append(...items) { this.children.push(...items); }, setAttribute() {}, addEventListener(type, run) { this[type] = run; } });
  const nodes = {};
  window.document.getElementById = id => nodes[id] ||= stub();
  window.document.createElement = node;
  let rows = [];
  nodes["academics-courses"] = { replaceChildren: (...items) => { rows = items; } };
  window.document.dispatchEvent({ type: "planner:view", detail: "academics" });
  const main = code => rows.map(row => row.children[0]).find(button => button.children[0].textContent === code);

  let opened;
  window.LabSheets = { has: () => true, focus: want => { opened = want; } };
  window.Notebooks = { show: (...args) => { opened = args; } };
  assert.equal(main("EEE 202").children[2].textContent, "Lab sheets");
  main("EEE 202").click();
  assert.deepEqual({ ...opened }, { term: "L-2 T-1", course: "EEE 202" });
  assert.equal(main("HUM 272").children[2].textContent, "Notes only");
  main("HUM 272").click();
  assert.deepEqual(opened, ["L2T1", "HUM 272"]);
});

test("the combined HUM row opens the HUM 277 topics, handbook and questions, and keeps its own notes", async () => {
  const { window } = boot({
    storage: { bsd_active_sem_v1: "L1T2" },
    scripts: ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js",
      "study-catalog.js", "study.js", "term-finals-index.js", "term-final-practice.js", "academics.js"],
  });
  const nodes = {};
  window.document.getElementById = id => nodes[id] ||= stub();
  window.document.createElement = () => ({
    children: [], style: { setProperty() {} }, dataset: {}, classList: { add() {}, remove() {} },
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
    setAttribute() {}, addEventListener(type, run) { this[type] = run; },
  });
  let rows = [];
  window.document.getElementById("academics-courses").replaceChildren = (...items) => { rows = items; };
  window.document.dispatchEvent({ type: "planner:view", detail: "academics" });

  const row = rows.find(item => item.children[0].children[0].textContent === "HUM 127/277/137");
  const [main, more] = row.children;
  const topics = window.BUET_STUDY.L1T2.find(c => c.code === "HUM 277").topics.length;
  assert.equal(main.children[2].textContent, "0 of " + topics + " topics done");
  assert.deepEqual(more.children.map(b => b.textContent), ["Handbook", "240 past questions", "Notes"]);

  const press = label => more.children.find(b => b.textContent === label).click();
  main.click();
  assert.equal(nodes["study-course"].value, "HUM 277");
  press("240 past questions");
  assert.equal(nodes["tf-term"].value, "L1T2");
  assert.equal(nodes["tf-course"].value, "HUM 277");
  window.PlannerHandbookFiles = { read: async () => new Uint8Array([1]) };
  const opened = new Promise(resolve => { window.PlannerHandbookReader = { open: async file => { resolve(file.fileName); return true; } }; });
  press("Handbook");
  assert.equal(await opened, "HUM277.pdf");
  let shown;
  window.Notebooks = { show: (...args) => { shown = args; } };
  press("Notes");
  assert.deepEqual(shown, ["L1T2", "HUM 127/277/137"]);
});
