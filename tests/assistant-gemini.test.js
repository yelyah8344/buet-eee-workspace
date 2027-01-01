"use strict";
// The Assistant's one Ask button: planner requests stay on the device, study questions go to
// the connected AI, and the one-time setup keeps the question.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { ROOT, boot } = require("./harness");

const { PlannerBlood } = boot({ scripts: ["planner-blood.js"] }).window;

function assistant({ web = false } = {}) {
  const elements = new Map();
  const node = (tag = "div") => {
    let _id = "";
    let _text = "";
    return {
      tagName: tag.toUpperCase(),
      localName: tag.toLowerCase(),
      parentNode: null,
      get id() { return _id; },
      set id(val) { _id = val; if (val) elements.set(val, this); },
      get textContent() {
        if (!this.children.length) return _text;
        return (_text ? [_text] : []).concat(this.children.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent)).join("");
      },
      set textContent(val) { _text = String(val ?? ""); this.children = []; },
      value: "", hidden: false, disabled: false, open: false, checked: false, handlers: {}, children: [], attrs: {},
      className: "", dataset: {}, style: {},
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
      classList: { toggle() {} },
      setAttribute(k, v) {
        const s = String(v);
        this.attrs[k] = s;
        if (k === "id") this.id = s;
        else if (k === "class") this.className = s;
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
      querySelector(sel) {
        const walk = root => {
          for (const c of root.children || []) {
            if (!c || typeof c === "string" || c.nodeType === 3) continue;
            if (sel === "li" ? c.localName === "li" : sel === "a" ? c.localName === "a" : sel === '[role="status"]' ? c.attrs.role === "status" : false) return c;
            const hit = walk(c);
            if (hit) return hit;
          }
          return null;
        };
        return walk(this);
      },
      showModal() { this.open = true; },
      close() { this.open = false; this.emit("close"); },
      focus() {},
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
      click() { this.emit("click", { preventDefault() {} }); },
      requestSubmit() { this.emit("submit", { preventDefault() {} }); },
    };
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
    events: {},
    activeElement: null,
    body: node("body"),
    contains: () => true,
    getElementById(id) { if (!elements.has(id)) { const el = node(id === "connect-ai" ? "dialog" : "div"); el.id = id; } return elements.get(id); },
    addEventListener(type, fn) { this.events[type] = fn; },
    createElement: node,
    createTextNode: makeText,
  };
  const get = id => document.getElementById("assistant-" + id);
  const state = { tutor: null, reply: "A study answer.", shared: null, invokes: [], calls: [], posts: [], writes: [], undone: 0 };
  const window = {
    PlannerBlood,
    PLANNER_WEB: web,
    __TAURI__: { core: { async invoke(command, args) {
      state.invokes.push([command, args]);
      if (command === "learn_keys_status") return { gemini: Boolean(state.tutor?.id?.startsWith("gemini:")) };
      if (command === "learn_key_set") state.tutor = args.key ? { id: "gemini:gemini-3.5-flash-lite", name: "Gemini" } : null;
    } } },
    LearnStore: { getSettings: () => ({}), parseJson: JSON.parse },
    LearnUI: {
      imageBase64: async file => file.data,
      tutor: async () => state.tutor,
      md: text => ({ textContent: text, children: [] }),
      async chat(request) {
        state.calls.push(request);
        if (state.reply instanceof Error) throw state.reply;
        return state.reply;
      },
      cancel() {},
    },
    PlannerAccount: { async webAssistant(payload) {
      if (payload === undefined) return { available: !!state.shared };
      state.posts.push(payload);
      return state.shared();
    } },
    PlannerTools: {
      dateString: () => "2026-12-24",
      assistantContext: () => ({ today: "2026-12-24", localTime: "12:00", deadlines: [],
        classes: [{ course: "EEE 205", date: "2026-12-26", start: "10:00", end: "10:50" }] }),
    },
  };
  const context = { window, document, AbortController, location: { origin: "https://planner.test" }, atob, TextEncoder, TextDecoder, WebAssembly, setTimeout, clearTimeout };
  for (const file of ["planner-blood.js", "planner-view.js", "assistant-nlu.js", "assistant-tuition.js", "assistant.js", "study-ai.js", "connect-ai.js"]) vm.runInNewContext(readFileSync(join(ROOT, "scripts", file), "utf8"), context);
  document.events["planner:assistant-data"]({ detail: {
    snapshot: () => ({ sem: "L2T2", courses: [{ code: "EEE 205", name: "Energy Conversion" }] }),
    apply(sem, actions) { state.writes.push(actions[0]); return { receipt: [state.receipt || "Saved"], undo: () => { state.undone++; } }; },
  } });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const text = item => typeof item === "string" ? item : item.nodeType === 3 ? item.data : [item.textContent, ...(item.children || []).map(text)].join(" ");
  const find = (item, label) => (!item || typeof item === "string" || item.nodeType === 3) ? null : item.textContent === label ? item : (item.children || []).map(child => find(child, label)).find(Boolean);
  return {
    state, get, tick, document, window, log: () => text(get("transcript")),
    async ask(question) { get("prompt").value = question; get("form").requestSubmit(); await tick(); await tick(); },
    async press(label) { find(get("transcript"), label).click(); await tick(); await tick(); },
  };
}

test("planner questions and marks stay on the device, and a mark can be undone", async () => {
  const h = assistant();
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  await h.ask("when is my next class?");
  assert.match(h.log(), /EEE 205 10:00/);
  await h.ask("got 17/20 in eee205 ct1");
  assert.equal(h.state.writes[0].earned, 17);
  await h.press("Undo");
  assert.equal(h.state.undone, 1);
  assert.match(h.log(), /Undone/);
  assert.equal(h.state.calls.length, 0);
});

test("study questions that share words with the planner go to the connected AI", async () => {
  const h = assistant();
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  const questions = ["How does a class B amplifier work?", "What is the test for convergence of a series?",
    "What is the next state equation of a JK flip flop?", "explain what happens in 10 ms at 5 pm", "why does a diode conduct"];
  for (const question of questions) await h.ask(question);
  assert.deepEqual(h.state.calls.map(call => call.messages.at(-1).content), questions);
  assert.equal(h.state.calls[0].model, "chatgpt:x");
  assert.match(h.log(), /Answered by ChatGPT over the internet/);
  assert.equal(h.state.writes.length, 0);
});

test("unreadable personal messages are not sent, unless the student asks for that", async () => {
  const h = assistant();
  h.state.tutor = { id: "gemini:x", name: "Gemini" };
  for (const question of ["what is wrong with my marks", "record the thing for signals", "why is my cgpa so low"]) await h.ask(question);
  assert.equal(h.state.calls.length, 0);
  assert.match(h.log(), /Nothing was sent anywhere/);
  await h.press("Not what you meant? Ask the study helper");
  assert.equal(h.state.calls.length, 1);
  // Planner turns are not part of what the AI receives.
  assert.equal(h.state.calls[0].messages.length, 1);
});

test("the first study question opens Connect AI and is answered after the key is saved", async () => {
  const h = assistant();
  await h.ask("Explain how a transformer works");
  assert.equal(h.document.getElementById("connect-ai").open, true);
  assert.equal(h.state.calls.length, 0);
  h.document.getElementById("connect-ai-key").value = " sample-key ";
  h.document.getElementById("connect-ai-google-form").requestSubmit();
  await h.tick(); await h.tick(); await h.tick();
  const saveCall = h.state.invokes.find(([cmd]) => cmd === "learn_key_set");
  assert.equal(saveCall[1].key, "sample-key");
  assert.equal(h.document.getElementById("connect-ai-key").value, "");
  assert.equal(h.document.getElementById("connect-ai").open, false);
  assert.equal(h.state.calls[0].messages[0].content, "Explain how a transformer works");

  h.state.reply = new Error("gemini returned HTTP 400: API key not valid.");
  await h.ask("Explain slip");
  assert.equal(h.document.getElementById("connect-ai").open, true);
  h.document.getElementById("connect-ai-close").click();
  await h.tick();
  h.state.reply = new Error("No internet.");
  await h.ask("Explain slip");
  assert.equal(h.get("prompt").value, "Explain slip");
  assert.equal(h.get("feedback").textContent, "No internet.");
});

test("the website's shared helper answers signed-in students, and its answers leave with the account", async () => {
  const h = assistant({ web: true });
  h.state.shared = () => ({ reply: "Shared answer.", needsDetails: false, actions: [{ type: "record_mark" }] });
  await h.ask("Explain slip");
  assert.match(h.log(), /Shared answer/);
  assert.equal(h.state.writes.length, 0);
  assert.deepEqual(Object.keys(h.state.posts[0].context), ["today"]);
  h.document.events["planner:account-session"]();
  assert.doesNotMatch(h.log(), /Shared answer/);
  h.state.shared = () => { throw Object.assign(new Error("quota"), { status: 429 }); };
  await h.ask("Explain slip");
  assert.match(h.get("feedback").textContent, /used up/);
});

test("dates in saved replies read as day and month", async () => {
  const h = assistant();
  h.state.receipt = "Cancelled class · EEE 205 · 2026-12-26 · 10:00";
  await h.ask("cancel eee205 class on saturday");
  assert.match(h.log(), /EEE 205 · Sat, 26 Dec · 10:00/);
  await h.ask("cancel eee205 class on 3 jan");
  assert.match(h.log(), /upcoming EEE 205 class on Sun, 3 Jan 2027/);
  assert.doesNotMatch(h.log(), /\d{4}-\d{2}-\d{2}/);
});

function attach(h, type = "image/png", size = 12) {
  h.get("file").files = [{ name: "notes", type, size, data: "photo-data", arrayBuffer: async () => new ArrayBuffer(1) }];
  h.get("file").emit("change");
}

test("photo with a mark bypasses planner and shared chat, then resumes after Connect AI", async () => {
  const h = assistant({ web: true });
  h.state.shared = () => ({ reply: "unused" });
  h.state.reply = JSON.stringify({ response: "Check step two." });
  attach(h, "image/jpeg");
  h.get("verify").checked = true;
  const question = "got 17/20 in eee205 ct1";
  await h.ask(question);
  assert.equal(h.document.getElementById("connect-ai").open, true);
  h.document.getElementById("connect-ai-key").value = " sample-key ";
  h.document.getElementById("connect-ai-google-form").requestSubmit();
  await h.tick();
  assert.equal(h.state.calls.length, 1);
  const req = h.state.calls[0];
  assert.match(req.system, /first invalid/);
  assert.equal(req.messages[0].images[0], "photo-data");
  assert.equal(req.messages[0].content, JSON.stringify({ request: question }));
  assert.equal(h.state.posts.length + h.state.writes.length, 0);
  assert.match(h.log(), /Check step two.*It can be wrong/s);
  assert.equal(h.get("attachment").hidden, true);
});

test("blank photo defaults to equation, file turns stay out of later study chat", async () => {
  const h = assistant();
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  await h.ask("when is my next class?");
  attach(h);
  h.state.reply = JSON.stringify({ response: "V=IR" });
  await h.ask("");
  assert.match(h.log(), /Copy LaTeX/);
  assert.equal(h.state.calls[0].messages.length, 1);
  assert.match(h.state.calls[0].system, /Transcribe/);
  await h.ask("Explain KVL");
  assert.equal(h.state.calls[1].messages.length, 1);
});

test("PDF sends only requested pages and question, shows verified quote in chat", async () => {
  const h = assistant();
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  const quote = "Voltage across the resistor";
  h.window.PlannerHandbookReader = { loadDocument: async () => ({
    promise: Promise.resolve({ numPages: 8, getPage: async n => ({
      cleanup() {}, getTextContent: async () => ({ items: [{ str: quote + n }] })
    }) }), destroy: async () => {}
  }) };
  await h.ask("Explain KVL");
  attach(h, "application/pdf");
  h.get("first").value = "3";
  h.get("last").value = "6";
  h.state.reply = JSON.stringify({ response: "See [p. 3]", citations: [{ page: 3, quote }] });
  await h.ask("got 17/20 in eee205 ct1");
  assert.equal(h.state.writes.length, 0);
  const { messages } = h.state.calls[1];
  assert.equal(messages.length, 1);
  assert.deepEqual(JSON.parse(messages[0].content).pages.map(p => p.page), [3, 4, 5, 6]);
  assert.match(h.log(), /Source quotes.*PDF page 3.*Voltage across/s);
});

test("file limits and invalid page ranges block sending, Remove and New chat discard files", async () => {
  const h = assistant();
  for (const [type, size, warning] of [["image/png", 25, /25 MB/], ["image/gif", 0, /PNG/], ["application/pdf", 200, /200 MB/]]) {
    attach(h, type, size * 1024 * 1024 + 1);
    await h.ask("got 17/20 in eee205 ct1");
    assert.match(h.get("feedback").textContent, warning);
    h.get("remove").click();
    assert.equal(h.get("attachment").hidden, true);
  }
  attach(h, "application/pdf");
  for (const last of ["5", "0", "2.5"]) {
    h.get("last").value = last;
    await h.ask("Explain this");
    assert.match(h.get("feedback").textContent, /one to four/);
  }
  assert.equal(h.state.calls.length + h.state.writes.length, 0);
  assert.equal(h.get("clear").hidden, false);
  h.get("clear").click();
  assert.equal(h.get("attachment").hidden, true);
  await h.ask("got 17/20 in eee205 ct1");
  assert.equal(h.state.writes.length, 1);
});

test("study starters wait for input and bypass planner words", async () => {
  const h = assistant();
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  for (const label of ["Check my solution", "Make 3 practice questions on ..."]) {
    h.get("examples").children.find(b => b.textContent === label).click();
    assert.equal(h.state.calls.length, 0);
    await h.ask(h.get("prompt").value + "EEE 205 CT 1");
    assert.match(h.state.calls.pop().system, /first wrong/);
    if (label.startsWith("Make")) assert.match(h.log(), /Made by AI, not past questions/);
    h.get("clear").click();
  }
});

for (const switchTerm of [false, true]) test((switchTerm ? "Semester change" : "Stop") + " cancels the photo request and ignores a late answer", async () => {
  const h = assistant();
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  let resolve, cancelled;
  h.window.LearnUI.chat = req => {
    req.onTicket(7);
    return new Promise(done => { resolve = done; });
  };
  h.window.LearnUI.cancel = ticket => { cancelled = ticket; };
  attach(h);
  await h.ask("");
  assert.equal(h.get("stop").hidden, false);
  if (switchTerm) {
    h.document.events["planner:assistant-data"]({ detail: {
      snapshot: () => ({ sem: "L3T1", courses: [{ code: "EEE 305", name: "Power" }] }),
    } });
  } else h.get("stop").click();
  assert.equal(cancelled, 7);
  assert.equal(h.get("send").disabled, false);
  resolve(JSON.stringify({ response: "late answer" }));
  await h.tick();
  assert.doesNotMatch(h.log(), /late answer/);
  assert.equal(h.get("feedback").textContent, switchTerm ? "" : "Stopped.");
});

test("changing semester clears the old topic, draft and attachment before the next Ask", async () => {
  const h = assistant();
  h.window.PlannerNav = { open() {} };
  h.state.tutor = { id: "chatgpt:x", name: "ChatGPT" };
  h.window.AssistantAsk({ about: "EEE 205 old topic" });
  attach(h);
  h.get("prompt").value = "old draft";
  h.document.events["planner:assistant-data"]({ detail: {
    snapshot: () => ({ sem: "L3T1", courses: [{ code: "EEE 305", name: "Power" }] }),
  } });
  assert.equal(h.get("prompt").value, "");
  assert.equal(h.get("attachment").hidden, true);
  await h.ask("Explain the first equation.");
  assert.equal(h.state.calls.at(-1).messages.at(-1).content, "Explain the first equation.");
});

test("tuition names require confirmation and keep plus signs", async () => {
  const h = assistant(), batches = [];
  h.window.TuitionBatch = { add(names) {
    batches.push([...names]);
    return {receipt:["Added"],undo(){ batches.pop(); }};
  }};
  const request = "add a tuition called Mira, another called Ritu, and another called Nina+Tina";
  await h.ask(request);
  assert.equal(batches.length,0);
  await h.ask("no");
  assert.equal(batches.length,0);
  await h.ask(request);
  await h.ask("yes");
  assert.deepEqual(batches,[["Mira","Ritu","Nina+Tina"]]);
  await h.press("Undo");
  assert.equal(batches.length,0);
  for (const text of ["don't add a tuition for Alice","add a tuition payment","remind me to add tuition",
    "delete a tuition named Sara","add tuition for Sam on Friday","add a tuition for Mira and delete class"]) {
    assert.equal(h.window.TuitionIntent.propose(text),null,text);
  }
});

test("offline chat keeps its dialogue out of subsequent connected requests", async () => {
  const h = assistant();
  const local = [];
  h.window.LocalChat = {reply: async messages => {local.push(messages);return "Offline text";}};
  h.get("engine").value = "local";
  await h.ask("Explain capacitors");
  assert.equal(local.length,1);
  assert.match(h.log(),/Offline text/);
  h.state.tutor = { id:"test", name:"Connected AI" };
  h.get("engine").value = "connected";
  await h.ask("Explain resistors");
  assert.equal(local.length,1);
  assert.deepEqual(Array.from(h.state.calls[0].messages,m => m.content),["Explain resistors"]);
});
