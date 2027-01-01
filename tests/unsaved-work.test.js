// Loading a synced copy reloads the page, and an update restarts the app: neither may cost unsaved work.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");

const EMAIL = "a@eee.buet.ac.bd", SALT = "AAAAAAAAAAAAAAAAAAAAAA==", KDF = { name: "PBKDF2", hash: "SHA-256", iterations: 600000 };

async function until(check) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail("timed out");
}

function page(stored, remote, locks) {
  const on = {}, status = { textContent: "" }, applied = [], reloads = [];
  const other = { textContent: "", replaceChildren() {}, append() {}, querySelectorAll: () => [], querySelector: () => null };
  const node = () => ({ childNodes: [], style: {}, setAttribute() {}, removeAttribute() {}, append() {}, prepend() {}, replaceChildren() {}, addEventListener() {}, querySelectorAll: () => [],
    querySelector: selector => selector === "#sync-status" ? status : other });
  const document = {
    readyState: "complete", visibilityState: "visible", body: { inert: false }, getElementById() {}, createElement: node,
    createTextNode: data => ({ nodeType: 3, data }),
    addEventListener(type, run) { (on[type] ||= []).push(run); },
    dispatchEvent(event) { for (const run of on[event.type] || []) run(event); },
    querySelector: selector => selector.includes("settings-grid") ? node() : { textContent: "Assessments" },
  };
  const data = { bsd_x: "mine" };
  const { window } = boot({ scripts: ["account-sync.js"], globals: {
    navigator: { locks },
    BSDStore: { snapshot: () => ({ ...data }), getItem: key => data[key] ?? null, status: () => ({ importing: false }),
      replaceSnapshot: async next => { applied.push(next); } },
    TextEncoder, TextDecoder, Response, Blob, CompressionStream, DecompressionStream, crypto, btoa, atob, Uint8Array, document,
    location: { hash: "", reload() { reloads.push(document.body.inert); } },
    indexedDB: { open() {
      const req = { result: { transaction() {
        const tx = { objectStore: () => ({ get: key => ({ result: structuredClone(stored.get(key)) }), delete: key => { stored.delete(key); },
          put: (value, key) => { stored.set(key, structuredClone(value)); } }) };
        queueMicrotask(() => tx.oncomplete());
        return tx;
      } } };
      queueMicrotask(() => req.onsuccess());
      return req;
    } },
    __TAURI__: { core: { invoke: async (_command, { path, method, body }) => {
      if (method === "PUT") {
        if (body.baseRev !== remote.vault.rev) return { status: 409 };
        remote.uploads++;
        remote.vault = { ...remote.vault, rev: remote.vault.rev + 1 };
      }
      return { status: 200, data: path === "/me" ? { vault: remote.vault } : remote.vault };
    } } },
  } });
  const fire = (type, target) => { for (const run of on[type] || []) run({ type, target }); };
  return { document, fire, status, applied, reloads, sync: window.__PlannerSync };
}

// This browser last synced at rev 1 and has not changed since. Another device uploaded rev 2.
async function behind(prepare) {
  const stored = new Map(), remote = {};
  const { sync } = page(stored, remote);
  const key = await sync.deriveKey("passphrase", SALT, KDF);
  stored.set("account", { email: EMAIL, token: "t", salt: SALT, kdf: KDF, rev: 1, hash: await sync.hashOf(sync.snapshot()) });
  stored.set("key", key);
  remote.vault = { rev: 2, updatedAt: 1, salt: SALT, kdf: KDF, ...await sync.seal(key, EMAIL, { bsd_x: "theirs" }) };
  const p = page(stored, remote);
  prepare?.(p);
  return p;
}
const check = p => p.document.dispatchEvent({ type: "visibilitychange" });

test("sync loads another device's copy when nothing is open", async () => {
  const p = await behind();
  await until(() => p.reloads.length);
  assert.equal(p.applied[0].bsd_x, "theirs");
  assert.deepEqual(p.reloads, [true], "nothing can be typed just before the reload");
});

test("sync waits for an unsaved document, then loads", async () => {
  let open = true;
  const p = await behind(({ document }) => document.addEventListener("planner:unsaved-work", event => { if (open) event.detail.unsaved.push("your notebook page"); }));
  await until(() => /newer data/.test(p.status.textContent));
  assert.match(p.status.textContent, /save or close your notebook page/);
  assert.deepEqual([p.applied.length, p.reloads.length, p.document.body.inert], [0, 0, false]);
  open = false;
  check(p);
  await until(() => p.reloads.length);
});

test("sync waits for a half-filled form until it is saved or emptied", async () => {
  const form = { contains: node => node === field };
  const field = { value: "CT 3", defaultValue: "", isConnected: true, matches: selector => selector.startsWith("textarea"),
    closest: selector => selector === ".view" ? { id: "view-assessments" } : selector.startsWith("form") ? form : null };
  const p = await behind(({ fire }) => fire("input", field));
  await until(() => /what you typed in Assessments/.test(p.status.textContent));
  assert.equal(p.reloads.length, 0);
  // Adding the entry stores it while the form's submit event is handled.
  p.fire("submit", field);
  p.document.dispatchEvent({ type: "planner:store-change", detail: { key: "bsd_reminder" } });
  check(p);
  await until(() => p.reloads.length);
});

test("C/C++ Lab names unsaved programs and saves them before an update", () => {
  const panel = stub();
  const { window } = boot({ scripts: ["bsd-store.js", "programming-labs.js"], globals: { TextEncoder } });
  const { cpp, library } = window.ProgrammingLabs;
  let now = { code: "", lang: "c", stdin: "" };
  library({ store: cpp, panel, examples: {}, status() {}, current: () => ({ ...now }), open: item => { now = { code: item?.code ?? "", lang: item?.lang ?? "c", stdin: item?.stdin ?? "" }; } });
  const ask = type => { const unsaved = []; window.document.dispatchEvent({ type, detail: { unsaved } }); return unsaved; };
  const programs = () => cpp.getBackup().programs.map(item => [item.name, item.code]);
  assert.deepEqual(ask("planner:unsaved-work"), []);
  now.code = "int main(void) {}";
  assert.deepEqual(ask("planner:unsaved-work"), ["your C/C++ program"]);
  assert.deepEqual(ask("planner:save-work"), []);
  assert.deepEqual(JSON.parse(JSON.stringify(programs())), [["Untitled", "int main(void) {}"]]);
  assert.equal(cpp.getBackup().lastOpen, "Untitled", "it opens again after the restart");
  assert.deepEqual(ask("planner:unsaved-work"), []);
  now.code = "x".repeat(300 * 1024); // over the size limit: the update has to wait
  assert.deepEqual(ask("planner:save-work"), ["your C/C++ program Untitled"]);
  assert.equal(programs()[0][1], "int main(void) {}");
});

test("two tabs syncing the same edit take turns and the second reads the new synced point", async () => {
  const stored = new Map(), remote = { uploads: 0, vault: { rev: 1, salt: SALT } };
  const { sync } = page(stored, remote);
  const key = await sync.deriveKey("passphrase", SALT, KDF);
  stored.set("account", { email: EMAIL, token: "t", salt: SALT, kdf: KDF, rev: 1, hash: "old" });
  stored.set("key", key);
  let tail = Promise.resolve();
  const names = [], locks = { request(name, run) { names.push(name); return tail = tail.then(run); } };
  const a = page(stored, remote, locks), b = page(stored, remote, locks);
  await until(() => remote.uploads > 0);
  await tail;
  assert.equal(remote.uploads, 1);
  assert.equal(names.length, 2);
  assert.equal(names[0], names[1]);
  assert.deepEqual([a.status.textContent, b.status.textContent].sort(), ["Synced.", "Up to date."]);
});

test("two tabs syncing without Web Locks keep the winning tab's synced point on a retry", async () => {
  const stored = new Map(), remote = { uploads: 0, vault: { rev: 1, salt: SALT } };
  const { sync } = page(stored, remote);
  const key = await sync.deriveKey("passphrase", SALT, KDF);
  stored.set("account", { email: EMAIL, token: "t", salt: SALT, kdf: KDF, rev: 1, hash: "old" });
  stored.set("key", key);
  const a = page(stored, remote), b = page(stored, remote);
  await until(() => [a, b].some(p => p.status.textContent === "Up to date."));
  assert.equal(remote.uploads, 1);
  assert.equal(stored.get("account").rev, 2);
});
