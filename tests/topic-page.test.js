// Brief 3: one page per topic — topic card actions, Past questions, TermFinals.countFor/open,
// Back to topic link, Give me problems in Teach lessons, and Academics "Study" label.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { boot, stub, ROOT, MemoryStorage } = require("./harness");

const BASE_SCRIPTS = [
  "bsd-store.js",
  "handbooks-manifest.js",
  "planner-blood.js", "planner-view.js",
  "planner-tools.js",
  "sessional.js",
  "app.js",
  "cgpa.js",
  "study-catalog.js",
  "term-finals-index.js",
];

const ALL_TERM_BANKS = [
  "term-finals-L1T1.js",
  "term-finals-L1T2.js",
  "term-finals-L2T1.js",
  "term-finals-L2T2.js",
  "term-finals-L3T1.js",
];

function createDom() {
  const byId = new Map();
  const docEvents = new Map();
  const makeNode = (tag = "div") => {
    let _id = "";
    let _text = "";
    let _className = "";
    const el = {
      tagName: tag.toUpperCase(),
      localName: tag.toLowerCase(),
      parentNode: null,
      get id() { return _id; },
      set id(val) { _id = val; if (val) byId.set(val, el); },
      get className() { return _className; },
      set className(val) {
        _className = String(val || "");
        el.classList.set = new Set(_className.split(/\s+/).filter(Boolean));
      },
      get textContent() {
        if (el.children.length === 0) return _text;
        return (_text ? [_text] : []).concat(el.children.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent)).join("");
      },
      set textContent(val) {
        _text = String(val ?? "");
        el.children = [];
      },
      value: "",
      title: "",
      type: "",
      href: "",
      src: "",
      hidden: false,
      disabled: false,
      open: false,
      checked: false,
      dataset: {},
      attrs: {},
      children: [],
      handlers: {},
      style: { setProperty() {} },
      get options() { return el.children.filter(c => typeof c !== "string" && c.tagName === "OPTION"); },
      classList: {
        set: new Set(),
        add(c) { this.set.add(c); _className = [...this.set].join(" "); },
        remove(c) { this.set.delete(c); _className = [...this.set].join(" "); },
        toggle(c, force) {
          if (force === undefined) { if (this.set.has(c)) this.set.delete(c); else this.set.add(c); }
          else if (force) this.set.add(c);
          else this.set.delete(c);
          _className = [...this.set].join(" ");
        },
        contains(c) { return this.set.has(c); },
      },
      setAttribute(k, v) {
        const s = String(v);
        this.attrs[k] = s;
        if (k === "class") this.className = s;
        else if (k === "id") this.id = s;
        else if (k === "type") this.type = s;
        else if (k === "title") this.title = s;
        else if (k === "value") this.value = s;
        else if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = s;
      },
      removeAttribute(k) {
        delete this.attrs[k];
        if (k === "class") this.className = "";
        else if (k === "id") this.id = "";
        else if (k.startsWith("data-")) delete this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())];
      },
      getAttribute(k) { return this.attrs[k] ?? null; },
      appendChild(item) { this.append(item); return item; },
      append(...items) {
        for (const item of items) {
          if (item && typeof item === "object") item.parentNode = this;
          this.children.push(item);
        }
      },
      prepend(...items) {
        for (const item of items) if (item && typeof item === "object") item.parentNode = this;
        this.children.unshift(...items);
      },
      replaceChildren(...items) {
        _text = "";
        this.children = [];
        this.append(...items);
      },
      before(...items) {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx < 0) return;
        for (const item of items) if (item && typeof item === "object") item.parentNode = this.parentNode;
        this.parentNode.children.splice(idx, 0, ...items);
      },
      after(...items) {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx < 0) return;
        for (const item of items) if (item && typeof item === "object") item.parentNode = this.parentNode;
        this.parentNode.children.splice(idx + 1, 0, ...items);
      },
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
      replaceWith(next) {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx < 0) return;
        if (next && typeof next === "object") next.parentNode = this.parentNode;
        this.parentNode.children[idx] = next;
        this.parentNode = null;
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (matches(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      contains(node) {
        if (node === this) return true;
        return this.children.some(c => typeof c !== "string" && c.nodeType !== 3 && c.contains(node));
      },
      getClientRects() { return [{}]; },
      getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 44 }; },
      addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
      dispatchEvent(ev) {
        const path = [];
        for (let cur = this; cur; cur = cur.parentNode) path.push(cur);
        const base = { target: this, preventDefault() {}, composedPath: () => path, ...ev };
        for (const cur of path) {
          const event = { ...base, currentTarget: cur };
          for (const fn of cur.handlers?.[event.type] || []) fn(event);
        }
        return true;
      },
      click() { this.dispatchEvent({ type: "click" }); },
      focus() { document.activeElement = this; },
      scrollIntoView() {},
      querySelectorAll(sel) { return findAll(this, sel); },
      querySelector(sel) { return findAll(this, sel)[0] || null; },
    };
    return el;
  };

  function matches(el, sel) {
    if (!el || typeof el === "string" || el.nodeType === 3) return false;
    if (sel.startsWith("#")) return el.id === sel.slice(1);
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(sel);
    if (attrEq) return el.attrs[attrEq[1]] === attrEq[2];
    const attrOnly = /^\[([^\]]+)\]$/.exec(sel);
    if (attrOnly) return Object.hasOwn(el.attrs, attrOnly[1]);
    return el.tagName === sel.toUpperCase();
  }
  function findAll(root, sel, out = []) {
    for (const child of root.children || []) {
      if (typeof child === "string" || child.nodeType === 3) continue;
      if (matches(child, sel)) out.push(child);
      findAll(child, sel, out);
    }
    return out;
  }

  const head = makeNode("head");
  const body = makeNode("body");

  // Build minimal #view-study and #view-practice structures matching web/index.html
  const studyView = makeNode("section"); studyView.id = "view-study";
  const studyTerm = makeNode("select"); studyTerm.id = "study-term";
  const studyCourseLabel = makeNode("label");
  const studyCourse = makeNode("select"); studyCourse.id = "study-course";
  studyCourseLabel.append(studyCourse);
  const studyOpenHb = makeNode("button"); studyOpenHb.id = "study-open-handbook";
  const studyMapToggle = makeNode("button"); studyMapToggle.id = "study-map-toggle";
  const studyStatus = makeNode("p"); studyStatus.id = "study-status";
  const studyMap = makeNode("div"); studyMap.id = "study-map";
  const studyStage = makeNode("div"); studyStage.id = "study-stage";
  const studyRouteHeading = makeNode("h3"); studyRouteHeading.id = "study-route-heading";
  const studyStrip = makeNode("div"); studyStrip.id = "study-strip";
  const studyTopics = makeNode("ol"); studyTopics.id = "study-topics";
  const studyCounts = makeNode("p"); studyCounts.id = "study-counts";
  const studyRoot = makeNode("input"); studyRoot.id = "study-root";
  const studyRootSave = makeNode("button"); studyRootSave.id = "study-root-save";
  const learnMain = makeNode("div"); learnMain.id = "learn-main";
  const learnList = makeNode("div"); learnList.id = "learn-session-list";
  const learnNew = makeNode("button"); learnNew.id = "learn-new";
  const learnSearch = makeNode("input"); learnSearch.id = "learn-search";
  const learnSideClose = makeNode("button"); learnSideClose.id = "learn-side-close";
  const learnSideForm = makeNode("form"); learnSideForm.id = "learn-side-form";
  const learnSideInput = makeNode("textarea"); learnSideInput.id = "learn-side-input";
  const learnSelBar = makeNode("div"); learnSelBar.id = "learn-selbar";
  const learnSelAsk = makeNode("button"); learnSelAsk.id = "learn-sel-ask";
  const learnSelCite = makeNode("button"); learnSelCite.id = "learn-sel-cite";
  studyView.append(
    studyTerm, studyCourseLabel, studyOpenHb, studyMapToggle, studyStatus, studyMap,
    studyStage, studyRouteHeading, studyStrip, studyTopics, studyCounts, studyRoot, studyRootSave,
    learnMain, learnList, learnNew, learnSearch, learnSideClose, learnSideForm, learnSideInput,
    learnSelBar, learnSelAsk, learnSelCite,
  );

  const practiceView = makeNode("section"); practiceView.id = "view-practice";
  const practiceHeading = makeNode("h2"); practiceHeading.id = "practice-heading";
  const bankTab = makeNode("button"); bankTab.setAttribute("data-exam-tab", "bank");
  const bankPanel = makeNode("section"); bankPanel.setAttribute("data-exam-panel", "bank");
  const tfFact = makeNode("p"); tfFact.id = "tf-fact";
  const tfAllCourses = makeNode("button"); tfAllCourses.id = "tf-all-courses";
  const tfTerm = makeNode("select"); tfTerm.id = "tf-term";
  const tfCourses = makeNode("div"); tfCourses.id = "tf-courses";
  const tfCourse = makeNode("select"); tfCourse.id = "tf-course";
  const tfChapters = makeNode("div"); tfChapters.id = "tf-chapters";
  const tfChapter = makeNode("select"); tfChapter.id = "tf-chapter";
  const tfLesson = makeNode("select"); tfLesson.id = "tf-lesson";
  const tfYear = makeNode("select"); tfYear.id = "tf-year";
  const tfStatus = makeNode("p"); tfStatus.id = "tf-status";
  const tfMode = makeNode("div"); tfMode.id = "tf-mode";
  const tfPages = makeNode("div"); tfPages.id = "tf-pages";
  const tfPrevious = makeNode("button"); tfPrevious.id = "tf-previous";
  const tfPageLabel = makeNode("span"); tfPageLabel.id = "tf-page-label";
  const tfNext = makeNode("button"); tfNext.id = "tf-next";
  const tfQuestions = makeNode("ol"); tfQuestions.id = "tf-questions";
  bankPanel.append(
    tfFact, tfAllCourses, tfTerm, tfCourses, tfCourse, tfChapters, tfChapter, tfLesson, tfYear,
    tfStatus, tfMode, tfPages, tfPrevious, tfPageLabel, tfNext, tfQuestions,
  );
  practiceView.append(practiceHeading, bankTab, bankPanel);
  body.append(studyView, practiceView);

  const document = {
    head,
    body,
    readyState: "complete",
    activeElement: body,
    getElementById: id => byId.get(id) || (id === "tf-back-topic" ? null : stub()),
    createElement: makeNode,
    createElementNS: (_, tag) => makeNode(tag),
    createTextNode: text => {
      const node = {
        nodeType: 3, data: String(text), parentNode: null,
        replaceWith(next) {
          if (!this.parentNode) return;
          const idx = this.parentNode.children.indexOf(this);
          if (idx < 0) return;
          if (next && typeof next === "object") next.parentNode = this.parentNode;
          this.parentNode.children[idx] = next;
          this.parentNode = null;
        },
        remove() {
          if (!this.parentNode) return;
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
          this.parentNode = null;
        },
      };
      return node;
    },
    querySelector: sel => findAll(body, sel)[0] || null,
    querySelectorAll: sel => findAll(body, sel),
    addEventListener(type, fn) { (docEvents.get(type) || docEvents.set(type, []).get(type)).push(fn); },
    dispatchEvent(ev) { for (const fn of docEvents.get(ev.type) || []) fn(ev); return true; },
  };
  return { document, byId, head, body, bankTab };
}

function bootWithDom({ scripts, storage = {} }) {
  const dom = createDom();
  const localStorage = new MemoryStorage(storage);
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
  class Event { constructor(type) { this.type = type; } }
  function Option(text, value) {
    const o = dom.document.createElement("option");
    o.textContent = text;
    o.value = value === undefined ? text : value;
    return o;
  }
  const window = {
    localStorage,
    document: dom.document,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    requestAnimationFrame: () => 0,
    innerWidth: 1280,
    innerHeight: 800,
    getSelection: () => null,
  };
  const context = vm.createContext(Object.assign(window, {
    window, self: window, globalThis: window, console, structuredClone, atob, TextEncoder, TextDecoder,
    CustomEvent, Event, Option, navigator: { userAgent: "node" },
    location: { href: "file:///index.html", search: "" },
    alert() {}, confirm: () => true, prompt: () => null,
  }));
  for (const file of scripts) {
    vm.runInContext(readFileSync(join(ROOT, "scripts", file), "utf8"), context, { filename: file });
  }
  return { window, dom };
}

test("every topic in BUET_STUDY matches the bank count or falls back to all course questions", () => {
  const indexOnly = bootWithDom({
    scripts: [...BASE_SCRIPTS, "term-final-practice.js", "study.js"],
  }).window;

  const loaded = boot({
    scripts: [...BASE_SCRIPTS, ...ALL_TERM_BANKS, "term-final-practice.js", "study.js"],
  }).window;

  const fallbackExamples = new Set(["EEE 201/4.9", "EEE 207/1.1", "ME 267/4.2", "EEE 307/9.1"]);
  const seenFallbacks = new Set();
  let totalTopics = 0;

  for (const [sem, courses] of Object.entries(loaded.BUET_STUDY)) {
    for (const course of courses) {
      const courseBankCount = loaded.TermFinals.countFor(sem, course.code);
      assert.equal(indexOnly.TermFinals.countFor(sem, course.code), courseBankCount, sem + " " + course.code + " index vs bank");
      for (const topic of course.topics) {
        totalTopics++;
        const indexCount = indexOnly.TermFinals.countFor(sem, course.code, topic.section);
        const bankCount = loaded.TermFinals.questionsFor(sem, course.code, topic.section).length;
        assert.equal(indexCount, bankCount, sem + " " + course.code + " " + topic.section + " index vs bank");
        const key = course.code + "/" + topic.section;
        if (bankCount === 0) {
          assert.ok(courseBankCount > 0, key + " should have whole-course fallback questions");
          if (fallbackExamples.has(key)) seenFallbacks.add(key);
        }
      }
    }
  }

  assert.ok(totalTopics > 100, "checked all topics: " + totalTopics);
  assert.deepEqual([...seenFallbacks].sort(), [...fallbackExamples].sort());

  // Check UI fallback button label and opening whole course on EEE 201 4.9
  assert.ok(indexOnly.Study.openTopic("L2T1", "EEE 201", "4.9"));
  const buttons = indexOnly.document.getElementById("study-stage").querySelectorAll("button").slice(0, 4).map(b => b.textContent);
  assert.deepEqual(buttons, ["Read", "Teach me", "All EEE 201 questions", "Ask"]);
  indexOnly.document.getElementById("study-stage").querySelectorAll("button")[2].click();
  assert.equal(indexOnly.document.getElementById("tf-term").value, "L2T1");
  assert.equal(indexOnly.document.getElementById("tf-course").value, "EEE 201");
  assert.equal(indexOnly.document.getElementById("tf-chapter").value, "");
  assert.equal(indexOnly.document.getElementById("tf-lesson").value, "");
});

test("topicCard shows Read, Teach me, Past questions, Ask in order with hints, and Resume first when a lesson exists", () => {
  const { window: w } = bootWithDom({
    scripts: [...BASE_SCRIPTS, "learn-store.js", "learn.js", "term-final-practice.js", "study.js"],
    storage: { bsd_active_sem_v1: "L1T1" },
  });

  assert.ok(w.Study.openTopic("L1T1", "EEE 101", "1.1"));
  const stage = w.document.getElementById("study-stage");
  const actions = stage.querySelectorAll(".study-action");
  const labels = actions.map(a => a.querySelector("button").textContent);
  const hints = actions.map(a => a.querySelector(".study-action-hint").textContent);
  assert.deepEqual(labels, ["Read", "Teach me", "Past questions", "Ask"]);
  assert.equal(hints[0], "Handbook pages. No AI needed.");
  assert.equal(hints[1], "A lesson with the AI tutor.");
  assert.match(hints[2], /^41 real questions\. No AI needed\.$/);
  assert.equal(hints[3], "Ask anything about this topic.");
  assert.ok(actions[1].querySelector("button").classList.contains("page-main"), "Teach me is main when no lesson exists");
  assert.ok(!labels.includes("Practice"), "Practice is removed from topicCard");

  // Clicking Ask calls window.AssistantAsk({ about })
  let asked = null;
  w.AssistantAsk = payload => { asked = payload; };
  actions[3].querySelector("button").click();
  assert.deepEqual({ ...asked }, { about: "EEE 101 1.1 Basic concepts and DC circuit laws" });

  // When a saved lesson exists (including an old practice lesson), Resume stays first and main
  w.LearnStore.createSession({
    kind: "practice",
    title: "EEE 101 1.1 Basic concepts and DC circuit laws",
    goal: "Practice circuits",
    folder: "EEE 101",
    section: { course: "EEE 101", section: "1.1" },
  });
  w.Study.render();
  const withResume = stage.querySelectorAll(".study-action");
  assert.deepEqual(withResume.map(a => a.querySelector("button").textContent), ["Resume", "Read", "Teach me", "Past questions", "Ask"]);
  assert.ok(withResume[0].querySelector("button").classList.contains("page-main"), "Resume is main when a lesson exists");
  assert.ok(!withResume[2].querySelector("button").classList.contains("page-main"), "Teach me is secondary when Resume exists");
});

test("TermFinals.open works before the term's questions have loaded, and renders once loaded", () => {
  const { window: w, dom } = bootWithDom({
    scripts: [...BASE_SCRIPTS, "term-final-practice.js", "study.js"],
  });

  const navOpened = [];
  w.PlannerNav = { open: view => navOpened.push(view) };
  let bankTabClicked = false;
  dom.bankTab.addEventListener("click", () => { bankTabClicked = true; });

  assert.equal(w.TermFinals.missing(["L2T2"]).length, 1, "L2T2 is not loaded yet");
  const ok = w.TermFinals.open({ sem: "L2T2", course: "EEE 205", section: "2.2" });
  assert.equal(ok, true);
  assert.equal(bankTabClicked, true);
  assert.deepEqual(navOpened, ["practice"]);
  assert.equal(w.document.getElementById("tf-term").value, "L2T2");
  assert.equal(w.document.getElementById("tf-course").value, "EEE 205");
  assert.equal(w.document.getElementById("tf-chapter").value, "2");
  assert.equal(w.document.getElementById("tf-lesson").value, "2.2");
  assert.ok(dom.head.children.some(s => s.src === "scripts/term-finals-L2T2.js"), "triggers loading the term script");

  // Back link is visible immediately
  const backBtn = w.document.getElementById("tf-back-topic");
  assert.equal(backBtn.hidden, false);
  assert.equal(backBtn.textContent, "Back to 2.2 Synchronous motors");

  // Simulate term-finals-L2T2.js finishing download
  w.BUET_TERM_FINALS = {
    L2T2: {
      "EEE 205": {
        chapters: [
          { label: "Ch 1: Electromechanical Energy Conversion", lessons: [{ id: "1.1", title: "Windings", questions: [] }] },
          {
            label: "Ch 2: Synchronous Machines",
            lessons: [
              { id: "2.1", title: "Synchronous generators", questions: [] },
              {
                id: "2.2",
                title: "Synchronous motors",
                questions: [
                  { id: "q1", exam: "2023-24 Q1(a)", q: "First synchronous motor question.", a: "Answer 1" },
                  { id: "q2", exam: "2023-24 Q1(b)", q: "Second synchronous motor question.", a: "Answer 2" },
                ],
              },
            ],
          },
        ],
      },
    },
  };
  w.document.dispatchEvent(new w.CustomEvent("planner:term-finals", { detail: "L2T2" }));

  // Filters are preserved and question 1 is rendered
  assert.equal(w.document.getElementById("tf-lesson").value, "2.2");
  const items = w.document.getElementById("tf-questions").querySelectorAll(".tf-item");
  assert.equal(items.length, 1);
  assert.match(items[0].textContent, /First synchronous motor question\./);
});

test("TermFinals.open resets to question 1 after the term is loaded, and the back link returns and clears properly", () => {
  const { window: w } = bootWithDom({
    scripts: [...BASE_SCRIPTS, "term-finals-L2T2.js", "term-final-practice.js", "study.js"],
  });

  const navOpened = [];
  w.PlannerNav = { open: view => navOpened.push(view) };

  // Open topic and advance to page 2
  assert.equal(w.TermFinals.open({ sem: "L2T2", course: "EEE 205", section: "2.1" }), true);
  w.document.getElementById("tf-next").click();
  assert.match(w.document.getElementById("tf-page-label").textContent, /^2 of /);

  // Opening again resets to question 1
  assert.equal(w.TermFinals.open({ sem: "L2T2", course: "EEE 205", section: "2.1" }), true);
  assert.match(w.document.getElementById("tf-page-label").textContent, /^1 of /);

  // Clicking back link returns to that topic in Study
  const backBtn = w.document.getElementById("tf-back-topic");
  assert.equal(backBtn.hidden, false);
  assert.match(backBtn.textContent, /^Back to 2\.1 /);
  backBtn.click();
  assert.equal(navOpened.at(-1), "study");
  assert.equal(w.Study.term(), "L2T2");
  assert.equal(w.document.getElementById("study-course").value, "EEE 205");
  assert.match(w.document.getElementById("study-stage").querySelector(".study-goal").textContent, /^2\.1\./);

  // Choosing another course removes the back link
  assert.equal(w.TermFinals.open({ sem: "L2T2", course: "EEE 205", section: "2.1" }), true);
  assert.equal(backBtn.hidden, false);
  w.document.getElementById("tf-course").value = "EEE 207";
  w.document.getElementById("tf-course").dispatchEvent(new w.Event("change"));
  assert.equal(backBtn.hidden, true);

  // Choosing another term removes the back link
  assert.equal(w.TermFinals.open({ sem: "L2T2", course: "EEE 205", section: "2.1" }), true);
  assert.equal(backBtn.hidden, false);
  w.document.getElementById("tf-term").value = "L1T1";
  w.document.getElementById("tf-term").dispatchEvent(new w.Event("change"));
  assert.equal(backBtn.hidden, true);
});

test("Teach lesson for a topic shows Give me problems and starts practice; old practice lessons still open", () => {
  const { window: w } = bootWithDom({
    scripts: [...BASE_SCRIPTS, "learn-store.js", "learn.js", "study.js"],
  });

  // Old practice lesson still opens cleanly
  const oldPractice = w.LearnStore.createSession({
    kind: "practice",
    title: "EEE 101 1.1 Old practice",
    goal: "Old practice goal",
    folder: "EEE 101",
    section: { course: "EEE 101", section: "1.1" },
  });
  w.Learn.open(oldPractice.id);
  const learnMain = w.document.getElementById("learn-main");
  assert.ok(learnMain.querySelector(".learn-practice-bar"), "old practice session renders practice bar");
  const practiceBtns = learnMain.querySelector(".learn-tools").querySelectorAll("button").map(b => b.textContent);
  assert.ok(!practiceBtns.includes("Give me problems"));

  // Freeform teach lesson has no Give me problems button
  const freeTeach = w.LearnStore.createSession({
    kind: "teach",
    title: "Freeform topic",
    goal: "Learn something general",
  });
  w.Learn.open(freeTeach.id);
  assert.ok(!learnMain.querySelector(".learn-tools").querySelectorAll("button").some(b => b.textContent === "Give me problems"));

  // Topic teach lesson shows Give me problems and starts a practice session for the same topic
  const topicTeach = w.LearnStore.createSession({
    kind: "teach",
    title: "EEE 101 1.1 Basic concepts and DC circuit laws",
    goal: "Understand KCL and KVL",
    folder: "EEE 101",
    section: { course: "EEE 101", section: "1.1" },
  });
  w.Learn.open(topicTeach.id);
  const giveBtn = learnMain.querySelector(".learn-tools").querySelectorAll("button").find(b => b.textContent === "Give me problems");
  assert.ok(giveBtn, "Teach lesson for a topic shows Give me problems");
  const beforeCount = w.LearnStore.listSessions().filter(s => s.kind === "practice").length;
  giveBtn.click();

  const practices = w.LearnStore.listSessions().filter(s => s.kind === "practice");
  assert.equal(practices.length, beforeCount + 1);
  assert.ok(learnMain.querySelector(".learn-practice-bar"), "clicking Give me problems opens the new practice session");
  const created = practices.find(s => s.id !== oldPractice.id);
  assert.deepEqual({ ...created.section }, { course: "EEE 101", section: "1.1" });
});

test("Academics sub-menu button is renamed to Study without changing its data-academics-link", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.match(html, /<button[^>]*data-academics-link="study"[^>]*>Study<\/button>/);
  assert.doesNotMatch(html, /data-academics-link="study"[^>]*>Course materials</);
});
