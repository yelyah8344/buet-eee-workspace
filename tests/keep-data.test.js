// The website's backup reminder shows only to a student with data, no sync and no recent export.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness.js");

const DAY = 86400000;
function visit({ web = true, hasData = true, syncing = false, saved = {}, storage } = {}) {
  let shown = false, asked = 0;
  const { window, localStorage } = boot({ scripts: [], storage: saved });
  const getElementById = window.document.getElementById;
  window.document.getElementById = id => id === "view-overview" ? { prepend() { shown = true; } }
    : id === "backup-reminder" ? null : getElementById(id);
  window.document.createElement = () => ({ append() {}, setAttribute() {} });
  window.navigator.storage = storage === undefined ? { persisted: async () => false, persist: async () => { asked++; throw new Error("refused"); } } : storage;
  Object.assign(window, { PLANNER_WEB: web, PlannerNav: stub(),
    PlannerAccount: { ready: () => true, signedIn: () => syncing, syncing: () => syncing, hasData: () => hasData } });
  const fs = require("node:fs"), path = require("node:path");
  require("node:vm").runInContext(fs.readFileSync(path.join(__dirname, "..", "web", "scripts", "keep-data.js"), "utf8"), window);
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
  const doc = window.document;
  doc.body.append = bar => bars.push(bar);
  doc.getElementById = id => bars.find(bar => bar.id === id);
  doc.createElement = () => ({ setAttribute() {}, append(text, button) { this.firstChild = text; this.button = button; } });
  require("node:vm").runInContext(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "web", "scripts", "keep-data.js"), "utf8"), window);
  assert.equal(bars.length, 1);
  assert.match(bars[0].firstChild.textContent, /another tab/);
  problem = "blocked";
  doc.dispatchEvent({ type: "planner:storage-state" });
  assert.equal(bars.length, 1);
  assert.match(bars[0].firstChild.textContent, /blocking storage/);
  assert.equal(reloads, 0);
  assert.equal(bars[0].button.textContent, "Reload");
  bars[0].button.onclick();
  assert.equal(reloads, 1);
});
