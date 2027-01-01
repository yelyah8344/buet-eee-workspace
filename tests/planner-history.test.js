// Back, Forward and refresh move between app pages and their tabs, and Back closes an open dialog first.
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
  const t = { at: entries.length - 1, entries, view: "overview", dialog: false, tab: 0, bar: null };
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
  // Study has two tabs.
  const row = {}, tabs = ["Topics", "Lessons"].map((label, i) => ({
    parentElement: row, firstChild: { textContent: label }, closest: () => null,
    getAttribute: name => name === "aria-selected" ? String(t.tab === i) : null,
    click() { fire("click", { target: { closest: () => null } }); t.tab = i; t.changed(); },
  }));
  const view = id => ({ querySelectorAll: selector => id === "view-study" ? tabs :
    id === "view-routine" && selector.includes("[data-routine-tab]") ? tabs.map((tab, i) => ({
      ...tab, firstChild: { textContent: i ? "Term dates" : "Week" }
    })) : [] });
  const open = view => { t.view = view; fire("planner:view"); };
  const node = { close() { t.show(false); }, contains: () => true };
  const window = {
    history, setTimeout, queueMicrotask, addEventListener: listen, location: { get hash() { return entries[t.at].hash; } },
    PlannerNav: { open, go: open, active: () => t.view, parentOf: view => view },
    PlannerView: { ask: (_, data) => data, draw: (_, data, run) => { t.bar = data; t.press = run; } },
    MutationObserver: class { constructor(fn) { t.changed = fn; } observe() {} },
    document: {
      addEventListener: listen,
      getElementById: id => id === "place-bar" ? { lastElementChild: {} } : pages.includes(id.slice(5)) ? view(id) : null,
      querySelector: selector => pages.some(page => selector.includes('"' + page + '"')) ? {} : null,
      querySelectorAll: () => t.dialog ? [node] : [],
    },
  };
  window.window = window;
  vm.runInNewContext(code, window);
  t.show = value => { t.dialog = value; t.changed(); };
  Object.assign(t, { open, history, tabs, hashes: () => entries.map(entry => entry.hash) });
  fire("DOMContentLoaded");
  await tick();
  return t;
}

test("Back and Forward move between pages, with no entry for the page already open", async () => {
  const t = await tab();
  for (const page of ["results", "results", "routine"]) { t.open(page); await tick(); }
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
  t.open("results"); await tick(); t.show(true);
  t.history.back(); await tick();
  assert.equal(t.dialog, false);
  assert.equal(t.view, "results");
  t.history.back(); await tick();
  assert.equal(t.view, "overview");
});

test("a dialog closed by its own button leaves no extra Back press", async () => {
  const t = await tab();
  t.open("results"); await tick(); t.show(true); t.show(false); await tick();
  t.history.back(); await tick();
  assert.equal(t.view, "overview");
});

test("closing a dialog and opening a page together keeps the address in step", async () => {
  const t = await tab();
  t.show(true); t.dialog = false; t.open("results"); await tick(); // before the dialog's own entry is dropped
  assert.deepEqual(t.hashes(), ["#overview", "#results"]);
  t.show(true); t.show(false); t.open("study"); // while it is being dropped
  await tick();
  assert.deepEqual(t.hashes(), ["#overview", "#results", "#study"]);
  assert.equal(t.view, "study");
});

test("the row above the page goes back and forward, and is grey where there is nowhere to go", async () => {
  const t = await tab();
  const ends = () => [t.bar.back, t.bar.forward];
  assert.deepEqual(ends(), [false, false]);
  t.open("routine"); await tick();
  assert.deepEqual(ends(), [true, false]);
  t.press(["back"]); await tick();
  assert.equal(t.view, "overview");
  assert.deepEqual(ends(), [false, true]);
  t.press(["forward"]); await tick();
  assert.equal(t.view, "routine");
  assert.deepEqual(ends(), [true, false]);
  t.press(["back"]); await tick();
  t.open("results"); await tick();
  assert.deepEqual(ends(), [true, false], "a new page drops what Forward had");
});

test("a closed dialog leaves nothing for Forward", async () => {
  const t = await tab();
  t.open("results"); await tick(); t.show(true); t.show(false); await tick();
  assert.deepEqual([t.bar.back, t.bar.forward], [true, false]);
  t.show(true); t.history.back(); await tick();
  assert.deepEqual([t.bar.back, t.bar.forward], [true, false]);
});

test("Back returns to the tab that was open", async () => {
  const t = await tab();
  t.open("study"); await tick();
  t.tabs[1].click(); await tick();
  assert.equal(t.bar.tabs[0].label, "Lessons");
  t.open("results"); await tick();
  t.tab = 0; // another page changed it meanwhile
  t.press(["back"]); await tick();
  assert.deepEqual([t.view, t.tab], ["study", 1]);
  t.press(["back"]); await tick();
  assert.deepEqual([t.view, t.tab], ["study", 0]);
  t.press(["back"]); await tick();
  assert.equal(t.view, "overview");
});

test("a page opened on one of its tabs is one step, also when the tab changes after loading", async () => {
  const t = await tab();
  t.open("study"); t.tab = 1; t.changed(); await tick();
  assert.deepEqual(t.hashes(), ["#overview", "#study"]);
  t.tab = 0; t.changed(); await tick();
  assert.deepEqual(t.hashes(), ["#overview", "#study"]);
});

test("pressing a page in the path returns to its first tab", async () => {
  const t = await tab();
  t.open("study"); await tick();
  t.tabs[1].click(); await tick();
  t.press(["up", "0"]); await tick();
  assert.deepEqual([t.view, t.tab], ["study", 0]);
});

test("Routine records Term dates in the path and Back returns to Week", async () => {
  const t = await tab();
  t.open("routine"); await tick();
  t.tabs[1].click(); await tick();
  assert.equal(t.bar.tabs[0].label, "Term dates");
  t.press(["back"]); await tick();
  assert.equal(t.bar.tabs[0].label, "Week");
});
