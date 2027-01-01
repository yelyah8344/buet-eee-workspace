const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../web/scripts/planner-updater.js"), "utf8");
const bloodSource = fs.readFileSync(path.join(__dirname, "../web/scripts/planner-blood.js"), "utf8");
const viewSource = fs.readFileSync(path.join(__dirname, "../web/scripts/planner-view.js"), "utf8");

const NEW = { version: "9.0.0", current: "1.1.0", notes: "" };
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };

function start({ check = async () => NEW, install = async () => {}, onSave = () => {}, pending = () => false, mirrored = false } = {}) {
  const nodes = {}, timers = [], on = {}, calls = [];
  let every, now = 1e6;
  const node = id => nodes[id] ||= {
    listeners: {}, textContent: "", open: false, hidden: false, disabled: false,
    addEventListener(type, run) { this.listeners[type] = run; }, removeAttribute() {},
    showModal() { if (this.open) throw new Error("already open"); this.open = true; },
    close() { this.open = false; this.listeners.close?.(); },
  };
  const invoke = async name => { calls.push(name); return name === "update_check" ? check() : install(); };
  const win = { __TAURI__: { core: { invoke } }, BSDStore: { status: () => ({ pending: pending(), mirrored }) }, addEventListener(type, run) { on[type] = run; } };
  const ctx = vm.createContext({
    window: win, globalThis: win, atob, TextEncoder, TextDecoder,
    document: { getElementById: node, dispatchEvent: event => onSave(event.detail) },
    CustomEvent: class { constructor(type, init) { Object.assign(this, { type, ...init }); } },
    Date: class extends Date { static now() { return now; } }, setInterval: run => { every = run; },
    setTimeout: (run, ms) => { if (ms === 200) setImmediate(run); else timers.push({ run, ms }); },
  });
  vm.runInContext(bloodSource, ctx);
  vm.runInContext(viewSource, ctx);
  vm.runInContext(source, ctx);
  const click = async id => { node(id).listeners.click(); await settle(); };
  const launch = async () => { timers.shift().run(); await settle(); };
  return { node, timers, on, calls, click, launch, dialog: node("update-dialog"), tick: async () => { every(); await settle(); },
    later: ms => { now += ms; } };
}

test("the update button reports a new version, no new version and a failed check", async () => {
  let reply = async () => null;
  const app = start({ check: () => reply() });
  await app.click("update-check");
  assert.equal(app.node("update-check-status").textContent, "You have the latest version.");
  reply = async () => { throw new Error("offline"); };
  await app.click("update-check");
  assert.match(app.node("update-check-status").textContent, /^Could not check for updates/);
  assert.equal(app.node("update-check").disabled, false);
  reply = async () => NEW;
  await app.click("update-check");
  await app.launch(); // the check at launch may find the same version while the dialog is open
  assert.equal(app.dialog.open, true);
  assert.match(app.node("update-heading").textContent, /9\.0\.0/);
});

test("an update found at launch cannot be skipped", async () => {
  const app = start();
  await app.launch();
  assert.equal(app.node("update-later").hidden, true);
  let stopped = false;
  app.dialog.listeners.cancel({ preventDefault() { stopped = true; } });
  assert.equal(stopped, true);
  app.dialog.close();
  assert.equal(app.dialog.open, true, "a forced close opens it again");
  const key = event => { let blocked = false; app.on.keydown({ preventDefault() { blocked = true; }, stopImmediatePropagation() {}, ...event }); return blocked; };
  assert.equal(key({ key: "k", ctrlKey: true }), true);
  assert.equal(key({ key: "Escape" }), true);
  assert.equal(key({ key: "Enter" }), false);
});

test("an update found while working gives one break, then blocks", async () => {
  let reply = null;
  const app = start({ check: async () => reply });
  await app.launch();
  assert.equal(app.dialog.open, false);
  reply = NEW;
  await app.tick();
  assert.equal(app.dialog.open, true);
  assert.equal(app.node("update-later").hidden, false);
  await app.click("update-later");
  assert.equal(app.dialog.open, false);
  await app.tick();
  assert.equal(app.dialog.open, false, "no reminder during the break");
  const pause = app.timers.shift();
  assert.equal(pause.ms, 10 * 60 * 1000);
  pause.run();
  await settle();
  assert.equal(app.dialog.open, true);
  assert.equal(app.node("update-later").hidden, true);
});

test("coming back to the window checks again after half an hour", async () => {
  const app = start({ check: async () => null });
  await app.launch();
  app.on.focus();
  assert.equal(app.calls.length, 1);
  app.later(31 * 60 * 1000);
  app.on.focus();
  assert.equal(app.calls.length, 2);
});

test("being offline or a failed download never locks the planner", async () => {
  const offline = start({ check: async () => { throw new Error("offline"); } });
  await offline.launch();
  assert.equal(offline.dialog.open, false);

  let broken = true;
  const app = start({ install: async () => { if (broken) throw "no connection"; } });
  await app.launch();
  await app.click("update-install");
  assert.match(app.node("update-status").textContent, /^Update failed: no connection/);
  assert.equal(app.node("update-later").hidden, false);
  broken = false;
  await app.click("update-install"); // asks for the update again before installing
  assert.deepEqual(app.calls, ["update_check", "update_install", "update_check", "update_install"]);
  assert.match(app.node("update-status").textContent, /^Installing/);

  broken = true;
  const stuck = start({ install: async () => { throw "no connection"; } });
  await stuck.launch();
  await stuck.click("update-install");
  await stuck.click("update-later");
  assert.equal(stuck.dialog.open, false);
});

test("work is saved before the update starts, or the update waits", async () => {
  let left = 3;
  const app = start({ pending: () => left-- > 0 });
  await app.launch();
  await app.click("update-install");
  await settle();
  assert.equal(left < 0, true);
  assert.equal(app.calls.includes("update_install"), true);

  const blocked = start({ onSave: detail => detail.unsaved.push("your notebook page") });
  await blocked.launch();
  await blocked.click("update-install");
  assert.equal(blocked.calls.includes("update_install"), false);
  assert.match(blocked.node("update-status").textContent, /your notebook page/);
});

test("a data file that keeps failing does not block updates once localStorage has the changes", async () => {
  for (const mirrored of [true, false]) {
    const app = start({ pending: () => true, mirrored });
    await app.launch();
    await app.click("update-install");
    for (let i = 0; i < 5; i++) await settle();
    assert.equal(app.calls.includes("update_install"), mirrored);
    if (!mirrored) assert.match(app.node("update-status").textContent, /not saved yet/);
  }
});
