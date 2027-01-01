"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { boot, stub, ROOT } = require("./harness");
const connector = fs.readFileSync(path.join(ROOT, "scripts", "ai-connector.js"), "utf8");
const viewScript = fs.readFileSync(path.join(ROOT, "scripts", "planner-view.js"), "utf8");

const reminder = { id: "c1-0", course: "Reminder", type: "assignment", title: "Review",
  date: "2027-01-10", time: "", place: "" };
const add = { id: "c1", sem: "L2T2", app: "Claude", receipt: "Review", needsConfirm: false,
  actions: [{ type: "add_reminder", title: reminder.title, date: reminder.date }] };
const remove = { ...add, id: "c2", needsConfirm: true, actions: [{ type: "delete_item", id: reminder.id }] };
const plain = value => JSON.parse(JSON.stringify(value));
const drain = () => new Promise(resolve => setImmediate(resolve)); // run() is fire-and-forget
const validId = id => typeof id === "string" && /^[\w-]{1,100}$/.test(id);
function fail(status) { throw Object.assign(new Error("HTTP " + status), { status }); }

// Only the two changing vault keys in these fixtures. Keep stored strings separate
// from live planner objects and return fresh JSON for each claim.
function vault(events = []) {
  return { rev: 7, data: { bsd_events_v1: JSON.stringify(events), bsd_ai_log_v1: "[]" },
    queue: [], copy: null, on: true };
}
function server(change = add) {
  const alice = vault(change === remove ? [reminder] : []);
  alice.queue.push({ change, owner: null, until: 0 });
  return {
    alice, bob: vault(), now: 0, calls: [], applied: [],
    request(user, method, path, body) {
      const v = this[user];
      if (method === "GET" && !path) return { on: v.on, apps: [], waiting: v.queue.length };
      if (!v.on) fail(409);
      if (method === "PUT" && path === "/copy") {
        if (Buffer.byteLength(JSON.stringify(body)) > 65536 || body.changes.some(x => x.sem !== body.sem)) fail(400);
        v.copy = plain(body);
        return { snapshotAt: this.now };
      }
      const { device, ids, rev } = body;
      if (method !== "POST" || !validId(device)) fail(400);
      if (path === "/claim") {
        if (rev !== undefined && rev !== v.rev) fail(409);
        for (const row of v.queue) {
          if (row.owner === device || row.until <= this.now) {
            row.owner = device;
            row.until = this.now + 120000;
          }
        }
        return { changes: plain(v.queue.filter(row => row.owner === device).map(row => row.change)) };
      }
      if (path !== "/ack" || !Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every(validId)) fail(400);
      v.queue = v.queue.filter(row => row.owner !== device || row.until <= this.now || !ids.includes(row.change.id));
      return { ok: true };
    },
  };
}

function device(s, id = "A") {
  let user = null, rev = s.alice.rev, base = s.alice.data, h;
  const signedIn = () => Boolean(user);
  const data = () => Object.fromEntries(Object.keys(base).map(k => [k, h.localStorage.getItem(k)]));
  const account = {
    signedIn, syncing: signedIn,
    async syncForAI() {
      const token = user;
      s.calls.push([token, "sync", id]);
      if (!token) return;
      const v = s[token], next = data();
      const dirty = JSON.stringify(next) !== JSON.stringify(base);
      if (rev !== v.rev) {
        if (dirty) return; // conflict
        rev = v.rev;
        if (JSON.stringify(next) !== JSON.stringify(v.data)) {
          base = v.data;
          load(); // applyAndReload ends this run without returning a revision
          return;
        }
      } else if (dirty) {
        if (d.interrupt) { d.interrupt = false; return; }
        base = v.data = next;
        rev = ++v.rev;
      }
      if (token !== user) return;
      d.synced?.(dirty);
      return rev;
    },
    async aiRequest(method, path = "", body) {
      const token = user;
      s.calls.push([token, path || "state", body?.device, body?.rev ?? body?.ids?.join(",")]);
      if (!token) throw new Error("Invalid AI request.");
      if (path === "/claim") d.beforeClaim?.();
      if (path === "/ack" && d.loss === "before") throw new Error("Request lost");
      const result = s.request(token, method, path, body);
      if (path === "/ack" && d.loss === "after") throw new Error("Reply lost");
      if (path === "/claim") d.claimed?.();
      if (token !== user) throw new Error("The account changed.");
      return result;
    },
  };
  const emit = type => h.window.document.dispatchEvent(new h.window.Event(type));
  const d = {
    events: () => plain(h.snapshot().events), data,
    session(name) { user = name; emit("planner:account-session"); },
    async start() { d.session("alice"); await drain(); },
    async run() { emit("visibilitychange"); await drain(); },
  };
  function load() {
    h = boot({
      storage: { ...base, bsd_active_sem_v1: "L2T2", "planner:ai-device": id },
      globals: { PlannerAccount: account, setTimeout() {}, clearTimeout() {}, setInterval() {} },
    });
    const { document, PlannerActions } = h.window;
    document.visibilityState = "visible";
    // refresh() writes and then reads the same element's hidden property.
    const fields = new Map();
    document.getElementById = key => {
      if (!fields.has(key)) fields.set(key, stub());
      return fields.get(key);
    };
    const apply = PlannerActions.apply;
    PlannerActions.apply = (...args) => {
      s.applied.push(id);
      return apply(...args);
    };
    d.buttons = [];
    const makeEl = (tag = "div") => {
      const listeners = new Map();
      const base = {
        localName: tag.toLowerCase(),
        nodeType: 1,
        parentNode: null,
        namespaceURI: "http://www.w3.org/1999/xhtml",
        childNodes: [],
        attrs: {},
        style: stub(),
        classList: stub(),
        dataset: {},
        hidden: false,
        get textContent() { return base.childNodes.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent).join(""); },
        set textContent(v) { base.childNodes = [String(v)]; },
        get lastChild() { return base.childNodes.at(-1); },
        setAttribute(k, v) { base.attrs[k] = v; },
        removeAttribute(k) { delete base.attrs[k]; },
        append(...kids) { for (const k of kids) if (k && typeof k === "object") k.parentNode = element; base.childNodes.push(...kids); },
        replaceChildren(...kids) { base.childNodes = []; base.append(...kids); },
        replaceWith(next) {
          const i = base.parentNode?.childNodes.indexOf(element) ?? -1;
          if (i >= 0) { if (next && typeof next === "object") next.parentNode = base.parentNode; base.parentNode.childNodes[i] = next; }
        },
        addEventListener(name, fn) { (listeners.get(name) || listeners.set(name, []).get(name)).push(fn); },
        onclick() {
          const path = [];
          for (let cur = element; cur; cur = cur.parentNode) path.push(cur);
          for (const cur of path) {
            for (const fn of cur._listeners?.get("click") || []) {
              fn({ type: "click", target: element, currentTarget: cur, composedPath: () => path });
            }
          }
        },
        _listeners: listeners,
      };
      const fallback = stub();
      const element = new Proxy(base, {
        get(target, prop) { return prop in target ? target[prop] : fallback[prop]; },
      });
      if (tag === "button") d.buttons.push(element);
      return element;
    };
    document.createElement = makeEl;
    document.createTextNode = data => ({ nodeType: 3, data });
    vm.runInContext(viewScript, h.window, { filename: "planner-view.js" });
    vm.runInContext(connector, h.window, { filename: "ai-connector.js" });
    document.dispatchEvent(new h.window.CustomEvent("planner:assistant-data", {
      detail: { snapshot: h.snapshot, apply: h.apply },
    }));
  }
  load();
  return d;
}

const acks = s => s.calls.filter(call => call[1] === "/ack");
const queue = s => s.alice.queue.map(row => [row.change.id, row.owner]);
function records(data, events, ids) {
  assert.deepEqual(JSON.parse(data.bsd_events_v1), events);
  const log = JSON.parse(data.bsd_ai_log_v1);
  assert.deepEqual(log.map(x => x.id), ids);
  for (const entry of log) {
    assert.equal(entry.error, undefined);
    assert.equal(entry.sem, "L2T2");
    assert.equal(entry.undo.length, 1);
    assert.equal(entry.undo[0].id, reminder.id);
  }
}
function local(d, events, ids) {
  assert.deepEqual(d.events(), events);
  records(d.data(), events, ids);
}
function copy(s, events) {
  assert.equal(s.alice.copy?.sem, "L2T2");
  assert.deepEqual(s.alice.copy.events, events);
  assert.deepEqual(Object.keys(s.alice.copy).sort(),
    ["assignments", "changes", "classDates", "courses", "events", "routine", "sem"]);
}
function finished(s, d) {
  local(d, [reminder], ["c1"]);
  records(s.alice.data, [reminder], ["c1"]);
  assert.deepEqual(s.applied, ["A"]);
  assert.deepEqual(queue(s), []);
  copy(s, [reminder]);
}

test("claim at the synced revision, persist the change and log before ack, then upload", async () => {
  const s = server(), a = device(s);
  await a.start();
  finished(s, a);
  assert.deepEqual(s.calls.map(c => c[1]), ["state", "sync", "/claim", "sync", "/ack", "/copy"]);
  assert.deepEqual(s.calls[2], ["alice", "/claim", "A", 7]);
  assert.deepEqual(acks(s), [["alice", "/ack", "A", "c1"]]);
  assert.equal(s.alice.rev, 8);
});

test("interrupted upload leaves the local edit pending until the next sync", async () => {
  const s = server(), a = device(s);
  a.interrupt = true;
  await a.start();
  local(a, [reminder], ["c1"]);
  records(s.alice.data, [], []);
  assert.deepEqual(queue(s), [["c1", "A"]]);
  assert.deepEqual(acks(s), []);
  assert.equal(s.alice.copy, null);
  await a.run();
  finished(s, a);
  assert.deepEqual(acks(s), [["alice", "/ack", "A", "c1"]]);
});

for (const loss of ["before", "after"]) {
  test("ack lost " + loss + " processing never replays the change", async () => {
    const s = server(), a = device(s);
    a.loss = loss;
    await a.start();
    local(a, [reminder], ["c1"]);
    records(s.alice.data, [reminder], ["c1"]);
    assert.deepEqual(queue(s), loss === "before" ? [["c1", "A"]] : []);
    assert.equal(s.alice.copy, null);
    assert.equal(acks(s).length, 1);
    a.loss = null;
    await a.run();
    finished(s, a);
    assert.equal(acks(s).length, loss === "before" ? 2 : 1);
  });
}

for (const next of [null, "bob"]) {
  test("session changes during claim to " + (next || "signed out") + " discard the response", async () => {
    const s = server(), a = device(s);
    a.claimed = () => a.session(next);
    await a.start();
    local(a, [], []);
    records(s.alice.data, [], []);
    assert.deepEqual(s.applied, []);
    assert.deepEqual(queue(s), [["c1", "A"]]);
    assert.deepEqual(acks(s), []);
    assert.equal(s.alice.copy, null);
    assert.deepEqual(s.bob, vault());
  });
}

test("switching accounts after sync resolves must not send Alice's ack or copy to Bob", async () => {
  const s = server(), a = device(s);
  let atSwitch;
  // Another promise continuation runs after syncForAI's token check, before run resumes.
  a.synced = dirty => {
    if (dirty) queueMicrotask(() => {
      atSwitch = { events: a.events(), data: a.data() };
      a.session("bob");
    });
  };
  await a.start();
  assert.deepEqual(atSwitch.events, [reminder]);
  records(atSwitch.data, [reminder], ["c1"]);
  records(s.alice.data, [reminder], ["c1"]);
  records(s.bob.data, [], []);
  assert.deepEqual(queue(s), [["c1", "A"]]);
  assert.deepEqual(s.bob.queue, []);
  assert.equal(s.alice.copy, null);
  assert.deepEqual({ acks: acks(s), bobEvents: s.bob.copy?.events ?? [] }, { acks: [], bobEvents: [] });
});

test("simultaneous claims give only one device the edit", async () => {
  const s = server(), a = device(s), b = device(s, "B");
  await Promise.all([a.start(), b.start()]);
  assert.deepEqual(s.calls.filter(c => c[1] === "/claim"), [
    ["alice", "/claim", "A", 7], ["alice", "/claim", "B", 7],
  ]);
  assert.deepEqual(acks(s), [["alice", "/ack", "A", "c1"]]);
  finished(s, a);
  local(b, [], []);
  await b.run();
  local(b, [reminder], ["c1"]);
  finished(s, b);
});

test("a competing device reloads the vault and takes over only at lease expiry", async () => {
  const s = server(), a = device(s), b = device(s, "B");
  a.loss = "before";
  await a.start();
  local(a, [reminder], ["c1"]);
  assert.equal(s.alice.copy, null);
  await b.start();
  local(b, [reminder], ["c1"]);
  s.now = 119999;
  await b.run();
  assert.deepEqual(queue(s), [["c1", "A"]]);
  assert.deepEqual(acks(s), [["alice", "/ack", "A", "c1"]]);
  copy(s, [reminder]);
  s.now++;
  await b.run();
  finished(s, b);
  assert.deepEqual(acks(s).at(-1), ["alice", "/ack", "B", "c1"]);
  assert.equal(s.alice.rev, 8);
});

test("a stale claim gets 409 and refreshes without applying until the next run", async () => {
  const s = server(), a = device(s);
  a.beforeClaim = () => { s.alice.rev++; };
  await a.start();
  local(a, [], []);
  records(s.alice.data, [], []);
  assert.deepEqual(queue(s), [["c1", null]]);
  assert.deepEqual(s.calls.map(c => c[1]), ["state", "sync", "/claim", "state"]);
  assert.equal(s.alice.copy, null);
  a.beforeClaim = null;
  await a.run();
  finished(s, a);
});

test("a delete stays queued across polls until the student presses Delete", async () => {
  const s = server(remove), a = device(s);
  await a.start();
  a.buttons.length = 0;
  await a.run();
  local(a, [reminder], []);
  records(s.alice.data, [reminder], []);
  assert.deepEqual(queue(s), [["c2", "A"]]);
  assert.deepEqual(acks(s), []);
  copy(s, [reminder]);
  const button = a.buttons.find(x => x.textContent === "Delete");
  assert.ok(button);
  button.onclick();
  await drain();
  local(a, [], ["c2"]);
  records(s.alice.data, [], ["c2"]);
  assert.deepEqual(s.applied, ["A"]);
  assert.deepEqual(queue(s), []);
  assert.deepEqual(acks(s), [["alice", "/ack", "A", "c2"]]);
  copy(s, []);
});
