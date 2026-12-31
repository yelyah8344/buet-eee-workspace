/* Sign in with a BUET EEE email and keep the planner synced, end-to-end
   encrypted on the website and the Windows app.

   - Sign-in: an 8-digit code mailed to <id>@eee.buet.ac.bd (server/planner-accounts).
     If the server turns on Cloudflare Turnstile (GET /api/config gives a site key), the
     website shows the human check before Send code. Windows opens a restricted
     verification window and takes the emailed code back here.
   - Encryption: the student's sync passphrase -> PBKDF2-SHA256 (600k rounds, random salt)
     -> AES-GCM-256 key, made here and stored only as a non-extractable CryptoKey in this
     browser. The planner data is gzipped and encrypted before it leaves the page; the
     server stores ciphertext it cannot read. A forgotten passphrase cannot be recovered.
   - Never synced: tutor API keys and handbook PDFs (IndexedDB, not planner data), and the
     per-device keys in SKIP below.
   - Sync is whole-planner with a revision number. If this browser and another device both
     changed since the last sync, nothing is overwritten until the student picks a copy. */
(function () {
  "use strict";
  const desktop = !window.PLANNER_WEB && window.__TAURI__?.core?.invoke;
  if ((!window.PLANNER_WEB && !desktop) || !window.BSDStore?.snapshot) return;

  const API = "/api";
  const ITERATIONS = 600000;
  const MIN_PASSPHRASE = 10;
  const SKIP = new Set(["bsd_store_rev", "bsd_planner_reminders_sent_v1", "bsd_widget_feed_v1"]);
  const DEBOUNCE_MS = 5000;
  const POLL_MS = 5 * 60 * 1000;

  // ── tiny IndexedDB key-value store, separate from platform.js's ──
  let dbp = null;
  function idb(mode, fn) {
    if (!dbp) dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open("buet-planner-sync", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error("This browser blocked storage for sync."));
    });
    return dbp.then(d => new Promise((resolve, reject) => {
      const tx = d.transaction("kv", mode);
      const req = fn(tx.objectStore("kv"));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    }));
  }
  const get = k => idb("readonly", s => s.get(k));
  const put = (k, v) => idb("readwrite", s => s.put(v, k));
  const del = k => idb("readwrite", s => s.delete(k));

  // ── bytes ──
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = bytes => { let s = ""; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");

  // ── crypto ──
  async function deriveKey(passphrase, saltB64, kdf) {
    if (kdf.name !== "PBKDF2" || kdf.hash !== "SHA-256" || kdf.iterations < 300000) throw new Error("The synced data uses key settings this page doesn't trust.");
    const base = await crypto.subtle.importKey("raw", enc.encode(passphrase.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: kdf.iterations },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  const aad = email => enc.encode("buet-planner-vault-v1|" + email);
  async function seal(key, email, data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const packed = await pipe(enc.encode(JSON.stringify({ v: 1, at: Date.now(), data })), new CompressionStream("gzip"));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(email) }, key, packed);
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function open(key, email, vault) {
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vault.iv), additionalData: aad(email) }, key, unb64(vault.ct)); }
    catch { throw Object.assign(new Error("Wrong passphrase."), { wrongKey: true }); }
    const body = JSON.parse(dec.decode(await pipe(plain, new DecompressionStream("gzip"))));
    if (!body || body.v !== 1 || typeof body.data !== "object") throw new Error("Synced data is in a format this app can't read.");
    return body.data;
  }

  // ── planner data ──
  function portableStudy(value, localValue) {
    try {
      const data = JSON.parse(value);
      if (!data || typeof data !== "object" || Array.isArray(data)) return value;
      delete data.root;
      delete data.roots;
      if (localValue) {
        const local = JSON.parse(localValue);
        if (typeof local?.root === "string" && local.root) data.root = local.root;
        if (local?.roots && Object.keys(local.roots).length) data.roots = local.roots;
      }
      return JSON.stringify(data);
    } catch { return value; }
  }
  // Which records are sent, and which count as planner data, is in blood/pages.blood.
  const syncRecords = data => window.PlannerBlood.ask("pages_tool", "sync",
    { keys: Object.keys(data).filter(k => typeof data[k] === "string") });
  function filtered(data) {
    const result = {};
    for (const k of syncRecords(data).keys) {
      result[k] = k === "bsd_study_v1" ? portableStudy(data[k]) : data[k];
    }
    return result;
  }
  const snapshot = () => filtered(BSDStore.snapshot());
  const hashOf = async snap => hex(await crypto.subtle.digest("SHA-256", enc.encode(JSON.stringify(snap))));
  const hasRealData = snap => syncRecords(snap).real;

  // ── work that is not saved yet ──
  // Loading the synced copy reloads the page. Editors name their unsaved documents when asked; text
  // typed into other forms is followed here until a save made from that form.
  const typed = new Set();
  let acting = null;
  const OWN = "#sync-card, #view-notebooks, #view-programming, #view-engineering, #view-laboratory"; // these answer for themselves, or keep nothing
  const NOT_TEXT = "[type=search], [type=password], [type=checkbox], [type=radio], [type=file], [type=range]";
  document.addEventListener("input", e => {
    const field = e.target;
    if (field.matches?.("textarea, form input, dialog input") && !field.matches(NOT_TEXT) && !field.closest(OWN)) typed.add(field);
  }, true);
  for (const type of ["input", "change", "submit", "click", "keydown"]) document.addEventListener(type, e => {
    acting = e.target;
    setTimeout(() => { acting = null; }, 0);
  }, true);
  document.addEventListener("planner:store-change", () => {
    const area = acting?.closest?.("form, dialog, .card") || acting;
    for (const field of typed) if (area?.contains?.(field)) typed.delete(field);
  });
  function unsavedWork() {
    const unsaved = [];
    document.dispatchEvent(new CustomEvent("planner:unsaved-work", { detail: { unsaved } }));
    for (const field of typed) {
      if (!field.isConnected || !field.value.trim() || field.value === field.defaultValue) { typed.delete(field); continue; }
      const page = document.querySelector('nav [data-view="' + field.closest(".view")?.id.slice(5) + '"]')?.textContent.trim();
      const text = page ? "what you typed in " + page : "an open form";
      if (!unsaved.includes(text)) unsaved.push(text);
    }
    return unsaved;
  }

  async function applyAndReload(data, expected, vault) {
    const unsaved = unsavedWork();
    if (unsaved.length) { // the next sync tries again
      setMessage("Your account has newer data from another device. It will load once you save or close " + unsaved.join(" and ") + ".");
      return;
    }
    if (JSON.stringify(snapshot()) !== JSON.stringify(expected)) {
      conflict = { remoteRev: vault.rev, updatedAt: vault.updatedAt, firstTime: acct.rev === undefined };
      setMessage("");
      return;
    }
    applying = true;
    if (document.body) document.body.inert = true; // nothing typed from here on would survive the reload
    try {
      const portable = filtered(data);
      const localStudy = BSDStore.getItem("bsd_study_v1");
      const next = { ...portable };
      if (localStudy || next.bsd_study_v1) next.bsd_study_v1 = portableStudy(next.bsd_study_v1 || "{}", localStudy);
      await BSDStore.replaceSnapshot(next, SKIP);
      acct.rev = vault.rev;
      acct.hash = await hashOf(portable);
      acct.syncedAt = Date.now();
      await save();
      location.reload();
    } catch (err) {
      applying = false;
      if (document.body) document.body.inert = false;
      throw err;
    }
  }

  // ── server ──
  async function api(method, path, body, token) {
    const headers = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (token) headers.authorization = "Bearer " + token;
    let status, data;
    try {
      if (desktop) ({ status, data } = await desktop("planner_account_request", { method, path, body, token }));
      else {
        const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "omit", cache: "no-store" });
        status = res.status;
        data = await res.json().catch(error => { if (res.ok) throw error; return {}; }); // a reply cut off halfway is not an empty vault
      }
    } catch { throw Object.assign(new Error("Could not reach account sync. Check your connection and try again."), { offline: true }); }
    if (status === 401 && token && acct?.token === token) { await forget(); render(); }
    if (status < 200 || status >= 300) throw Object.assign(new Error(data?.error || "Server error (" + status + ")."), { status, data });
    return data;
  }

  // ── state ──
  // acct: { email, token, salt, kdf, rev, hash, syncedAt }  (rev/hash = last synced point on this browser)
  let acct = null, key = null, pendingEmail = "", conflict = null, busy = false, message = "", applying = false, timer = 0, waiting = false; // waiting: a change is not uploaded yet
  async function save() { await put("account", acct); }
  // One transaction: a key must never be stored beside another key's salt.
  const saveWithKey = () => idb("readwrite", s => { s.put(acct, "account"); return s.put(key, "key"); });
  let sessionKnown = false;
  function sessionChanged() {
    sessionKnown = true;
    document.dispatchEvent(new Event("planner:account-session"));
  }

  async function forget() {
    acct = null; key = null; conflict = null; sessionChanged();
    await del("account"); await del("key");
  }

  function accountFetch(path, token, signal) {
    return fetch(API + path, {
      headers: { authorization: "Bearer " + token },
      credentials: "omit", cache: "no-store", signal,
    });
  }

  window.PlannerAccount = Object.freeze({
    ready: () => sessionKnown,
    signedIn: () => Boolean(acct?.token),
    syncing: () => Boolean(acct?.token && key),
    async aiRequest(method, path = "", input) {
      const token = acct?.token;
      if (!token || !/^(?:\/(?:copy|claim|ack|apps\/[\w-]{16}))?$/.test(path)) throw new Error("Invalid AI request.");
      const result = await api(method, "/ai" + path, input, token);
      if (acct?.token !== token) throw new Error("The account changed.");
      return result;
    },
    async syncForAI() {
      const account = acct;
      if (!account || !key || conflict || applying || BSDStore.status?.().importing) return;
      if (!await syncNow() || account !== acct || !key || conflict || applying || waiting) return;
      return acct.rev;
    },
    hasData: () => hasRealData(snapshot()),
    async openCircuitLab() {
      const token = acct?.token;
      if (!token) throw new Error("Not signed in.");
      // The website answers this command in the browser.
      try { await window.__TAURI__.core.invoke("planner_circuit_lab", { token }); }
      catch (error) {
        if (error?.status === 401 && acct?.token === token) { await forget(); render(); }
        throw error;
      }
    },
    // Website-only pages: the signed-in address, and an account request that is null once signed out.
    webEmail: () => window.PLANNER_WEB ? acct?.email : undefined,
    async webRequest(method, path, input) {
      const token = acct?.token;
      if (!window.PLANNER_WEB || !token) return null;
      const result = await api(method, path, input, token);
      return acct?.token === token ? result : null;
    },
    async webAssistant(body) {
      const token = acct?.token;
      if (!window.PLANNER_WEB || !token) return null;
      const response = await fetch(API + "/assistant", {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(14000),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (acct?.token !== token) return null;
      if (!response.ok) throw Object.assign(new Error("Gemini is unavailable."), { status: response.status });
      return response.json();
    },
    async fetchBooks({ bookKey, signal } = {}) {
      const token = acct?.token;
      if (!token || signal?.aborted) return null;
      const active = () => acct?.token === token && !signal?.aborted;
      if (!desktop) {
        const path = bookKey === undefined ? "/books" : "/books/file?" + new URLSearchParams({ key: bookKey });
        const response = await accountFetch(path, token, signal);
        return active() ? response : null;
      }
      if (bookKey === undefined) {
        const { status, data } = await desktop("planner_account_request", { method: "GET", path: "/books", token });
        if (!active()) return null;
        return status === 200 ? Response.json(data) : new Response(null, { status });
      }
      try {
        const bytes = await desktop("planner_course_book", { bookKey, token });
        return active() ? new Response(bytes, { headers: { "content-type": "application/pdf" } }) : null;
      } catch (error) {
        if (!active()) return null;
        if ([401, 403, 429].includes(error?.status)) return new Response(null, { status: error.status });
        throw error;
      }
    },
    async fetchDriveFolders({ signal } = {}) {
      const token = acct?.token;
      if (!token) return null;
      if (desktop) {
        const { status, data } = await desktop("planner_account_request", { method: "GET", path: "/drive-folders", token });
        return !signal?.aborted && acct?.token === token && status === 200 ? data : null;
      }
      const response = await accountFetch("/drive-folders", token, signal);
      return response.ok && acct?.token === token ? response.json() : null;
    },
    async fetchLabSheets({ file, signal } = {}) {
      const token = acct?.token;
      if (!token || signal?.aborted) return null;
      const active = () => acct?.token === token && !signal?.aborted;
      const path = "/lab-sheets";
      if (desktop) {
        if (file) {
          const bytes = await desktop("planner_lab_sheet", { file, token });
          return active() ? new Uint8Array(bytes) : null;
        }
        const { status, data } = await desktop("planner_account_request", { method: "GET", path, token });
        return active() && status === 200 ? data : null;
      }
      const route = file ? path + "/file?" + new URLSearchParams({ file }) : path;
      const response = await accountFetch(route, token, signal);
      if (!response.ok || !active()) return null;
      const data = file ? new Uint8Array(await response.arrayBuffer()) : await response.json();
      return active() ? data : null;
    },
  });

  let runningSync;
  function syncNow() {
    // One tab at a time: two tabs uploading the same change would look like a conflict.
    if (!runningSync) runningSync = (navigator.locks ? navigator.locks.request("planner-sync", syncOnce) : syncOnce()).finally(() => { runningSync = null; });
    return runningSync;
  }
  // Another tab may have synced since: its synced point is the newer one.
  async function readSyncedPoint() {
    const stored = await get("account");
    if (!acct || stored?.token !== acct.token) throw new Error("Your account changed in another tab. Reload this page.");
    if (stored.salt !== acct.salt) key = (await get("key")) || null;
    if (acct) Object.assign(acct, stored);
  }
  async function syncOnce() {
    if (!acct?.token || !key || busy || applying || BSDStore.status?.().importing) return;
    if (BSDStore.status?.().problem === "blocked") return;
    busy = true; setMessage("Syncing…");
    try {
      await readSyncedPoint();
      if (!acct || !key) return setMessage(acct ? "Your sync passphrase was changed. Enter the new one." : "");
      const me = await api("GET", "/me", undefined, acct.token);
      const remote = me.vault;
      if (remote && remote.salt !== acct.salt) {
        key = null; await del("key"); acct.salt = remote.salt; acct.kdf = remote.kdf; await save();
        setMessage("Your sync passphrase was changed. Enter the new one.");
        return;
      }
      if (!remote && acct.rev !== undefined && acct.rev !== null) {
        key = null; await del("key"); acct.salt = null; acct.rev = undefined; await save();
        setMessage("Your synced copy was deleted on another device. Make a passphrase to sync this browser again.");
        return;
      }
      waiting = false; // this snapshot has every change so far; later ones set it again
      const snap = snapshot();
      const h = await hashOf(snap);
      const remoteRev = remote ? remote.rev : null;
      const firstTime = acct.rev === undefined;
      const remoteChanged = firstTime ? !!remote : remoteRev !== acct.rev;
      const localChanged = firstTime ? true : h !== acct.hash;
      if (!remoteChanged || !localChanged) conflict = null;
      if (!remoteChanged && !localChanged) return await done("Up to date.");
      if (!remoteChanged) return await upload(snap, h, remoteRev);
      if (!localChanged || (firstTime && !hasRealData(snap))) {
        const vault = await api("GET", "/vault", undefined, acct.token);
        const data = await open(key, acct.email, vault);
        if (await hashOf(filtered(data)) === h && JSON.stringify(snapshot()) === JSON.stringify(snap)) {
          acct.rev = vault.rev; acct.hash = h;
          return await done("Up to date.");
        }
        return await applyAndReload(data, snap, vault);
      }
      conflict = { remoteRev, updatedAt: remote.updatedAt, firstTime };
      setMessage("");
    } catch (err) {
      if (err.wrongKey) { key = null; await del("key"); setMessage("This browser's saved key no longer opens your synced data. Enter your passphrase again."); }
      else setMessage(err.message);
    } finally { busy = false; refresh(); }
  }
  async function done(text) { acct.syncedAt = Date.now(); await save(); setMessage(text); return true; }

  // The key and salt take effect here only once the server holds data sealed with them.
  async function push(snap, h, baseRev, salt, kdf, k) {
    const box = await seal(k, acct.email, snap);
    const r = await api("PUT", "/vault", { baseRev, salt, kdf, ...box }, acct.token);
    Object.assign(acct, { rev: r.rev, hash: h, salt, kdf, syncedAt: Date.now() });
    key = k;
    await saveWithKey();
  }
  async function upload(snap, h, baseRev) {
    try {
      await push(snap, h, baseRev, acct.salt, acct.kdf, key);
      setMessage("Synced.");
      return true;
    } catch (err) {
      waiting = true;
      if (err.status === 409) { setMessage("Another device synced first. Checking again…"); setTimeout(syncNow, 500); return; }
      throw err;
    }
  }

  function schedule() { waiting = true; clearTimeout(timer); timer = setTimeout(flush, DEBOUNCE_MS); }
  function flush() {
    if (!waiting) return;
    if (busy || applying || BSDStore.status?.().importing) schedule(); // the running sync may have missed this change
    else syncNow();
  }
  document.addEventListener("planner:store-change", e => { if (!SKIP.has(e.detail?.key) && acct && key) schedule(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow(); else flush(); });
  setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, POLL_MS);
  window.addEventListener("pagehide", flush);

  // ── "I'm human" check (Cloudflare Turnstile, only when the server has it set up) ──
  const DIGITS = 8;
  let config = null, human = null;
  async function serverConfig() {
    if (!config) config = api("GET", "/config").catch(error => {
      config = null;
      throw error;
    });
    return config;
  }
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error("The human check didn't load."));
      s.onerror = () => reject(new Error("The human check didn't load. Check your connection."));
      document.head.append(s);
    });
  }
  // Fills `box` with the widget when the server asks for it; remembers the token it gives.
  async function humanCheck(box) {
    human = null;
    const { turnstileSiteKey } = await serverConfig();
    if (!turnstileSiteKey || desktop) return;
    const ts = await loadTurnstile();
    human = { token: "", reset: () => {} };
    const id = ts.render(box, {
      sitekey: turnstileSiteKey, action: "send-code", theme: "auto",
      callback: t => { if (human) human.token = t; },
      "expired-callback": () => { if (human) human.token = ""; },
    });
    human.reset = () => { human.token = ""; ts.reset(id); };
  }

  // ── actions ──
  let lastEmail = "";
  async function sendCode(email) {
    email = email.trim().toLowerCase();
    if (!/^[a-z0-9._%+-]+@eee\.buet\.ac\.bd$/.test(email)) throw new Error("Use your BUET EEE email, like id@eee.buet.ac.bd.");
    lastEmail = email;
    if (desktop && (await serverConfig()).turnstileSiteKey) {
      await desktop("planner_account_challenge", { email });
      pendingEmail = email;
      setMessage("Send the code from the verification window, then enter the emailed code here.");
      return;
    }
    if (human && !human.token) throw new Error("Tick the \"I'm human\" box first.");
    try { await api("POST", "/auth/start", human ? { email, turnstile: human.token } : { email }); }
    finally { human?.reset(); }
    pendingEmail = email;
    setMessage("Code sent to " + email + ". Check Inbox and Junk." + (handoff ? " Type it in the Windows app." : ""));
  }
  // Keep the #send-code page for older Windows builds.
  const handoff = !desktop && location.hash === "#send-code";

  async function verify(code) {
    const device = (navigator.userAgentData?.platform || navigator.platform || "browser").slice(0, 40);
    const r = await api("POST", "/auth/verify", { email: pendingEmail, code, device });
    acct = { email: r.email, token: r.token, salt: r.vault?.salt || null, kdf: r.vault?.kdf || null };
    sessionChanged();
    pendingEmail = ""; await save();
    setMessage(r.vault ? "Signed in. Enter your sync passphrase to open your synced planner." : "Signed in. Make a sync passphrase to turn on encrypted sync.");
  }

  async function unlock(passphrase) {
    const vault = await api("GET", "/vault", undefined, acct.token);
    const k = await deriveKey(passphrase, vault.salt, vault.kdf);
    await open(k, acct.email, vault); // throws "Wrong passphrase."
    key = k; acct.salt = vault.salt; acct.kdf = vault.kdf; await save(); await put("key", key);
    setMessage("");
    await syncNow();
  }

  async function create(passphrase, baseRev = acct.rev ?? null) {
    if (busy || applying) throw new Error("Sync is still running. Try again in a moment.");
    busy = true;
    try {
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const kdf = { name: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS };
      const k = await deriveKey(passphrase, salt, kdf);
      const snap = snapshot();
      await push(snap, await hashOf(snap), baseRev, salt, kdf, k);
      setMessage("Synced.");
    } catch (err) {
      if (err.status !== 409) throw err;
      if (!acct.salt) {
        // Another device, or an earlier try whose reply was lost, already made a synced copy.
        const { vault } = await api("GET", "/me", undefined, acct.token);
        if (vault) {
          acct.salt = vault.salt; acct.kdf = vault.kdf; await save();
          throw new Error("Your account already has a synced copy. Enter its passphrase.");
        }
      }
      throw new Error("Another device synced first, so the new passphrase was not saved. Try again.");
    } finally { busy = false; }
  }

  async function changePassphrase(passphrase) {
    await syncNow();
    if (!key) throw new Error(message);
    if (conflict) throw new Error("Sync first, then change the passphrase.");
    await create(passphrase);
    setMessage("Passphrase changed. Other devices will ask for the new one.");
  }

  // Replaces the server copy in one write, so a dropped connection leaves the old one there.
  async function startOver(passphrase) {
    const { vault } = await api("GET", "/me", undefined, acct.token);
    await create(passphrase, vault ? vault.rev : null);
    setMessage("Synced data replaced with this browser's planner, under the new passphrase.");
  }

  async function resolve(useRemote) {
    const c = conflict;
    if (!c || busy || applying || BSDStore.status?.().importing) return;
    const snap = snapshot();
    busy = true;
    try {
      if (useRemote) {
        const vault = await api("GET", "/vault", undefined, acct.token);
        if (vault.rev !== c.remoteRev) {
          conflict = { ...c, remoteRev: vault.rev, updatedAt: vault.updatedAt };
          setMessage("The synced copy changed. Review your choice again.");
          return;
        }
        const data = await open(key, acct.email, vault);
        await applyAndReload(data, snap, vault);
      } else {
        conflict = null;
        await upload(snap, await hashOf(snap), c.remoteRev);
      }
    } finally { busy = false; refresh(); }

  }

  async function signOut(everywhere) {
    try { await api("POST", everywhere ? "/auth/logout-all" : "/auth/logout", {}, acct.token); } catch {}
    await forget();
    setMessage(everywhere ? "Signed out on every device. This browser keeps its planner data." : "Signed out. This browser keeps its planner data.");
  }

  async function deleteAccount() {
    await api("DELETE", "/account", undefined, acct.token);
    await forget();
    setMessage("Account and synced data deleted. This browser keeps its planner data.");
  }

  // ── UI: a card at the top of Settings ──
  let card = null;
  function setMessage(text) { message = text; const m = card?.querySelector("#sync-status"); if (m) m.textContent = text; }
  const h = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === "class") n.className = v; else if (k in n) n[k] = v; else n.setAttribute(k, v); } n.append(...kids.filter(Boolean)); return n; };
  const btn = (text, onclick) => h("button", { type: "button", class: "planner-button", textContent: text, onclick });
  const field = (label, input) => h("label", {}, h("span", { textContent: label }), input);
  function run(fn) {
    return async (...args) => {
      card.querySelectorAll("button,input").forEach(b => (b.disabled = true));
      try { await fn(...args); } catch (err) { setMessage(err.message); }
      finally { render(); }
    };
  }
  function form(onsubmit, ...kids) {
    const f = h("form", { class: "planner-actions" }, ...kids);
    f.addEventListener("submit", e => { e.preventDefault(); onsubmit(f); });
    return f;
  }
  const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : new Date(ms).toLocaleDateString(); };

  function passphraseForm(kind) {
    const p1 = h("input", { type: "password", autocomplete: "new-password", minLength: MIN_PASSPHRASE, required: true });
    const p2 = h("input", { type: "password", autocomplete: "new-password", required: true });
    return form(run(async () => {
      if (p1.value.length < MIN_PASSPHRASE) throw new Error("Use at least " + MIN_PASSPHRASE + " characters. A short sentence works well.");
      if (p1.value !== p2.value) throw new Error("The two passphrases don't match.");
      if (kind === "change") await changePassphrase(p1.value);
      else if (kind === "reset") {
        if (!confirm("This replaces your synced data with this browser's planner, under the new passphrase. Other devices keep their own copies. Continue?")) return;
        await startOver(p1.value);
      } else await create(p1.value);
    }), field(kind === "create" ? "New sync passphrase" : "New passphrase", p1), field("Type it again", p2),
      h("button", { type: "submit", class: "planner-button", textContent: kind === "create" ? "Turn on sync" : kind === "reset" ? "Start over" : "Change passphrase" }));
  }

  // After background syncs, redraw the card only if its state changed, so typing isn't lost.
  let shown = "";
  const viewOf = () => [!!acct, !!key, !!conflict, pendingEmail, !!acct?.salt].join("|");
  function refresh() {
    if (!card) return;
    if (viewOf() !== shown) return render();
    if (acct && key && !handoff) card.querySelector("#sync-hint").textContent = readyHint();
    card.querySelector("#sync-status").textContent = message;
    hints();
  }
  const localCopy = desktop ? "this PC" : "this browser";
  const readyHint = () => "Signed in as " + acct.email + ". Encrypted sync is on" + (acct.syncedAt ? "; last synced " + ago(acct.syncedAt) : "") + ".";

  function render() {
    if (!card) return;
    if (shown !== viewOf()) document.dispatchEvent(new Event("planner:sync-state"));
    shown = viewOf();
    const body = card.querySelector("#sync-body");
    body.replaceChildren();
    const hint = card.querySelector("#sync-hint");
    if (!acct || handoff) {
      hint.textContent = handoff ? "Send a sign-in code for the Windows app with your BUET EEE email."
        : "Sign in with your BUET EEE email to sync your planner across devices. It is encrypted with a passphrase only you know, so nobody else, not even the planner's server, can read it.";
      if (!pendingEmail) {
        const email = h("input", { type: "email", autocomplete: "email", placeholder: "id@eee.buet.ac.bd", required: true, spellcheck: false, value: lastEmail });
        const check = h("div", { class: "sync-human" });
        const send = h("button", { type: "submit", class: "planner-button", textContent: "Send code" });
        body.append(form(run(() => sendCode(email.value)), field("BUET EEE email", email), check, send));
        if (desktop) {
          serverConfig().then(cfg => {
            if (cfg.turnstileSiteKey) send.textContent = "Verify and send code";
          }).catch(() => {});
        } else {
          humanCheck(check).catch(err => setMessage(err.message));
        }
      } else {
        const code = h("input", { inputMode: "numeric", autocomplete: "one-time-code", pattern: "\\d{" + DIGITS + "}", maxLength: DIGITS, required: true, placeholder: "e.g. 12345678" });
        if (!acct) {
          body.append(form(run(() => verify(code.value)), field(DIGITS + "-digit code", code), h("button", { type: "submit", class: "planner-button", textContent: "Sign in" })));
          setTimeout(() => code.focus(), 0);
        }
        body.append(h("div", { class: "planner-actions" }, btn("Send a new code", run(async () => {
          // With the human check on (website), a new code needs a fresh tick: back to the form.
          if (!desktop && (await serverConfig()).turnstileSiteKey) { lastEmail = pendingEmail; pendingEmail = ""; render(); return; }
          await sendCode(pendingEmail);
        })), btn("Use another email", () => { lastEmail = pendingEmail = ""; setMessage(""); render(); })));
      }
    } else if (!key) {
      hint.textContent = "Signed in as " + acct.email + ".";
      if (acct.salt) {
        const pass = h("input", { type: "password", autocomplete: "current-password", required: true });
        body.append(form(run(() => unlock(pass.value)), field("Sync passphrase", pass), h("button", { type: "submit", class: "planner-button", textContent: "Open synced planner" })));
        const forgot = h("details", {}, h("summary", { textContent: "Forgot the passphrase?" }),
          h("p", { class: "cgpa-hint", textContent: "Nobody can recover it, because only you ever had it. You can start over: your synced copy is replaced with this browser's planner under a new passphrase." }),
          passphraseForm("reset"));
        body.append(forgot);
      } else {
        body.append(h("p", { class: "cgpa-hint", textContent: "Make a passphrase you will remember. Your planner is encrypted with it before it leaves this browser. If you forget it, the synced copy can't be opened by anyone, including you; your data on each device stays." }),
          passphraseForm("create"));
      }
      body.append(h("div", { class: "planner-actions" }, btn("Sign out", run(() => signOut(false)))));
    } else {
      hint.textContent = readyHint();
      if (conflict) {
        body.append(h("p", { textContent: conflict.firstTime
          ? "This browser already has planner data, and so does your account. Which copy should both keep?"
          : "This browser and another device both changed the planner since the last sync. Which copy should both keep?" }),
          h("div", { class: "planner-actions" },
            btn("Use the synced copy", run(async () => { if (confirm("Replace this browser's planner with the synced copy?")) await resolve(true); })),
            btn("Keep this browser's copy", run(async () => { if (confirm("Replace the synced copy with this browser's planner?")) await resolve(false); })),
            btn("Export JSON first", () => document.getElementById("export-btn")?.click())));
      } else {
        body.append(h("div", { class: "planner-actions" }, btn("Sync now", run(syncNow)), btn("Sign out", run(() => signOut(false)))));
      }
      body.append(h("details", {}, h("summary", { textContent: "More" }),
        h("p", { class: "cgpa-hint", textContent: "Change the passphrase:" }), passphraseForm("change"),
        h("div", { class: "planner-actions" },
          btn("Sign out on every device", run(() => signOut(true))),
          btn("Delete my account", run(async () => { if (confirm("Delete your account and the synced copy? Planner data on each device stays.")) await deleteAccount(); })))));
    }
    card.querySelector("#sync-status").textContent = message;
    hints();
  }

  // platform.js says data stays in this browser; with sync on that's no longer the whole story.
  function hints() {
    const on = !!(acct && key);
    const backup = document.getElementById("backup-hint");
    const fact = document.getElementById("settings-fact");
    if (fact) fact.textContent = on ? "Sync is on." : "Saved " + (desktop ? "on this PC." : "in this browser.");
    if (backup) backup.textContent = on
      ? "Encrypted sync keeps your planner, Study data and saved PSpice 9.2, Numeric Lab and C/C++ files in your account too. A JSON backup is still a good extra copy (tutor API keys are never in it); Import restores it here or in the Windows app."
      : "Your planner is saved on " + localCopy + ". Sign in above to sync it, or export a JSON backup.";
  }

  function mount() {
    const grid = document.querySelector("#settings .settings-grid") || document.querySelector(".settings-grid");
    if (!grid) return;
    card = h("section", { class: "card", id: "sync-card", "aria-labelledby": "sync-heading" },
      h("h3", { id: "sync-heading", textContent: "Account and sync" }),
      h("p", { class: "cgpa-hint", id: "sync-hint" }),
      h("div", { id: "sync-body" }),
      h("p", { class: "cgpa-hint", id: "sync-status", role: "status" }));
    grid.prepend(card);
    render();
    if (handoff) {
      document.querySelector('[data-view="settings"]')?.click();
      setMessage("Send your sign-in code from here, then type it in the Windows app.");
      card.scrollIntoView({ block: "start" });
    }
  }

  (async () => {
    try { acct = (await get("account")) || null; key = acct ? (await get("key")) || null : null; } catch (err) { message = err.message; }
    // Older versions could keep a key whose first upload failed. Ask for a passphrase again.
    if (key && !acct.salt) { key = null; await del("key").catch(() => {}); }
    sessionChanged();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
    if (acct && key) syncNow();
  })();

  // For tests.
  window.__PlannerSync = { snapshot, hashOf, seal, open, deriveKey, unsavedWork };
})();
