"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { ROOT, boot } = require("./harness");

const { PlannerBlood } = boot({ scripts: ["planner-blood.js"] }).window;

function assistant(options = {}) {
  const elements = new Map();
  const state = { calls: [], submitted: 0 };
  const node = (tag = "div") => {
    const el = {
      tagName: tag.toUpperCase(),
      localName: tag.toLowerCase(),
      parentNode: null,
      value: "", textContent: "", handlers: {}, children: [], classList: { toggle() {} },
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
      addEventListener(type, fn) {
        this.handlers[type] = fn;
        (this._listeners ||= {})[type] ||= [];
        this._listeners[type].push(fn);
      },
      emit(type, ev = {}) {
        const path = [];
        for (let cur = this; cur; cur = cur.parentNode) path.push(cur);
        const base = { type, target: this, preventDefault() {}, composedPath: () => path, ...ev };
        for (const cur of path) {
          const event = { ...base, currentTarget: cur };
          for (const fn of cur._listeners?.[event.type] || []) fn(event);
        }
      },
      setAttribute(name, value) { this[name] = value; },
      removeAttribute(name) { delete this[name]; if (name === "disabled") this.disabled = false; if (name === "hidden") this.hidden = false; },
      append(...items) {
        for (const item of items) if (item && typeof item === "object") item.parentNode = this;
        this.children.push(...items);
      },
      replaceChildren(...items) { this.children = []; this.append(...items); },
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
      focus() { state.focus = this; },
      requestSubmit() { state.submitted++; this.handlers.submit({ preventDefault() {} }); },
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
  const document = {
    ...node("document"), createElement: node, createTextNode: makeText,
    getElementById(id) { if (!elements.has(id)) elements.set(id, node()); return elements.get(id); },
  };
  const get = id => document.getElementById("assistant-" + id);
  class Recognition {
    start() { state.speech = this; if (options.throws) throw new Error(); }
    result(...parts) { this.onresult({ results: parts.map(transcript => [{ transcript }]) }); }
    stop() { this.stopped = true; this.onend(); }
    abort() { this.aborted = true; this.onend(); }
  }
  const window = {
    PlannerBlood,
    PLANNER_WEB: !options.desktop,
    navigator: { userAgent: options.ua || "Chrome/120", brave: options.brave },
    __TAURI__: { core: { async invoke(command) {
      state.calls.push([command, state.focus]);
      if (options.reject) throw options.reject;
    } } },
    PlannerTools: { dateString: () => "2026-12-24", assistantContext: () => ({ today: "2026-12-24", classes: [], deadlines: [] }) },
  };
  if (!options.unsupported) window[options.prefixed ? "webkitSpeechRecognition" : "SpeechRecognition"] = Recognition;
  const context = vm.createContext({ window, document, atob, TextEncoder, TextDecoder, WebAssembly, setTimeout, clearTimeout });
  for (const file of ["planner-blood.js", "planner-view.js", "dictation.js", "assistant-nlu.js", "assistant.js"]) {
    vm.runInContext(readFileSync(join(ROOT, "scripts", file), "utf8"), context);
  }
  const semester = sem => document.handlers["planner:assistant-data"]({ detail: { snapshot: () => ({ sem, courses: [] }) } });
  semester("L2T2");
  return { state, get, document, semester, api: window.Dictation, mic: get("mic"), input: get("prompt"), click: get("mic").handlers.click };
}

const browserNote = "Your browser's maker may process your voice online. Check the words before you press Ask.";
for (const [name, options, mode, note] of [
  ["Windows app", { desktop: true, ua: "Windows Edg/120" }, "windows", "Opens Windows voice typing. Microsoft may process your voice online. Check the words before you press Ask."],
  ["Chrome", {}, "browser", browserNote],
  ["Safari", { ua: "Safari/605", prefixed: true }, "browser", browserNote],
  ["Brave", { brave: {} }, "", ""],
  ["Edge on Windows", { ua: "Windows Edg/120" }, "", "To speak instead of typing, click the box and press Windows key + H. Microsoft may process your voice online."],
  ["Edge on Android", { ua: "EdgA/120" }, "", ""],
  ["Edge on iOS", { ua: "EdgiOS/120" }, "", ""],
  ["no speech", { unsupported: true }, "", ""],
]) {
  test(name + " mode and disclosure", () => {
    const { api, get, mic } = assistant(options);
    assert.equal(api.mode, mode);
    assert.equal(api.note, note);
    assert.equal(mic.hidden, !mode);
    assert.equal(get("mic-note").hidden, !note);
    assert.equal(get("mic-note").textContent, note);
  });
}

test("interim words replace one another, Stop keeps them and nothing is sent", () => {
  const { input, click, mic, get, state } = assistant();
  input.value = "Explain   ";
  click();
  const speech = state.speech;
  assert.deepEqual([speech.continuous, speech.interimResults, speech.lang], [true, true, "en-US"]);
  assert.equal(mic["aria-pressed"], "true");
  assert.equal(get("mic-label").textContent, "Stop");
  assert.equal(get("feedback").textContent, "Listening...");
  speech.result("this");
  speech.result("  how   a ", " transformer works ");
  click();
  assert.ok(speech.stopped);
  assert.equal(input.value, "Explain how a transformer works");
  assert.equal(state.submitted, 0);
  assert.equal(get("transcript").children.length, 0);
  assert.equal(mic["aria-pressed"], "false");
  assert.equal(get("mic-label").textContent, "Speak");
  assert.equal(get("feedback").textContent, "");
  click();
  state.speech.result("x".repeat(2000));
  assert.equal(input.value.length, 1800);
});

for (const [name, interrupt] of [
  ["Ask", h => h.get("form").requestSubmit()],
  ["typing", h => { h.input.value = "edited"; h.input.handlers.input(); }],
  ["New chat", h => h.get("clear").handlers.click()],
  ["example", h => h.get("examples").children[1].emit("click")],
  ["leaving", h => h.document.handlers["planner:view"]({ detail: "overview" })],
  ["semester change", h => h.semester("L3T1")],
]) {
  test(name + " aborts and ignores late results", () => {
    const h = assistant();
    h.click();
    const speech = h.state.speech;
    speech.result("When is my next class?");
    interrupt(h);
    assert.ok(speech.aborted);
    assert.equal(h.mic["aria-pressed"], "false");
    const value = h.input.value;
    if (name === "typing") assert.equal(value, "edited");
    if (name === "Ask") assert.equal(value, "");
    speech.result("late");
    assert.equal(h.input.value, value);
  });
}

test("abort suppresses every callback, even from the recognizer itself", () => {
  const { api, state } = assistant();
  api.start({ onText: assert.fail, onEnd: assert.fail, onError: assert.fail }).abort();
  state.speech.result("late");
  state.speech.onerror({ error: "network" });
  state.speech.onend();
});

test("unavailable speech hides both controls for the visit", () => {
  const { click, state, mic, get, semester } = assistant();
  click();
  state.speech.onerror({ error: "network" });
  state.speech.onend();
  assert.match(get("feedback").textContent, /Speech does not work/);
  semester("L3T1");
  assert.ok(mic.hidden && get("mic-note").hidden);
});

test("permission advice survives the end of recognition", () => {
  const { click, state, mic, get } = assistant();
  click();
  state.speech.onerror({ error: "not-allowed" });
  state.speech.onend();
  assert.equal(get("feedback").textContent, "Allow the microphone for this site in your browser, then try again.");
  assert.equal(mic.hidden, false);
});

test("a thrown start reports the error and ends exactly once", () => {
  const { api, state } = assistant({ throws: true });
  const events = [];
  api.start({ onError: message => events.push(message), onEnd: () => events.push("end") });
  state.speech.onend();
  assert.deepEqual(events, ["Dictation stopped. Try again.", "end"]);
});

test("Windows focuses the box before invoking and shows a rejected command", async () => {
  const { input, click, state, mic, get } = assistant({ desktop: true, reject: "Click the main window and try again." });
  click();
  assert.deepEqual(state.calls, [["start_voice_typing", input]]);
  assert.notEqual(mic["aria-pressed"], "true");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(get("feedback").textContent, "Click the main window and try again.");
});

test("Android listens for one phrase at a time", () => {
  const { click, state } = assistant({ ua: "Linux; Android 16 Chrome/150" });
  click();
  assert.equal(state.speech.continuous, false);
});
