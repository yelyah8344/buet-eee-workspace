"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const chapters = ["10. First in manifest", "02. Second in manifest"].map(title => ({
  key: "L2-T2/EEE 205/" + title + ".pdf", term: "L-2 T-2", course: "EEE 205", title, size: 1,
}));

function setup(web = true, alreadyKnown = false) {
  const listeners = new Map();
  function node(tag = "div") {
    const events = new Map();
    const el = {
      localName: tag.toLowerCase(),
      childNodes: [], children: [], hidden: true, isConnected: true, focused: false, attrs: {},
      get textContent() { return el._text ?? el.childNodes.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent).join(""); },
      set textContent(v) { el._text = String(v); },
      get lastChild() { return el.childNodes.at(-1); },
      setAttribute(k, v) { el.attrs[k] = v; },
      removeAttribute(k) { delete el.attrs[k]; },
      append(...children) {
        for (const c of children) if (c && typeof c === "object") c.parentNode = el;
        el.childNodes.push(...children);
        el.children = el.childNodes.filter(c => c && c.nodeType !== 3);
      },
      replaceChildren(...children) {
        el._text = undefined;
        el.childNodes = [];
        el.children = [];
        el.append(...children);
        if (el.localName === "select") el.value = el.children[0]?.attrs?.value ?? el.children[0]?.value;
      },
      replaceWith(next) {
        const i = el.parentNode?.childNodes.indexOf(el) ?? -1;
        if (i >= 0) { if (next && typeof next === "object") next.parentNode = el.parentNode; el.parentNode.childNodes[i] = next; el.parentNode.children = el.parentNode.childNodes.filter(c => c && c.nodeType !== 3); }
      },
      _events: events,
      addEventListener(name, fn) { (events.get(name) || events.set(name, []).get(name)).push(fn); },
      click() {
        const path = [];
        for (let cur = el; cur; cur = cur.parentNode) path.push(cur);
        for (const cur of path) {
          for (const fn of cur._events?.get("click") || []) {
            fn({ type: "click", target: el, currentTarget: cur, composedPath: () => path });
          }
        }
        return new Promise(done => setImmediate(done));
      },
      closest() { return el; },
      focus() { el.focused = true; },
    };
    return el;
  }
  const ids = new Map(["course-books", "books-term", "books-course", "books-chapters", "books-status"].map(id => [id, node()]));
  const bytes = new ArrayBuffer(1);
  const opened = [];
  const views = [];
  let access = alreadyKnown ? "allowed" : "signed-out";
  let fileStatus = 200;
  const listFailures = [];
  let listRequests = 0;
  const document = {
    readyState: "loading",
    getElementById: id => ids.get(id),
    querySelectorAll: () => [],
    createElement: node,
    createTextNode: data => ({ nodeType: 3, data }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      return Promise.all((listeners.get(event.type) || []).map(fn => fn(event)));
    },
  };
  const { window } = boot({
    scripts: ["command-palette.js", "books.js"],
    globals: {
      document, PLANNER_WEB: web, AbortController,
      setTimeout: fn => setImmediate(fn),
      Option: class { constructor(value) { this.value = value; } },
      PlannerAccount: {
        ready: () => alreadyKnown,
        async fetchBooks({ bookKey }) {
          if (access === "signed-out") return null;
          if (access === "denied") return new Response(null, { status: 403 });
          if (bookKey === undefined) {
            listRequests++;
            const failure = listFailures.shift();
            if (failure === "offline") throw new TypeError("Failed to fetch");
            return failure ? new Response(null, { status: failure }) : Response.json(chapters);
          }
          assert.equal(bookKey, chapters[0].key);
          return new Response(fileStatus === 200 ? bytes : null, { status: fileStatus });
        },
      },
      PlannerHandbookReader: { open: options => opened.push(options) },
      PlannerNav: { go: view => views.push(view) },
    },
  });
  return {
    window, ids, opened, views,
    session(state) {
      access = state;
      return document.dispatchEvent({ type: "planner:account-session" });
    },
    visit: view => document.dispatchEvent({ type: "planner:view", detail: view }),
    failList: (...failures) => listFailures.push(...failures),
    listRequests: () => listRequests,
    denyFile() { fileStatus = 403; },
  };
}

test("Books and its Ctrl+K entry appear only after the account session receives the manifest", async () => {
  const { window, ids, session, views } = setup();
  const panel = ids.get("course-books");
  const hasShortcut = () => window.CommandPalette.search("books").some(item => item.uid === "view:books");
  for (const state of ["signed-out", "denied"]) {
    await session(state);
    assert.equal(panel.hidden, true);
    assert.equal(hasShortcut(), false);
  }
  await session("allowed");
  assert.equal(panel.hidden, false);
  assert.equal(hasShortcut(), true);
  window.CommandPalette.jumpTo("view:books");
  assert.deepEqual(views, ["academics"]);
  assert.equal(panel.focused, true);
  const folders = ids.get("books-chapters").children;
  assert.equal(folders.length, 1);
  const [summary, list] = folders[0].children;
  assert.deepEqual(summary.children.map(part => part.textContent), ["EEE 205", "2 books"]);
  assert.deepEqual(list.children.map(row => row.children[0].textContent), chapters.map(chapter => chapter.title));

  const desktop = setup(false);
  await desktop.session("signed-out");
  assert.equal(desktop.ids.get("course-books").hidden, true);
  await desktop.session("denied");
  assert.equal(desktop.ids.get("course-books").hidden, true);
  await desktop.session("allowed");
  assert.equal(desktop.window.CourseBooks.available(), true);
  const desktopButton = desktop.ids.get("books-chapters").children[0].children[1].children[0].children[0];
  await desktopButton.click();
  assert.equal(desktop.opened[0].data.byteLength, 1);
  await desktop.session("signed-out");
  assert.equal(desktop.opened[0].signal.aborted, true);
  assert.equal(desktop.window.CourseBooks.available(), false);
});

test("Books retries a failed list, and tries again when Academics opens", async () => {
  const { ids, session, visit, failList, listRequests } = setup();
  const panel = ids.get("course-books");
  failList("offline", 503);
  await session("allowed");
  assert.equal(panel.hidden, false);
  assert.equal(listRequests(), 3);
  await visit("academics");
  assert.equal(listRequests(), 3, "a loaded list is kept");

  failList("offline", "offline", "offline");
  await session("allowed");
  assert.equal(panel.hidden, true);
  await visit("results");
  assert.equal(panel.hidden, true);
  await visit("academics");
  assert.equal(panel.hidden, false);

  failList(403);
  const before = listRequests();
  await session("allowed");
  assert.equal(listRequests(), before + 1, "a refusal is not retried");
  assert.equal(panel.hidden, true);
});

test("Books loads when the account session was announced before books.js ran", async () => {
  const { ids } = setup(true, true);
  await new Promise(done => setImmediate(done));
  assert.equal(ids.get("course-books").hidden, false);
});

test("Books passes in-memory bytes to the reader with downloads disabled and clears access on denial", async () => {
  const { window, ids, opened, session, denyFile } = setup();
  await session("allowed");
  const button = ids.get("books-chapters").children[0].children[1].children[0].children[0];
  await button.click();
  assert.equal(opened[0].data.byteLength, 1);
  assert.equal(opened[0].allowDownload, false);
  assert.equal(opened[0].signal.aborted, false);
  denyFile();
  await button.click();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].signal.aborted, true);
  assert.equal(ids.get("course-books").hidden, true);
  assert.equal(window.CourseBooks.available(), false);
});

test("Windows Books uses signed-in Tauri requests and drops an aborted PDF", async () => {
  const token = "fixture-session-token";
  const calls = [];
  const file = chapters[0].key;
  const pdf = new TextEncoder().encode("%PDF-1.7").buffer;
  let reply = () => pdf;
  let restored;
  const ready = new Promise(resolve => { restored = resolve; });
  const { window } = boot({
    scripts: ["account-sync.js"],
    globals: {
      BSDStore: { snapshot: () => ({}) }, TextEncoder, TextDecoder, Response,
      document: {
        readyState: "loading",
        addEventListener() {},
        dispatchEvent: event => { if (event.type === "planner:account-session") restored(); },
      },
      indexedDB: {
        open() {
          const req = { result: { transaction() {
            const tx = { objectStore: () => ({ get: key => ({ result: key === "account" ? { token } : null }) }) };
            queueMicrotask(() => tx.oncomplete());
            return tx;
          } } };
          queueMicrotask(() => req.onsuccess());
          return req;
        },
      },
      __TAURI__: { core: { async invoke(command, args) {
        calls.push({ command, ...args });
        if (command === "planner_account_request") return { status: 200, data: chapters };
        return reply();
      } } },
    },
  });

  assert.equal(await window.PlannerAccount.fetchBooks(), null);
  assert.equal(calls.length, 0);
  await ready;
  const manifest = await window.PlannerAccount.fetchBooks();
  assert.deepEqual(await manifest.json(), chapters);
  assert.deepEqual(calls[0], { command: "planner_account_request", method: "GET", path: "/books", token });
  const response = await window.PlannerAccount.fetchBooks({ bookKey: file });
  assert.deepEqual(await response.arrayBuffer(), pdf);
  assert.deepEqual(calls[1], { command: "planner_course_book", bookKey: file, token });

  reply = () => Promise.reject({ status: 429 });
  assert.equal((await window.PlannerAccount.fetchBooks({ bookKey: file })).status, 429);
  const controller = new AbortController();
  reply = () => { controller.abort(); return pdf; };
  assert.equal(await window.PlannerAccount.fetchBooks({ bookKey: file, signal: controller.signal }), null);
});
