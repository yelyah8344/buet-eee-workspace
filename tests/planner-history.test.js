// Back, Forward and refresh move between app pages, and Back closes an open dialog first.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "..", "web", "scripts", "planner-history.js"), "utf8");
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

// A browser tab with four pages, one dialog and real history rules (Back arrives later).
async function tab(entries = [{ state: null, hash: "" }]) {
  const pages = ["overview", "results", "routine", "study"], on = {};
  const t = { at: entries.length - 1, entries, view: "overview", dialog: false };
  const fire = (type, event) => (on[type] || []).forEach(fn => fn(event));
  const listen = (type, fn) => (on[type] ||= []).push(fn);
  const go = by => setTimeout(() => {
    if (!entries[t.at + by]) return;
    t.at += by;
    fire("popstate");
  });
  const history = {
    get state() { return entries[t.at].state; },
    pushState(state, _, hash) { entries.splice(++t.at, Infinity, { state, hash }); },
    replaceState(state, _, hash) { entries[t.at] = { state, hash }; },
    back: () => go(-1), forward: () => go(1),
  };
  const open = view => { t.view = view; fire("planner:view"); };
  const node = { close() { t.show(false); }, contains: () => true };
  const window = {
    history, setTimeout, addEventListener: listen, location: { get hash() { return entries[t.at].hash; } },
    PlannerNav: { open, go: open, active: () => t.view, parentOf: view => view },
    MutationObserver: class { constructor(fn) { t.changed = fn; } observe() {} },
    document: {
      addEventListener: listen,
      getElementById: id => pages.includes(id.slice(5)) ? {} : null,
      querySelector: selector => pages.some(page => selector.includes('"' + page + '"')) ? {} : null,
      querySelectorAll: () => t.dialog ? [node] : [],
    },
  };
  window.window = window;
  vm.runInNewContext(code, window);
  t.show = value => { t.dialog = value; t.changed(); };
  Object.assign(t, { open, history, hashes: () => entries.map(entry => entry.hash) });
  fire("DOMContentLoaded");
  await tick();
  return t;
}

test("Back and Forward move between pages, with no entry for the page already open", async () => {
  const t = await tab();
  t.open("results"); t.open("results"); t.open("routine");
  assert.deepEqual(t.hashes(), ["#overview", "#results", "#routine"]);
  t.history.back(); await tick();
  assert.equal(t.view, "results");
  t.history.forward(); await tick();
  assert.equal(t.view, "routine");
});

test("a refresh stays on its page and an unknown page opens the Dashboard", async () => {
  assert.equal((await tab([{ state: { page: "results" }, hash: "#results" }])).view, "results");
  const t = await tab([{ state: { page: "gone" }, hash: "#gone" }]);
  assert.equal(t.view, "overview");
  assert.deepEqual(t.hashes(), ["#overview"]);
});

test("the sign-in page that older Windows builds open keeps its address", async () => {
  const t = await tab([{ state: null, hash: "#send-code" }]);
  assert.deepEqual(t.hashes(), ["#send-code"]);
});

test("Back closes an open dialog before it leaves the page", async () => {
  const t = await tab();
  t.open("results"); t.show(true);
  t.history.back(); await tick();
  assert.equal(t.dialog, false);
  assert.equal(t.view, "results");
  t.history.back(); await tick();
  assert.equal(t.view, "overview");
});

test("a dialog closed by its own button leaves no extra Back press", async () => {
  const t = await tab();
  t.open("results"); t.show(true); t.show(false); await tick();
  t.history.back(); await tick();
  assert.equal(t.view, "overview");
});

test("closing a dialog and opening a page together keeps the address in step", async () => {
  const t = await tab();
  t.show(true); t.dialog = false; t.open("results"); // before the dialog's own entry is dropped
  assert.deepEqual(t.hashes(), ["#overview", "#results"]);
  t.show(true); t.show(false); t.open("study"); // while it is being dropped
  await tick();
  assert.deepEqual(t.hashes(), ["#overview", "#results", "#study"]);
  assert.equal(t.view, "study");
});
