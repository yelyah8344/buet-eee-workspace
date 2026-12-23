const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../web/scripts/planner-updater.js"), "utf8");

function start(check) {
  const nodes = {};
  const node = id => nodes[id] ||= {
    listeners: {}, textContent: "", open: false,
    addEventListener(type, run) { this.listeners[type] = run; },
    showModal() { if (this.open) throw new Error("already open"); this.open = true; }, close() { this.open = false; },
  };
  let atLaunch;
  vm.runInNewContext(source, {
    window: { __TAURI__: { core: { invoke: check } } },
    document: { getElementById: node }, setTimeout: run => { atLaunch = run; },
  });
  return { node, atLaunch, click: () => node("update-check").listeners.click() };
}

test("the update button reports a new version, no new version and a failed check", async () => {
  let reply = async () => ({ version: "9.0.0", current: "1.4.0", notes: "" });
  const app = start(() => reply());
  await app.click();
  await app.atLaunch(); // the check at launch may find the same version while the dialog is open
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.node("update-dialog").open, true);
  assert.match(app.node("update-heading").textContent, /9\.0\.0/);
  reply = async () => null;
  await app.click();
  assert.equal(app.node("update-check-status").textContent, "You have the latest version.");
  reply = async () => { throw new Error("offline"); };
  await app.click();
  assert.match(app.node("update-check-status").textContent, /^Could not check for updates/);
  assert.equal(app.node("update-check").disabled, false);
});
