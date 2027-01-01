// The website's backup reminder shows only to a student with data, no sync and no recent export.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { boot, stub } = require("./harness.js");

const DAY = 86400000;
function makeDom() {
  const makeNode = (tag = "div") => {
    const node = {
      localName: tag.toLowerCase(),
      parentNode: null,
      childNodes: [],
      children: [],
      attrs: {},
      listeners: {},
      get id() { return this.attrs.id; },
      get firstChild() { return this.childNodes[0] ?? null; },
      get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; },
      get button() { return this.children[1] ?? null; },
      get textContent() { return this.childNodes.map(c => c.nodeType === 3 ? c.data : c.textContent).join(""); },
      set textContent(v) { this.childNodes = v ? [{ nodeType: 3, data: String(v), parentNode: this }] : []; this.children = []; },
      append(...items) {
        for (const item of items) {
          item.parentNode = this;
          this.childNodes.push(item);
          if (item.nodeType !== 3) this.children.push(item);
        }
      },
      replaceWith(next) {
        const p = this.parentNode;
        if (!p) return;
        const i = p.childNodes.indexOf(this);
        if (i >= 0) { next.parentNode = p; p.childNodes[i] = next; }
      },
      remove() {
        const p = this.parentNode;
        if (!p) return;
        const i = p.childNodes.indexOf(this);
        if (i >= 0) p.childNodes.splice(i, 1);
      },
      setAttribute(name, value) { this.attrs[name] = value; },
      removeAttribute(name) { delete this.attrs[name]; },
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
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
function loadKeepData(window) {
  for (const name of ["planner-blood.js", "planner-view.js", "keep-data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "web", "scripts", name), "utf8"), window);
  }
}

function visit({ web = true, hasData = true, syncing = false, saved = {}, storage } = {}) {
  let shown = false, asked = 0;
  const { window, localStorage } = boot({ scripts: [], storage: saved });
  const { makeNode, makeText } = makeDom();
  const getElementById = window.document.getElementById;
  window.document.getElementById = id => id === "view-overview" ? { prepend() { shown = true; } }
    : id === "backup-reminder" ? null : getElementById(id);
  window.document.createElement = makeNode;
  window.document.createTextNode = makeText;
  window.navigator.storage = storage === undefined ? { persisted: async () => false, persist: async () => { asked++; throw new Error("refused"); } } : storage;
  Object.assign(window, { PLANNER_WEB: web, PlannerNav: stub(),
    PlannerAccount: { ready: () => true, signedIn: () => syncing, syncing: () => syncing, hasData: () => hasData } });
  loadKeepData(window);
  window.document.dispatchEvent({ type: "planner:account-session" });
  return { shown, asked: async () => { await new Promise(setImmediate); return asked; }, localStorage };
}
const ago = days => String(Date.now() - days * DAY);

test("shows with data, no sync and no recent export", () => {
  assert.equal(visit().shown, true);
  assert.equal(visit({ saved: { "planner:exported-at": ago(15) } }).shown, true);
  assert.equal(visit({ saved: { "planner:backup-reminder-hidden": ago(31) } }).shown, true);
});

test("stays away otherwise, and always in the Windows app", () => {
  for (const options of [{ hasData: false }, { syncing: true }, { web: false },
    { saved: { "planner:exported-at": ago(13) } }, { saved: { "planner:backup-reminder-hidden": ago(29) } }]) {
    assert.equal(visit(options).shown, false, JSON.stringify(options));
  }
});

test("asks the browser to keep the data only once there is some, and not on every visit", async () => {
  assert.equal(await visit().asked(), 1);
  assert.equal(await visit({ hasData: false }).asked(), 0);
  assert.equal(await visit({ saved: { "planner:storage-asked": ago(1) } }).asked(), 0);
  assert.equal(visit({ storage: null }).shown, true); // a browser without the feature
});

test("an export is remembered on this device, outside planner data", () => {
  const { window, localStorage } = boot();
  window.__BSD_TEST__.exportData();
  assert.ok(Date.now() - Number(localStorage.getItem("planner:exported-at")) < 5000);
  assert.ok(!("planner:exported-at" in window.BSDStore.snapshot()));
});

test("the storage warning persists, updates in place and reloads only on request", () => {
  let problem = "outdated", reloads = 0;
  const bars = [];
  const { window } = boot({ scripts: [], globals: {
    PLANNER_WEB: true, BSDStore: { status: () => ({ problem }) }, location: { reload() { reloads++; } },
  } });
  const { makeNode, makeText } = makeDom();
  const doc = window.document;
  doc.body.append = bar => bars.push(bar);
  doc.getElementById = id => bars.find(bar => bar.id === id);
  doc.createElement = makeNode;
  doc.createTextNode = makeText;
  loadKeepData(window);
  assert.equal(bars.length, 1);
  assert.match(bars[0].firstChild.textContent, /another tab/);
  problem = "blocked";
  doc.dispatchEvent({ type: "planner:storage-state" });
  assert.equal(bars.length, 1);
  assert.match(bars[0].firstChild.textContent, /blocking storage/);
  assert.equal(reloads, 0);
  assert.equal(bars[0].button.textContent, "Reload");
  bars[0].button.click();
  assert.equal(reloads, 1);
});
