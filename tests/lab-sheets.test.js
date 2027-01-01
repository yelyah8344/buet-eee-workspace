"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window: { LabSheets } } = boot({ scripts: ["lab-sheets.js"] });

function sheet(term, course, group, slug, title = slug) {
  const folder = term.replace(/^L-(\d) T-(\d)$/, "L$1-T$2");
  return { term, course, group, title, file: `lab-sheets/${folder}/${course}/${slug}.pdf`, bytes: 100 };
}

const hardware = sheet("L-1 T-1", "EEE 102", "Hardware", "hardware-experiment-1", "Experiment 1");
const software = sheet("L-1 T-1", "EEE 102", "Software", "software-experiment-1", "Experiment 1");
const practice = sheet("L-1 T-1", "CSE 110", "", "practice-problems");
const later = sheet("L-2 T-2", "EEE 206", "", "experiment-1");
const entries = [hardware, software, practice, later];

test("lab sheet index groups entries by term, course and experiment type", () => {
  const index = LabSheets.groupIndex(entries);
  assert.deepEqual([...index.keys()], ["L-1 T-1", "L-2 T-2"]);
  const courses = index.get("L-1 T-1");
  assert.deepEqual([...courses.keys()], ["EEE 102", "CSE 110"]);
  assert.deepEqual([...courses.get("EEE 102").keys()], ["Hardware", "Software"]);
  assert.equal(courses.get("EEE 102").get("Software")[0], software);
  assert.equal(courses.get("CSE 110").get("")[0], practice);
});

test("lab sheet selection restores the file and falls back within the selected term and course", () => {
  const index = LabSheets.groupIndex(entries);
  const saved = { term: software.term, course: software.course, file: software.file };
  assert.equal(LabSheets.resolveSelection(index, saved).sheet, software);
  const moved = { ...software, file: "handbooks/" + software.file };
  assert.equal(LabSheets.resolveSelection(LabSheets.groupIndex([hardware, moved]), saved).sheet, moved);
  assert.equal(LabSheets.resolveSelection(index, { ...saved, file: later.file }).sheet, hardware);
  assert.equal(LabSheets.resolveSelection(index, { term: later.term, course: practice.course }).sheet, later);
  assert.equal(LabSheets.resolveSelection(index, { term: practice.term, course: practice.course }).sheet, practice);
});

test("lab sheet index ignores invalid rows and files outside the expected term and course", () => {
  const index = LabSheets.groupIndex([
    null,
    { ...hardware, file: "https://example.com/experiment.pdf" },
    { ...software, file: hardware.file.replace("hardware-experiment-1.pdf", "../experiment.pdf") },
    { ...practice, file: later.file },
    { ...later, group: "Other" },
    { ...later, bytes: 0 },
    { ...later, title: "" },
    later,
  ]);
  assert.deepEqual([...index.keys()], [later.term]);
  assert.equal(LabSheets.resolveSelection(index).sheet, later);
  assert.equal(LabSheets.resolveSelection(LabSheets.groupIndex("<html>")).sheet, undefined);
});

test("a course opened from Academics is still the chosen one after signing in", async () => {
  const make = (localName = "div") => {
    const attrs = {};
    return { localName, attrs, hidden: true, dataset: {}, childNodes: [],
      closest: () => true, focus() {}, addEventListener() {},
      append(...kids) { for (const k of kids) { k.parentNode = this; this.childNodes.push(k); } },
      remove() { const i = this.parentNode?.childNodes.indexOf(this) ?? -1; if (i >= 0) this.parentNode.childNodes.splice(i, 1); },
      get lastChild() { return this.childNodes.at(-1); },
      setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; },
      replaceWith(next) { const i = this.parentNode?.childNodes.indexOf(this) ?? -1; if (i >= 0) { next.parentNode = this.parentNode; this.parentNode.childNodes[i] = next; } },
      replaceChildren(...kids) { this.childNodes = []; this.append(...kids); } };
  };
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, make());
    return elements.get(id);
  };
  let signedIn = false;
  const shown = [];
  const { window } = boot({ scripts: ["lab-sheets.js"], globals: {
    AbortController,
    LabDeck: { show: step => shown.push(step) },
    PlannerAccount: { fetchLabSheets: async () => signedIn ? entries : null },
  } });
  window.document.getElementById = get;
  window.document.createElement = make;
  window.document.createTextNode = data => ({ nodeType: 3, data });
  for (const code of ["EEE 206", "EEE 306", "EEE 310", "EEE 312"]) assert.equal(window.LabSheets.has(code), true);
  assert.equal(window.LabSheets.has("CE 106"), false);

  await window.LabSheets.focus({ term: later.term, course: later.course });
  assert.deepEqual([get("lab-sheets").hidden, shown], [true, ["sheet"]]);
  signedIn = true;
  window.document.dispatchEvent({ type: "planner:account-session" });
  await window.LabSheets.focus();
  assert.deepEqual([get("lab-sheets").hidden, get("lab-sheets-term").value, get("lab-sheets-course").value], [false, later.term, later.course]);

  // The picker is already open: another course from Academics replaces the choice.
  await window.LabSheets.focus({ term: practice.term, course: practice.course });
  assert.deepEqual([get("lab-sheets-course").value, get("lab-sheets-experiment").value], [practice.course, practice.file]);
});

test("a term without sheets stays chosen, and an older term's choice does not replace it", async () => {
  const make = (localName = "div") => {
    const attrs = {};
    return { localName, attrs, hidden: true, dataset: {}, childNodes: [],
      closest: () => true, focus() {}, addEventListener() {},
      append(...kids) { for (const k of kids) { k.parentNode = this; this.childNodes.push(k); } },
      remove() { const i = this.parentNode?.childNodes.indexOf(this) ?? -1; if (i >= 0) this.parentNode.childNodes.splice(i, 1); },
      get lastChild() { return this.childNodes.at(-1); },
      setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; },
      replaceWith(next) { const i = this.parentNode?.childNodes.indexOf(this) ?? -1; if (i >= 0) { next.parentNode = this.parentNode; this.parentNode.childNodes[i] = next; } },
      replaceChildren(...kids) { this.childNodes = []; this.append(...kids); } };
  };
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, make());
    return elements.get(id);
  };
  let active = "L3T1";
  const { window } = boot({ scripts: ["lab-sheets.js"],
    storage: { "planner:lab-sheets:last": JSON.stringify({ term: later.term, course: later.course, sem: "L2T2" }) },
    globals: {
      AbortController,
      BUET_CATALOG: { active: () => active, SEMESTERS: {
        L2T2: { label: "L-2 T-2", courses: [{ code: "EEE 206" }] }, L3T1: { label: "L-3 T-1", courses: [{ code: "EEE 306" }] } } },
      PlannerAccount: { fetchLabSheets: async () => entries },
    } });
  window.document.getElementById = get;
  window.document.createElement = make;
  window.document.createTextNode = data => ({ nodeType: 3, data });
  await window.LabSheets.focus();
  assert.deepEqual([get("lab-sheets-term").value, get("lab-sheets-open").disabled], ["L-3 T-1", true]);
  assert.match(get("lab-sheets-status").textContent, /no lab sheets for L-3 T-1 yet/);
  get("lab-sheets-term").value = practice.term;
  get("lab-sheets-term").onchange();
  assert.deepEqual([get("lab-sheets-open").disabled, get("lab-sheets-status").textContent], [false, ""]);
  active = "L2T2";
  window.document.dispatchEvent({ type: "planner:view", detail: "laboratory" });
  assert.equal(get("lab-sheets-term").value, "L-2 T-2");
});

test("the desktop lab picker reads through the account and aborts a PDF request on sign-out", async () => {
  const calls = [];
  const opened = [];
  const make = (localName = "div") => {
    const attrs = {};
    return { localName, attrs, hidden: true, dataset: {}, childNodes: [],
      closest: () => true, focus() {}, addEventListener() {},
      append(...kids) { for (const k of kids) { k.parentNode = this; this.childNodes.push(k); } },
      remove() { const i = this.parentNode?.childNodes.indexOf(this) ?? -1; if (i >= 0) this.parentNode.childNodes.splice(i, 1); },
      get lastChild() { return this.childNodes.at(-1); },
      setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; },
      replaceWith(next) { const i = this.parentNode?.childNodes.indexOf(this) ?? -1; if (i >= 0) { next.parentNode = this.parentNode; this.parentNode.childNodes[i] = next; } },
      replaceChildren(...kids) { this.childNodes = []; this.append(...kids); } };
  };
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, make());
    return elements.get(id);
  };
  let signedIn = false;
  let resolveFile;
  const { window } = boot({ scripts: ["lab-sheets.js"], globals: {
    AbortController,
    async fetch() { assert.fail("lab sheets must use the account transport"); },
    PlannerAccount: {
      async fetchLabSheets(request) {
        calls.push(request);
        if (!signedIn) return null;
        if (!request.file) return [hardware];
        return new Promise(resolve => { resolveFile = resolve; });
      },
    },
    PlannerHandbookReader: { async open(request) { opened.push(request); } },
  } });
  window.document.getElementById = get;
  window.document.createElement = make;
  window.document.createTextNode = data => ({ nodeType: 3, data });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const sessionChanged = () => window.document.dispatchEvent({ type: "planner:account-session" });
  await window.LabSheets.focus();
  assert.equal(get("lab-sheets").hidden, true);

  signedIn = true;
  sessionChanged();
  await window.LabSheets.focus();
  assert.equal(get("lab-sheets").hidden, false);
  const open = get("lab-sheets-open").onclick;
  open();
  assert.equal(calls.at(-1).file, "handbooks/" + hardware.file);
  resolveFile(new Uint8Array([37, 80, 68, 70, 45]));
  await tick();
  assert.equal(opened.length, 1);

  open();
  const pending = calls.at(-1).signal;
  signedIn = false;
  sessionChanged();
  assert.equal(pending.aborted, true);
  assert.equal(opened[0].signal.aborted, true);
  assert.equal(get("lab-sheets").hidden, true);
  resolveFile(new Uint8Array([37, 80, 68, 70, 45]));
  await tick();
  assert.equal(opened.length, 1);
});
