"use strict";
// Tests for the unified Connect AI dialog, lesson handoff without duplicate messages,
// own-AI-app links/commands, and window.AssistantAsk({ about, question }).
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { ROOT, MemoryStorage, boot } = require("./harness");

const { PlannerBlood } = boot({ scripts: ["planner-blood.js"] }).window;

function createFakeDom() {
  const byId = new Map();
  const docEvents = new Map();
  const makeNode = (tag = "div") => {
    let _id = "";
    let _text = "";
    const el = {
      tagName: tag.toUpperCase(),
      localName: tag.toLowerCase(),
      parentNode: null,
      get id() { return _id; },
      set id(val) { _id = val; if (val) byId.set(val, el); },
      get textContent() {
        if (!el.children.length) return _text;
        return (_text ? [_text] : []).concat(el.children.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent)).join("");
      },
      set textContent(val) { _text = String(val ?? ""); el.children = []; },
      className: "", value: "", href: "", target: "", rel: "",
      type: "", name: "", htmlFor: "", hidden: false, disabled: false, open: false, checked: false,
      dataset: {}, attrs: {}, children: [], handlers: {}, style: {},
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
      classList: {
        set: new Set(),
        toggle(c, force) { if (force === undefined) { if (this.set.has(c)) this.set.delete(c); else this.set.add(c); } else if (force) this.set.add(c); else this.set.delete(c); },
        contains(c) { return this.set.has(c); },
      },
      setAttribute(k, v) {
        const s = String(v);
        this.attrs[k] = s;
        if (k === "id") this.id = s;
        else if (k === "class") this.className = s;
        else if (k === "href") this.href = s;
        else if (k === "target") this.target = s;
        else if (k === "rel") this.rel = s;
        else if (k === "type") this.type = s;
        else if (k === "name") this.name = s;
        else if (k === "for") this.htmlFor = s;
        else if (k === "disabled") this.disabled = true;
        else if (k === "hidden") this.hidden = true;
        else if (k === "required") this.required = true;
      },
      removeAttribute(k) {
        delete this.attrs[k];
        if (k === "id") this.id = "";
        else if (k === "class") this.className = "";
        else if (k === "disabled") this.disabled = false;
        else if (k === "hidden") this.hidden = false;
        else if (k === "required") this.required = false;
      },
      getAttribute(k) { return this.attrs[k] ?? null; },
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
      addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
      emit(type, ev = {}) {
        const path = [];
        for (let cur = this; cur; cur = cur.parentNode) path.push(cur);
        const base = { type, target: this, preventDefault() {}, composedPath: () => path, ...ev };
        for (const cur of path) {
          const event = { ...base, currentTarget: cur };
          for (const fn of cur.handlers?.[event.type] || []) fn(event);
        }
      },
      showModal() { this.open = true; },
      close() { if (!this.open) return; this.open = false; this.emit("close"); },
      focus() { document.activeElement = this; this.focused = (this.focused || 0) + 1; },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
      click() { this.emit("click", { preventDefault() {} }); },
      requestSubmit() { this.emit("submit", { preventDefault() {} }); },
      querySelectorAll(sel) { return findAll(this, sel); },
      querySelector(sel) { return findAll(this, sel)[0] || null; },
      scrollIntoView() {},
    };
    return el;
  };
  function matches(el, sel) {
    if (!el || typeof el === "string" || el.nodeType === 3) return false;
    if (sel.startsWith("#")) return el.id === sel.slice(1);
    if (sel.startsWith(".")) return (el.className || "").split(/\s+/).includes(sel.slice(1));
    if (sel === 'input[type="radio"]') return el.tagName === "INPUT" && el.type === "radio";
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
  const textOf = item => typeof item === "string" ? item : item.nodeType === 3 ? item.data : [item.textContent, ...(item.children || []).map(textOf)].join(" ");
  const findByText = (root, text) => {
    if (!root || typeof root === "string" || root.nodeType === 3) return null;
    if (root.textContent === text) return root;
    for (const c of root.children || []) { const hit = findByText(c, text); if (hit) return hit; }
    return null;
  };
  const body = makeNode("body");
  const document = {
    body,
    activeElement: null,
    contains: () => true,
    getElementById(id) {
      if (!byId.has(id)) {
        const el = makeNode(id === "connect-ai" ? "dialog" : "div");
        el.id = id;
      }
      return byId.get(id);
    },
    createElement: makeNode,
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
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) { (docEvents.get(type) || docEvents.set(type, []).get(type)).push(fn); },
    dispatchEvent(ev) { for (const fn of docEvents.get(ev.type) || []) fn(ev); },
  };
  return { document, byId, makeNode, findAll, textOf, findByText };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

function setupConnectAI({ web = false, signedIn = false, syncing = false, plannerOn = false, invokeImpl, geminiAccepted = true } = {}) {
  const dom = createFakeDom();
  const copied = [];
  const openedViews = [];
  let pState = { signedIn, syncing, on: plannerOn, status: "" };
  let keySaved = false;
  let tutor = null;
  const invokes = [];
  const window = {
    PLANNER_WEB: web,
    __TAURI__: { core: { async invoke(cmd, args) {
      invokes.push([cmd, args]);
      if (invokeImpl) return invokeImpl(cmd, args);
      if (cmd === "learn_keys_status") return { gemini: keySaved };
      if (cmd === "learn_key_set") { keySaved = Boolean(args.key); tutor = keySaved ? { id: "gemini:gemini-3.5-flash-lite", name: "Gemini" } : null; return; }
      if (cmd === "learn_open_link") return;
      if (cmd === "learn_connect_app") return "Added to " + args.app + ".";
    } } },
    LearnUI: {
      tutor: async () => tutor,
      geminiAccepted: () => geminiAccepted,
      helpLink: (key, text) => Object.assign(dom.makeNode("a"), { textContent: text, href: "https://aistudio.google.com/apikey" }),
      refreshSettings: () => {},
      openAdvanced: () => openedViews.push("settings:advanced"),
    },
    PlannerAI: {
      addressFor: access => (web ? "https://planner.test" : "https://workspace.bueteee.workers.dev") + (access === "planner" ? "/mcp" : "/study"),
      state: () => pState,
      setEnabled: async enabled => { pState = { ...pState, on: enabled }; return ""; },
      refresh: async () => {},
    },
    PlannerNav: { open: view => openedViews.push(view) },
  };
  const ctx = {
    window, document: dom.document, location: { origin: "https://planner.test" },
    navigator: { clipboard: { writeText: async t => { copied.push(t); } } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    atob, TextEncoder, TextDecoder, WebAssembly,
    setTimeout, clearTimeout,
  };
  for (const file of ["planner-blood.js", "planner-view.js", "connect-ai.js"]) {
    vm.runInNewContext(readFileSync(join(ROOT, "scripts", file), "utf8"), ctx);
  }
  return { dom, window, invokes, copied, openedViews, setState: s => { pState = { ...pState, ...s }; }, setKeySaved: v => { keySaved = v; } };
}

test("ConnectAI restores focus and calls onLater once on Close or Esc", async () => {
  const h = setupConnectAI();
  const trigger = h.dom.makeNode("button");
  trigger.focus();
  let later = 0, connected = 0;
  h.window.ConnectAI.open({ onConnected: () => connected++, onLater: () => later++ });
  await tick();
  assert.equal(h.dom.document.getElementById("connect-ai").open, true);
  h.dom.document.getElementById("connect-ai-close").click();
  assert.equal(h.dom.document.getElementById("connect-ai").open, false);
  assert.equal(later, 1);
  assert.equal(connected, 0);
  assert.equal(h.dom.document.activeElement, trigger);

  // Esc (cancel event) also closes and calls onLater once
  h.window.ConnectAI.open({ onConnected: () => connected++, onLater: () => later++ });
  await tick();
  h.dom.document.getElementById("connect-ai").emit("cancel", { preventDefault() {} });
  assert.equal(h.dom.document.getElementById("connect-ai").open, false);
  assert.equal(later, 2);
});

test("ConnectAI keeps key and dialog open on save failure, and shows empty-models message", async () => {
  const h = setupConnectAI({
    invokeImpl: async cmd => {
      if (cmd === "learn_keys_status") return { gemini: false };
      if (cmd === "learn_key_set") throw new Error("Disk full");
    },
  });
  let connected = 0;
  h.window.ConnectAI.open({ onConnected: () => connected++ });
  await tick();
  const input = h.dom.document.getElementById("connect-ai-key");
  input.value = "my-typed-key";
  h.dom.document.getElementById("connect-ai-google-form").requestSubmit();
  await tick(); await tick();
  assert.equal(h.dom.document.getElementById("connect-ai").open, true);
  assert.equal(input.value, "my-typed-key");
  assert.match(h.dom.document.getElementById("connect-ai-google-error").textContent, /Disk full/);
  assert.equal(connected, 0);

  // Empty model list after key save
  const h2 = setupConnectAI({ geminiAccepted: false });
  h2.window.ConnectAI.open({ onConnected: () => connected++ });
  await tick();
  h2.dom.document.getElementById("connect-ai-key").value = "bad-key";
  h2.dom.document.getElementById("connect-ai-google-form").requestSubmit();
  await tick(); await tick();
  assert.equal(h2.dom.document.getElementById("connect-ai").open, true);
  assert.match(h2.dom.document.getElementById("connect-ai-google-error").textContent, /Google did not accept the key just now/);
  assert.equal(connected, 0);
});

test("ConnectAI Claude link encodes /study and /mcp on the website, and calls learn_open_link on desktop", async () => {
  const web = setupConnectAI({ web: true, signedIn: true, syncing: true, plannerOn: true });
  web.window.ConnectAI.open();
  await tick();
  const studyLink = web.dom.document.getElementById("connect-ai-claude");
  assert.equal(studyLink.href, "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=BUET%20EEE&connectorUrl=" + encodeURIComponent("https://planner.test/study"));
  assert.equal(studyLink.target, "_blank");
  assert.equal(studyLink.rel, "noopener noreferrer");

  const radios = web.dom.findAll(web.dom.document.getElementById("connect-ai-app"), 'input[type="radio"]');
  radios[0].checked = false;
  radios[1].checked = true;
  radios[1].emit("change");
  const plannerLink = web.dom.document.getElementById("connect-ai-claude");
  assert.equal(plannerLink.href, "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=BUET%20EEE&connectorUrl=" + encodeURIComponent("https://planner.test/mcp"));

  // Desktop invokes learn_open_link with claude-study and claude-planner
  const desk = setupConnectAI({ web: false, signedIn: true, syncing: true, plannerOn: true });
  desk.window.ConnectAI.open();
  await tick();
  desk.dom.document.getElementById("connect-ai-claude").click();
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(desk.invokes.at(-1))), ["learn_open_link", { link: "claude-study" }]);
  const deskRadios = desk.dom.findAll(desk.dom.document.getElementById("connect-ai-app"), 'input[type="radio"]');
  deskRadios[0].checked = false;
  deskRadios[1].checked = true;
  deskRadios[1].emit("change");
  desk.dom.document.getElementById("connect-ai-claude").click();
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(desk.invokes.at(-1))), ["learn_open_link", { link: "claude-planner" }]);
});

test("ConnectAI planner choice gates signed-out users and shows privacy paragraph before turning on", async () => {
  const signedOut = setupConnectAI({ web: true, signedIn: false });
  signedOut.window.ConnectAI.open();
  await tick();
  let radios = signedOut.dom.findAll(signedOut.dom.document.getElementById("connect-ai-app"), 'input[type="radio"]');
  radios[0].checked = false; radios[1].checked = true; radios[1].emit("change");
  const outText = signedOut.dom.textOf(signedOut.dom.document.getElementById("connect-ai-app"));
  assert.match(outText, /Sign in with your BUET EEE email in Settings first/);
  signedOut.dom.findByText(signedOut.dom.document.getElementById("connect-ai-app"), "Open Settings").click();
  assert.deepEqual(signedOut.openedViews, ["settings"]);

  const switchOff = setupConnectAI({ web: true, signedIn: true, syncing: true, plannerOn: false });
  switchOff.window.ConnectAI.open();
  await tick();
  radios = switchOff.dom.findAll(switchOff.dom.document.getElementById("connect-ai-app"), 'input[type="radio"]');
  radios[0].checked = false; radios[1].checked = true; radios[1].emit("change");
  const gateText = switchOff.dom.textOf(switchOff.dom.document.getElementById("connect-ai-app"));
  assert.match(gateText, /Marks, CGPA, tuitions, notes and books are never included/);
  switchOff.dom.findByText(switchOff.dom.document.getElementById("connect-ai-app"), "Turn on planner access").click();
  await tick();
  assert.equal(switchOff.dom.document.getElementById("connect-ai-claude").href.includes("%2Fmcp"), true);
});

test("ConnectAI desktop ChatGPT/Antigravity commands show browser sign-in status and fall back to copy steps on error", async () => {
  let resolveCmd;
  const h = setupConnectAI({
    web: false, signedIn: true, syncing: true, plannerOn: true,
    invokeImpl: (cmd, args) => {
      if (cmd === "learn_keys_status") return Promise.resolve({ gemini: false });
      if (cmd === "learn_connect_app" && args.app === "chatgpt") return new Promise(r => { resolveCmd = r; });
      if (cmd === "learn_connect_app" && args.app === "antigravity") return Promise.reject(new Error("Command not found"));
    },
  });
  h.window.ConnectAI.open();
  await tick();
  const radios = h.dom.findAll(h.dom.document.getElementById("connect-ai-app"), 'input[type="radio"]');
  radios[0].checked = false; radios[1].checked = true; radios[1].emit("change");
  h.dom.document.getElementById("connect-ai-chatgpt").click();
  assert.equal(h.dom.document.getElementById("connect-ai-chatgpt").disabled, true);
  assert.match(h.dom.textOf(h.dom.document.getElementById("connect-ai-app")), /Finish signing in in your browser/);
  resolveCmd("ChatGPT is connected.");
  await tick();
  assert.equal(h.dom.document.getElementById("connect-ai-chatgpt").disabled, false);
  assert.match(h.dom.textOf(h.dom.document.getElementById("connect-ai-app")), /ChatGPT is connected\./);

  h.dom.document.getElementById("connect-ai-antigravity").click();
  await tick(); await tick();
  const text = h.dom.textOf(h.dom.document.getElementById("connect-ai-app"));
  assert.match(text, /Command not found/);
  assert.match(text, /In Antigravity open Customizations/);
});

test("Learn turn() with no AI does not call learn_chat, opens ConnectAI, and onConnected retries without duplicating the message", async () => {
  const dom = createFakeDom();
  const storage = new MemoryStorage();
  let models = { groups: {}, lists: {}, ollama: [] };
  const chatCalls = [];
  let openedCallbacks = null;

  const window = {
    localStorage: storage,
    BSDStore: {
      getItem: k => storage.getItem(k),
      setItem: (k, v) => storage.setItem(k, v),
      removeItem: k => storage.removeItem(k),
    },
    __TAURI__: { core: { async invoke(cmd, args) {
      if (cmd === "learn_models") return models;
      if (cmd === "learn_send") {
        chatCalls.push(args);
        return { candidates: [{ content: { parts: [{ text: JSON.stringify({ message: "Welcome!", probe_done: false }) }] } }] };
      }
    } } },
    ConnectAI: { open(opts) { openedCallbacks = opts; } },
  };
  const ctx = { window, document: dom.document, BSDStore: window.BSDStore, Option: function () { return dom.makeNode("option"); }, structuredClone, atob, TextEncoder, TextDecoder, WebAssembly, setTimeout, clearTimeout, Date };
  for (const file of ["planner-blood.js", "planner-view.js", "learn-store.js", "learn.js"]) {
    vm.runInNewContext(readFileSync(join(ROOT, "scripts", file), "utf8"), ctx, { filename: file });
  }

  window.Learn.startForSection({ code: "EEE 101" }, { section: "1.1", title: "Circuit laws", goal: "Understand KVL and KCL" }, "teach");
  await tick(); await tick();

  assert.equal(chatCalls.length, 0, "must not call AI when none is connected");
  assert.ok(openedCallbacks, "must open ConnectAI dialog");
  const sessionsBefore = window.LearnStore.listSessions();
  assert.equal(sessionsBefore.length, 1);
  assert.equal(sessionsBefore[0].messages.length, 1);
  const mainText = dom.textOf(dom.document.getElementById("learn-main"));
  assert.match(mainText, /Connect an AI to start this lesson/);
  assert.ok(dom.findByText(dom.document.getElementById("learn-main"), "Connect AI"));
  assert.equal(dom.findByText(dom.document.getElementById("learn-main"), "Retry"), null);

  // Now connect an AI and trigger onConnected
  models = { groups: {}, lists: { gemini: { models: [] } }, ollama: [] };
  openedCallbacks.onConnected();
  await tick(); await tick(); await tick();

  assert.equal(chatCalls.length, 1, "retry sends the lesson turn once");
  const sessionAfter = window.LearnStore.getSession(sessionsBefore[0].id);
  const userMsgs = sessionAfter.messages.filter(m => m.role === "user");
  assert.equal(userMsgs.length, 1, "must not duplicate the user message");
  assert.equal(sessionAfter.messages.filter(m => m.role === "assistant").length, 1);
});

test("AssistantAsk opens Assistant, shows About with Remove, sends about only with study questions and never saves it", async () => {
  const dom = createFakeDom();
  const openedViews = [];
  const studyCalls = [];
  const writes = [];
  const storageWrites = [];

  const window = {
    PlannerBlood,
    PLANNER_WEB: false,
    PlannerNav: { open: v => openedViews.push(v) },
    BSDStore: { setItem: (...a) => storageWrites.push(a), getItem: () => null },
    LearnUI: {
      tutor: async () => ({ id: "gemini:gemini-3.5-flash-lite", name: "Gemini" }),
      md: t => Object.assign(dom.makeNode("div"), { textContent: t }),
      async chat(req) { studyCalls.push(req); return "KVL says the sum of voltages around a loop is zero."; },
      cancel() {},
    },
    PlannerTools: {
      dateString: () => "2026-12-28",
      assistantContext: () => ({ today: "2026-12-28", localTime: "10:00", deadlines: [], classes: [{ course: "EEE 101", date: "2026-12-29", start: "09:00", end: "09:50" }] }),
    },
  };
  const ctx = { window, document: dom.document, atob, TextEncoder, TextDecoder, WebAssembly, setTimeout, clearTimeout };
  for (const file of ["planner-blood.js", "planner-view.js", "assistant-nlu.js", "assistant.js"]) {
    vm.runInNewContext(readFileSync(join(ROOT, "scripts", file), "utf8"), ctx, { filename: file });
  }
  dom.document.dispatchEvent({ type: "planner:assistant-data", detail: {
    snapshot: () => ({ sem: "L1T1", courses: [{ code: "EEE 101", name: "Electrical Circuits I" }] }),
    apply(sem, actions) { writes.push(actions[0]); return { receipt: ["Saved"] }; },
  } });

  // Empty question: opens Assistant, shows About, focuses prompt, does not send
  window.AssistantAsk({ about: "EEE 101 1.1 Circuit laws", question: "" });
  assert.deepEqual(openedViews, ["assistant"]);
  assert.equal(dom.document.getElementById("assistant-about").hidden, false);
  assert.equal(dom.document.getElementById("assistant-about-text").textContent, "About: EEE 101 1.1 Circuit laws");
  assert.equal(dom.document.activeElement, dom.document.getElementById("assistant-prompt"));
  assert.equal(studyCalls.length, 0);

  // Planner question ignores About
  dom.document.getElementById("assistant-prompt").value = "when is my next class?";
  dom.document.getElementById("assistant-form").requestSubmit();
  await tick(); await tick();
  assert.equal(studyCalls.length, 0);
  assert.match(dom.textOf(dom.document.getElementById("assistant-transcript")), /EEE 101 09:00/);

  // Study question includes About
  dom.document.getElementById("assistant-prompt").value = "Explain KVL";
  dom.document.getElementById("assistant-form").requestSubmit();
  await tick(); await tick();
  assert.equal(studyCalls.length, 1);
  assert.match(studyCalls[0].messages.at(-1).content, /About: EEE 101 1\.1 Circuit laws/);
  assert.match(studyCalls[0].messages.at(-1).content, /Explain KVL/);
  assert.equal(storageWrites.length, 0, "about must never be saved");

  // Remove button clears About
  dom.document.getElementById("assistant-about-clear").click();
  assert.equal(dom.document.getElementById("assistant-about").hidden, true);
  dom.document.getElementById("assistant-prompt").value = "Explain KCL";
  dom.document.getElementById("assistant-form").requestSubmit();
  await tick(); await tick();
  assert.doesNotMatch(studyCalls[1].messages.at(-1).content, /About:/);
});
