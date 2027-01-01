"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");

const scripts = ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js", "term-final-practice.js", "academics.js"];

function makeDom() {
  const makeNode = (tag = "div") => {
    const node = {
      localName: tag.toLowerCase(),
      tagName: tag.toUpperCase(),
      parentNode: null,
      children: [],
      childNodes: [],
      attrs: {},
      style: { setProperty() {}, cssText: "" },
      dataset: {},
      classList: { add() {}, remove() {} },
      listeners: {},
      get textContent() {
        return this.childNodes.map(c => c.nodeType === 3 ? c.data : c.textContent).join("");
      },
      set textContent(v) {
        this.childNodes = v === "" || v == null ? [] : [{ nodeType: 3, data: String(v), parentNode: this }];
        this.children = [];
      },
      get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; },
      append(...items) {
        for (const item of items) {
          item.parentNode = this;
          this.childNodes.push(item);
          if (item.nodeType !== 3) this.children.push(item);
        }
      },
      replaceChildren(...items) {
        this.childNodes = [];
        this.children = [];
        this.append(...items);
      },
      replaceWith(next) {
        if (!this.parentNode) return;
        const p = this.parentNode;
        const i = p.childNodes.indexOf(this);
        if (i >= 0) { next.parentNode = p; p.childNodes[i] = next; }
        const ci = p.children.indexOf(this);
        if (ci >= 0 && next.nodeType !== 3) p.children[ci] = next;
      },
      remove() {
        if (!this.parentNode) return;
        const p = this.parentNode;
        const i = p.childNodes.indexOf(this);
        if (i >= 0) p.childNodes.splice(i, 1);
        const ci = p.children.indexOf(this);
        if (ci >= 0) p.children.splice(ci, 1);
      },
      setAttribute(name, value) { this.attrs[name] = value; if (name === "class") this.className = value; },
      removeAttribute(name) { delete this.attrs[name]; },
      addEventListener(type, run) { (this.listeners[type] ||= []).push(run); },
      click() {
        const path = [];
        for (let cur = this; cur; cur = cur.parentNode) path.push(cur);
        for (const cur of path) {
          for (const fn of cur.listeners.click || []) fn({ type: "click", target: this, currentTarget: cur, composedPath: () => path });
        }
      },
    };
    return node;
  };
  const makeText = data => ({ nodeType: 3, data: String(data), parentNode: null, remove() {}, replaceWith() {} });
  return { makeNode, makeText };
}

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
  const { makeNode, makeText } = makeDom();
  const nodes = {};
  window.document.getElementById = id => nodes[id] ||= stub();
  window.document.createElement = makeNode;
  window.document.createTextNode = makeText;
  nodes["academics-courses"] = makeNode("ul");
  window.document.dispatchEvent({ type: "planner:view", detail: "academics" });
  const rows = nodes["academics-courses"].children;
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
  const { makeNode, makeText } = makeDom();
  const nodes = {};
  window.document.getElementById = id => nodes[id] ||= stub();
  window.document.createElement = makeNode;
  window.document.createTextNode = makeText;
  nodes["academics-courses"] = makeNode("ul");
  window.document.dispatchEvent({ type: "planner:view", detail: "academics" });

  const row = nodes["academics-courses"].children.find(item => item.children[0].children[0].textContent === "HUM 127/277/137");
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
