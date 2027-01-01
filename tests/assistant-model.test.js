"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { ROOT, boot } = require("./harness");

const script = name => readFileSync(join(ROOT, "scripts", name + ".js"), "utf8");
const source = script("assistant-model");
const bytes = readFileSync(join(ROOT, "assets/assistant-model.bin"));
const first = "robibar prothom class nai";
const sunday = "2026-12-27";
const tick = () => new Promise(resolve => setImmediate(resolve));

function assistant() {
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-12-24T12:00"])); }
  }
  const h = boot({storage: {bsd_active_sem_v1: "L2T2"}, globals: {Date: Clock}});
  h.apply("L2T2", ["EEE 205", "EEE 207"].map((course, i) => ({
    type: "add_class", course, date: sunday, start: i ? "11:00" : "10:00", end: i ? "11:50" : "10:50",
  })));
  const node = (tag = "div") => {
    let _text = "";
    const el = {
      tagName: tag.toUpperCase(),
      localName: tag.toLowerCase(),
      parentNode: null,
      children: [], classList: {toggle() {}}, value: "", className: "",
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
      get textContent() {
        if (!this.children.length) return _text;
        return (_text ? [_text] : []).concat(this.children.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent)).join("");
      },
      set textContent(val) { _text = String(val ?? ""); this.children = []; },
      addEventListener(type, fn) { this[type] = fn; (this._listeners ||= {})[type] ||= []; this._listeners[type].push(fn); },
      emit(type, ev = {}) {
        const path = [];
        for (let cur = this; cur; cur = cur.parentNode) path.push(cur);
        const base = { type, target: this, preventDefault() {}, composedPath: () => path, ...ev };
        for (const cur of path) {
          const event = { ...base, currentTarget: cur };
          for (const fn of cur._listeners?.[event.type] || []) fn(event);
        }
      },
      setAttribute(k, v) {
        const s = String(v);
        if (k === "class") this.className = s;
        else if (k === "disabled") this.disabled = true;
        else if (k === "hidden") this.hidden = true;
        else this[k] = s;
      },
      removeAttribute(k) {
        if (k === "class") this.className = "";
        else if (k === "disabled") this.disabled = false;
        else if (k === "hidden") this.hidden = false;
        else delete this[k];
      },
      append(...items) {
        for (const item of items) if (item && typeof item === "object") item.parentNode = this;
        this.children.push(...items);
      },
      prepend(...items) {
        for (const item of items) if (item && typeof item === "object") item.parentNode = this;
        this.children.unshift(...items);
      },
      replaceChildren(...items) { _text = ""; this.children = []; this.append(...items); },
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
      click() { this.emit("click", { preventDefault() {} }); },
    };
    return el;
  };
  const makeText = text => ({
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
  });
  const elements = {};
  const document = {...node("document"), createElement: node, createTextNode: makeText, getElementById: id => elements[id] ||= node()};
  const get = id => document.getElementById("assistant-" + id);
  const calls = [], loads = [];
  const window = {PlannerTools: h.window.PlannerTools, AssistantNLU: h.window.AssistantNLU, PlannerBlood: h.window.PlannerBlood,
    LearnUI: {tutor: async () => ({id: "local", name: "Tutor"}), md: node,
      async chat({messages}) { calls.push(messages); return "Study answer"; }}};
  const context = {window, document, Date: Clock, ArrayBuffer, TextDecoder, TextEncoder, setTimeout, clearTimeout,
    fetch: async path => { loads.push(path); return {ok: true, arrayBuffer: () => bytes}; }};
  vm.runInNewContext(script("planner-view"), context);
  vm.runInNewContext(source, context);
  vm.runInNewContext(script("assistant"), context);
  const refresh = (sem = "L2T2") => document["planner:assistant-data"]({detail: {
    snapshot: () => ({...h.snapshot(), sem}), apply: h.apply,
  }});
  refresh();
  const view = detail => document["planner:view"]({detail});
  const last = () => get("transcript").children.at(-1);
  const options = () => last().children.find(c => c.className === "assistant-options")?.children || [];
  const ask = text => { get("prompt").value = text; get("form").submit({preventDefault() {}}); };
  return { ...h, window, context, loads, calls, refresh, view, last, options, get, ask,
    open: async () => { view("assistant"); await tick(); },
    changes: () => window.PlannerTools.getBackup().changes,
  };
}

test("only opening Assistant loads the model, once, with rules available throughout", async () => {
  const h = assistant();
  h.view("dashboard");
  assert.deepEqual(h.loads, []);
  h.view("assistant");
  assert.equal(h.window.AssistantModel.command(first), null);
  h.ask("record 14/20 for EEE 205 CT 1");
  assert.equal(h.snapshot().marks[0].earned, 14);
  await h.open();
  await h.open();
  assert.deepEqual(h.loads, ["assets/assistant-model.bin"]);
  assert.equal(h.window.AssistantModel.command(first), "cancel the first class on sunday");
  assert.equal(h.window.AssistantModel.command("hello"), null); // intent
  assert.equal(h.window.AssistantModel.command("robibar prothom class bondho 7 bar"), null); // a number it cannot place
  assert.equal(h.window.AssistantModel.command("registration er shesh date kobe"), null); // not about classes
});

test("missing, invalid and failing models leave the rules available and loading can retry", async () => {
  const h = assistant();
  const fetch = h.context.fetch;
  for (const response of [{ok: false}, {ok: true, arrayBuffer: () => new ArrayBuffer(2)}]) {
    h.context.fetch = async () => response;
    await h.open();
    assert.equal(h.window.AssistantModel.command(first), null);
    h.ask("when is my next class?");
    assert.match(h.last().children[0].textContent, /EEE 205/);
    assert.equal(h.get("feedback").textContent, "");
  }
  h.context.fetch = fetch;
  await h.open();
  assert.ok(h.window.AssistantModel.command(first));
  h.context.TextEncoder = class { constructor() { throw Error(); } };
  assert.equal(h.window.AssistantModel.command(first), null);
});

test("all Sunday classes are named before a single tap, with Undo", async () => {
  const h = assistant();
  await h.open();
  h.ask("robibar shob class nai");
  assert.equal(h.last().children[0].textContent, "Did you mean this? Nothing has been changed yet.");
  assert.equal(h.last().children.at(-1).children[0].data, "Nothing was sent anywhere.");
  assert.equal(h.options().length, 1);
  const [button] = h.options();
  assert.match(button.textContent, /Cancel EEE 205 Sun, 27 Dec 10:00.*Cancel EEE 207 Sun, 27 Dec 11:00/);
  assert.equal(h.changes().length, 0);
  button.click();
  button.click();
  assert.equal(h.changes().length, 2);
  h.last().children.at(-1).children.at(-1).click();
  assert.equal(h.changes().length, 0);
});

test("short replies confirm or dismiss the current proposal only", async () => {
  const h = assistant();
  await h.open();
  for (const answer of ["no", "na", "never mind", "when is my next class?"]) {
    h.ask(first);
    const [button] = h.options();
    h.ask(answer);
    button.click();
    assert.equal(h.changes().length, 0);
    assert.equal(h.options().length, 0);
  }
  for (const answer of ["yes", "OK.", "haan", "ha"]) {
    h.ask(first);
    h.ask(answer);
    assert.equal(h.changes().length, 1);
    h.last().children.at(-1).children.at(-1).click();
  }
});

test("New chat, switching terms and routine edits invalidate old choices", async () => {
  const h = assistant();
  await h.open();
  h.ask(first);
  const [old] = h.options();
  h.get("clear").click();
  old.click();
  h.ask(first);
  const [term] = h.options();
  h.refresh("L1T1");
  h.refresh();
  term.click();
  assert.equal(h.changes().length, 0);
  h.ask(first);
  const [stale] = h.options();
  h.apply("L2T2", [{type: "move_class", course: "EEE 205", originalDate: sunday,
    originalStart: "10:00", date: sunday, start: "13:00", end: "13:50"}]);
  stale.click();
  assert.match(h.get("feedback").textContent, /matching EEE 205/);
  assert.equal(h.changes().length, 1);
  assert.equal(h.changes()[0].start, "13:00");
});

test("typed class and day choices require confirmation, tapping a named class confirms it", async () => {
  const h = assistant();
  await h.open();
  h.ask("prothom class nai");
  assert.match(h.last().children[0].textContent, /Which day/);
  h.ask("Sunday");
  assert.match(h.options()[0].textContent, /Cancel EEE 205/);
  h.ask("no");
  h.ask("robibar class nai");
  assert.equal(h.options().length, 2);
  h.ask("second");
  assert.equal(h.options().length, 1);
  assert.match(h.options()[0].textContent, /Cancel EEE 207/);
  assert.equal(h.changes().length, 0);
  h.ask("no");
  h.ask("robibar class nai");
  h.options()[1].click();
  assert.equal(h.changes().length, 1);
});

test("moves and marks show the destination or test and score", async () => {
  const h = assistant();
  await h.open();
  h.ask("robibar prothom class bikel 3 tay shift koro");
  assert.match(h.options()[0].textContent, /EEE 205 Sun, 27 Dec 10:00 to Sun, 27 Dec 15:00 to 15:50/);
  h.ask("205 ct 1 e 20 er moddhe 17 paisi");
  assert.match(h.options()[0].textContent, /17\/20 for EEE 205 CT 1/);
  assert.equal(h.snapshot().marks.length, 0);
  h.ask("yes");
  assert.equal(h.snapshot().marks[0].earned, 17);
  assert.equal(h.changes().length, 0);
});

test("dated changes show the details before saving and a fresh rule request replaces them", () => {
  const h = assistant();
  for (const [command, label] of [
    ["schedule EEE 205 CT 2 on Sunday at 2 pm", /EEE 205 CT 2 Sun, 27 Dec 14:00/],
    ['add assignment "Report" for EEE 205 due Monday', /EEE 205 assignment Report due Mon, 28 Dec/],
    ["remind me to buy solder tomorrow at 5pm", /buy solder Fri, 25 Dec 17:00/],
    ["classes start on 2 January 2027 and end on 30 April 2027", /Sat, 2 Jan 2027.*Fri, 30 Apr 2027/],
    ["add extra class for EEE 207 on Sunday at 3 pm", /EEE 207 Sun, 27 Dec 15:00 to 15:50/],
  ]) {
    h.window.AssistantModel.command = () => command;
    h.ask("unfamiliar wording");
    assert.match(h.options()[0]?.textContent || "", label, command);
  }
  const [old] = h.options();
  h.ask("record 15/20 for EEE 205 CT 1");
  old.click();
  assert.equal(h.snapshot().marks[0].earned, 15);
  assert.equal(h.snapshot().routine.length, 2);
});

test("rules, unsafe requests and study questions bypass inference, local turns stay local", async () => {
  const h = assistant();
  await h.open();
  h.ask("robibar ki ki class ache");
  assert.match(h.last().children[0].textContent, /EEE 205/);
  const seen = [];
  h.window.AssistantModel.command = text => { seen.push(text); return "unreadable"; };
  h.ask("cancel the first class on Sunday");
  assert.equal(h.changes().length, 1);
  h.ask("maybe cancel my next class");
  h.ask("Explain a class B amplifier");
  await tick();
  assert.deepEqual(seen, []);
  assert.equal(h.calls[0].length, 1);
  assert.equal(h.calls[0][0].content, "Explain a class B amplifier");
  h.ask("unfamiliar wording");
  await tick();
  assert.deepEqual(seen, ["unfamiliar wording"]);
  assert.equal(h.calls.length, 2);
});

test("term questions stay local with the shipped model and study questions reach the tutor", async () => {
  const h = assistant();
  h.window.TermCalendar = {classDates: () => ({start: sunday, end: "2026-12-31", breakStart: "2026-12-28", breakEnd: "2026-12-29"})};
  await h.open();
  const bug = "when is my first period of the term";
  assert.equal(h.window.AssistantModel.command(bug), "what is my first class of the term");
  for (const [text, expected] of [[bug, /Sun, 27 Dec.*EEE 205/], ["what is the last lecture this semester", /EEE 207/],
    ["how long is the vacation", /2 days/], ["when do classes resume", /30 Dec/]]) {
    h.ask(text);
    assert.match(h.last().children[0].textContent, expected, text);
  }
  assert.equal(h.calls.length, 0);
  for (const text of ["what is the period of a sine wave", "first term of the fourier series", "breakdown voltage"]) {
    h.ask(text);
    await tick();
    assert.equal(h.calls.at(-1)?.at(-1).content, text);
  }
});

test("an expanded intent layer keeps the old indices and appends the four term questions", () => {
  const h = assistant();
  vm.runInNewContext(source.replace("window.AssistantModel = {", "window.AssistantModel = {loadWeights: load, read,"), h.context);
  const {loadWeights, read} = h.window.AssistantModel;
  const labels = ["other", "ask_term_first", "ask_term_last", "ask_break", "ask_after_break"];
  // The model ends with the intent table, its 19 biases, the tag table (25 by 512) and its 25 biases.
  const model = loadWeights(bytes);
  const bias = model.length - 4 * 25 - 25 * 512 - 4 * 19;
  model.fill(0, bias - 19 * 1024, bias);
  for (const [i, label] of labels.entries()) {
    model.fill(0, bias, bias + 4 * 19);
    new DataView(model.buffer).setFloat32(bias + 4 * (14 + i), 100, true);
    assert.equal(read(model, "class").intent, label);
  }
});

test("the shipped model recovers a missed weekday in a cancellation", async () => {
  const h = assistant();
  await h.open();
  assert.equal(h.window.AssistantModel.command("sir won't be able to take monday's math"), "cancel the math class on monday");
});

test("canonical commands and weekday spellings", () => {
  const {window} = boot({scripts: ["assistant-nlu.js"]});
  const toCommand = labels => window.PlannerBlood.records(window.PlannerBlood.request_tool, {op: "command", labels});
  const due = text => toCommand({intent: "ask_due", words: text.split(" "), slots: {}});
  assert.equal(due("when is my first period of the term"), null);
  for (const cue of ["due", "deadlines", "joma", "assignmnt", "quiz", "porikkha", "reminder"]) {
    assert.equal(due("any " + cue), "what is due this week");
  }
  for (const [intent, slots, want] of [
    ["ask_term_first", {ORD: "last", COURSE: "205"}, "what is my first 205 class of the term"],
    ["ask_term_last", {KIND: "theory"}, "what is my last theory of the term"],
    ["ask_after_break", {COURSE: "206", KIND: "lab"}, "what is my first 206 lab after the break"],
    ["ask_break", {}, "when is the break"], ["ask_break", {DATE: "today"}, null],
    ["cancel_class", {ORD: "prothom", DATE: "shonibar er"}, "cancel the first class on saturday"],
    ["cancel_class", {TIME: "sokal 9 tar", DATE: "kalke"}, "cancel the class at 9 am tomorrow"],
    ["cancel_class", {KIND: "sessional", DATE: "shombar"}, "cancel the lab on monday"],
    ["cancel_class", {DATE: "mondays"}, "cancel the class on monday"],
    ["move_class", {COURSE: "209", DATE: "kalker", TOTIME: "bikel 3 tay"}, "move the 209 class tomorrow to 3 pm"],
    ["cancel_class", {SCORE: "3"}, null], ["other", {}, null], ["cancel_class", {}, null],
    ["record_mark", {SCORE: "20 er moddhe 17", COURSE: "205", TEST: "ct 1"}, "record 17/20 for 205 ct 1"],
    ["record_mark", {SCORE: "11 20 er moddhe", COURSE: "205", TEST: "ct 2"}, "record 11/20 for 205 ct 2"],
    ["move_class", {COURSE: "math", DATE: "saturday's", TODATE: "sunday at", TOTIME: "1 pm"}, "move the math class on saturday to sunday at 1 pm"],
  ]) assert.equal(toCommand({intent, slots}), want);
  const missed = (intent, text, slots) => toCommand({intent, words: text.split(" "), tags: text.split(" ").map(() => "O"), slots});
  for (const day of ["monday's", "mondays", "monday", "shombarer"]) {
    assert.equal(missed("cancel_class", day, {COURSE: "math"}), "cancel the math class on monday", day);
  }
  for (const text of ["sir may cancel tomorrow's class", "hoyto kalker class hobe na", "they might drop it tomorrow"]) assert.equal(missed("cancel_class", text, {}), null, text);
  assert.equal(missed("cancel_all", "cancel everything tomorrow in may", {}), "cancel all classes tomorrow");
  assert.equal(missed("cancel_all", "kalker", {}), "cancel all classes tomorrow");
  assert.equal(missed("schedule_test", "next monday", {TEST: "quiz"}), "schedule quiz on next monday");
  assert.equal(missed("cancel_all", "this monday", {}), "cancel all classes on this monday");
  assert.equal(missed("cancel_all", "day after tomorrow", {}), "cancel all classes day after tomorrow");
  assert.equal(missed("move_class", "tomorrow's", {TODATE: "friday"}), "move the class tomorrow to friday");
  assert.equal(missed("move_class", "to friday", {DATE: "tomorrow"}), "move the class tomorrow to friday");
  for (const suffix of ["e", "te"]) assert.equal(missed("move_class", "shombar " + suffix, {DATE: "today"}), "move the class today to monday");
  assert.equal(missed("move_class", "monday to friday", {}), null);
  assert.equal(missed("cancel_class", "monday", {DATE: "today"}), null);
  assert.equal(missed("cancel_class", "friday is not cancelled", {COURSE: "math"}), null);
  assert.equal(missed("move_class", "to friday", {TODATE: "today"}), null);
  assert.equal(missed("ask_break", "today", {}), null);
  assert.equal(toCommand({intent: "cancel_class", words: ["205"], slots: {COURSE: "205"}}), "cancel the 205 class");
  assert.equal(toCommand({intent: "ask_due", words: "anything to hand in this week".split(" "), slots: {}}), "what is due this week");
  const days = {saturday: "shonibar shanibar sonibar shonibare", sunday: "robibar rabibar robibarer",
    monday: "shombar sombar shomber", tuesday: "mongolbar", wednesday: "budhbar budhobar",
    thursday: "brihospotibar brihoshpotibar brihaspatibar bishudbar", friday: "shukrobar shukrabar sukrobar"};
  for (const [day, names] of Object.entries(days)) {
    for (const DATE of names.split(" ")) assert.equal(toCommand({intent: "cancel_all", slots: {DATE}}), "cancel all classes on " + day);
  }
});

test("a less certain change is offered, a less certain answer is not, and class talk never goes to study", async () => {
  const h = assistant();
  await h.open();
  assert.equal(h.window.AssistantModel.command("budhbar er shesh class hobe na"), "cancel the last class on wednesday");
  assert.equal(h.window.AssistantModel.command("robibar 205 class"), null);
  h.ask("205 class robibar na");
  assert.equal(h.options().length, 1);
  assert.equal(h.changes().length, 0);
  assert.equal(h.window.AssistantModel.command("hello"), null);
  h.ask("robibar class niye ektu jhamela");
  await tick();
  assert.equal(h.calls.length, 0);
  assert.equal(h.changes().length, 0);
});
