/* BSDStore: planner storage backed by a JSON file the Rust shell keeps in the
   app data folder (with rotating backups). Same sync API as localStorage.
   Every write is mirrored to localStorage, which is the fallback in the
   browser preview and lets an older app version still read the data. */
(function () {
  "use strict";

  const REV_KEY = "bsd_store_rev"; // localStorage-only marker, never saved to the file
  const boot = window.__BSD_STORE_BOOT__;
  const invoke = window.__TAURI__?.core?.invoke;
  const ls = (() => { try { return window.localStorage; } catch { return null; } })();

  function readLocal() {
    const out = new Map();
    if (!ls) return out;
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      if (key && key.startsWith("bsd_") && key !== REV_KEY) out.set(key, ls.getItem(key));
    }
    return out;
  }

  const lsRev = Number(ls?.getItem(REV_KEY)) || 0;
  const fileMode = Boolean(invoke && boot && boot.status !== "error");
  let data, rev, dirty = false, migrate = false, mirrorOk = true, source;

  if (fileMode && (boot.status === "ok" || boot.status === "recovered") && lsRev <= boot.rev) {
    data = new Map(Object.entries(boot.data));
    rev = boot.rev;
    source = boot.status === "ok" ? "file" : "backup";
    dirty = boot.status === "recovered"; // rewrite the main file from the good copy
    mirrorAll();
  } else {
    // No usable file yet (first run: migrate), or localStorage holds newer edits
    // (page reload, or the app closed before the last save finished).
    data = readLocal();
    rev = lsRev;
    source = "local";
    dirty = fileMode;
    migrate = fileMode && boot.status !== "ok" && boot.status !== "recovered";
  }

  // Circuit Lab, NumLab and C++ files used to sit outside the planner data, so sync and the daily
  // backup missed them. Move them in once. If a synced library is already here, keep both.
  const LABS = [
    ["planner:circuit-lab", "bsd_circuit_lab_v1", "schematics", "id"],
    ["planner:numlab", "bsd_numlab_v1", "scripts", "name"],
    ["planner:cpp-lab", "bsd_cpp_lab_v1", "programs", "name"],
  ];
  const adopted = []; // old copies to delete once the data file holds the new ones

  function mergeLab(current, old, list, id) {
    const into = JSON.parse(current), from = JSON.parse(old);
    if (!Array.isArray(into[list]) || !Array.isArray(from[list])) throw new Error("Unreadable lab library.");
    const plan = input => {
      const result = window.PlannerBlood.ask("lab_merge", "merge", { list, ...input });
      if (!result) throw new Error("Could not check lab library.");
      return result;
    };
    const keys = into[list].map(item => item[id]);
    const bodies = new Set(into[list].map(item => JSON.stringify(item)));
    for (const item of from[list]) {
      const action = plan({ keys, id:item.id, name:item.name, duplicate:bodies.has(JSON.stringify(item)) });
      if (action.skip) continue;
      const copy = { ...item, ...action };
      into[list].push(copy);
      bodies.add(JSON.stringify(copy));
      keys.push(copy[id]);
    }
    const text = JSON.stringify(into);
    plan({ count:keys.length, length:text.length });
    return text;
  }

  let blocked = !fileMode && !ls;
  const isFull = error => error?.name === "QuotaExceededError" || error?.name === "NS_ERROR_DOM_QUOTA_REACHED";

  function adoptLabs() {
    for (const [oldKey, key, ...shape] of LABS) {
      const old = ls?.getItem(oldKey) ?? null;
      if (old === null) continue;
      let value;
      try {
        value = data.has(key) ? mergeLab(data.get(key), old, ...shape) : JSON.stringify(JSON.parse(old));
      } catch (error) { console.warn("Kept " + oldKey + " as it was: " + error.message); continue; }
      if (!fileMode) {
        // Remove first: a nearly full browser cannot hold both copies.
        try { ls.setItem(oldKey, old); } catch (error) {
          if (!isFull(error)) blocked = true;
          continue;
        }
        ls.removeItem(oldKey);
        try { ls.setItem(key, value); } catch { ls.setItem(oldKey, old); continue; }
      }
      data.set(key, value);
      rev++;
      if (fileMode) { mirror([[key, value]]); adopted.push(oldKey); dirty = true; }
      else try { ls.setItem(REV_KEY, String(rev)); } catch {}
    }
  }

  adoptLabs();

  // Website: another tab writes to the same localStorage. Its values are taken over here, but the page
  // still shows and holds the older record, so this tab may not save that record again until it reloads.
  const REREAD = new Set([...LABS.map(lab => lab[1]), "bsd_ai_log_v1", // read again right before each save
    "bsd_active_sem_v1", "bsd_appearance_v1", "bsd_welcome_seen_v1", "bsd_planner_reminders_sent_v1", "bsd_widget_feed_v1"]); // the last tab may win
  const outdated = new Set();
  const stateChanged = () => document.dispatchEvent(new CustomEvent("planner:storage-state"));
  function takeOver(key, value = ls.getItem(key)) {
    if (value === (data.get(key) ?? null)) return;
    if (value === null) data.delete(key); else data.set(key, value);
    if (REREAD.has(key)) return;
    outdated.add(key);
    stateChanged();
  }
  function takeOverAll() {
    if (fileMode || !ls) return;
    for (const key of new Set([...data.keys(), ...readLocal().keys()])) takeOver(key);
  }
  if (!fileMode && ls) window.addEventListener("storage", event => {
    if (event.key === null) takeOverAll();
    else if (event.key.startsWith("bsd_") && event.key !== REV_KEY) takeOver(event.key);
  });

  // One-line notice for the status bar; empty when the load was routine.
  function bootNotice() {
    if (!boot) return "";
    if (boot.status === "error") return "Planner data is not being saved to a file: " + boot.message;
    if (boot.status !== "recovered" && boot.status !== "corrupt") return "";
    const head = boot.aside ? "Your data file was damaged and was kept as " + boot.aside + ". " : "Your data file was missing. ";
    if (source === "backup") return head + "Restored from " + boot.source + ".";
    if (data.size) return head + "Restored from the app's internal copy, which had your latest changes.";
    return head + "No readable copy was found, so the planner started empty. Use Import to restore a backup.";
  }
  const notice = bootNotice();

  function mirror(entries) {
    if (!ls || !mirrorOk) return;
    try {
      // Even the previous marker may be ahead of an in-flight file save.
      if (entries.size > 1) ls.removeItem(REV_KEY);
      for (const [key, value] of entries) {
        if (value === null) ls.removeItem(key); else ls.setItem(key, value);
      }
      ls.setItem(REV_KEY, String(rev));
    } catch {
      // A partial mirror must never look newer than the file.
      mirrorOk = false;
      try { ls.removeItem(REV_KEY); } catch {}
    }
  }

  // Without a data file, localStorage is the only copy: a write lands there or fails.
  function storageError(error) {
    const full = isFull(error);
    if (!full) { blocked = true; stateChanged(); }
    report(full ? "this browser's storage is full. The last change was not saved." : String(error?.message || error));
    throw error;
  }
  function writeLocal(changes) {
    // Check every key before writing any. A storage event may still be on its way.
    for (const [key, value] of changes) {
      let before;
      try {
        if (!ls) throw new Error("this browser is blocking storage for this site.");
        before = ls.getItem(key);
      } catch (error) { storageError(error); }
      takeOver(key, before);
      if (outdated.has(key)) {
        const error = new Error("the planner changed in another tab. Reload this page, then make the change again.");
        report(error.message);
        throw error;
      }
      if (!blocked && before === value) changes.delete(key);
    }
    const applied = [];
    try {
      for (const [key, value] of changes) {
        if (value === null) {
          if (data.has(key)) ls.setItem(key, data.get(key)); // check access before deleting
          ls.removeItem(key);
        } else ls.setItem(key, value);
        applied.push(key);
      }
      if (applied.length) ls.setItem(REV_KEY, String(rev + 1));
    } catch (error) {
      for (const key of applied.reverse()) {
        try { if (data.has(key)) ls.setItem(key, data.get(key)); else ls.removeItem(key); } catch {}
      }
      storageError(error);
    }
  }

  // Makes the mirror match the data exactly. A leftover key would look like a real record as soon as
  // the mirror is newer than the file, and bring a deleted record back.
  function mirrorAll() {
    if (!ls) return;
    const entries = new Map();
    for (const key of readLocal().keys()) if (!data.has(key)) entries.set(key, null);
    for (const [key, value] of data) entries.set(key, value);
    mirror(entries);
  }

  let saving = false, retryTimer = 0, inFlight;
  // Set while an import or a synced copy goes into a data file: { before, keys, committing, later }.
  // Nothing reaches the file until commit, nor the mirror until the file has it, so stopping midway
  // leaves the old planner. Anything else written while the file is saving waits in `later`.
  let held = null;
  let frozen = false;
  function report(message) {
    const text = "Could not save planner data: " + message;
    console.error(text);
    const show = () => {
      const status = document.getElementById("status");
      if (status) status.textContent = text;
    };
    show();
    // Again after the current handler, which may go on to set its own "saved" status.
    setTimeout(show, 0);
    document.dispatchEvent(new CustomEvent("planner:storage-error", { detail: text }));
  }

  function persist() {
    if (saving) return inFlight;
    if (!fileMode || !dirty || (held && !held.committing)) return;
    saving = true;
    dirty = false;
    const wasMigrate = migrate;
    let failed = false;
    inFlight = invoke("storage_save", { data: Object.fromEntries(data), rev, migrate: wasMigrate })
      .then(() => {
        if (wasMigrate) migrate = false;
        for (const key of adopted.splice(0)) ls.removeItem(key);
        return true;
      })
      .catch(error => {
        failed = true;
        dirty = true;
        report(String(error?.message || error));
        return false;
      })
      .finally(() => {
        saving = false;
        clearTimeout(retryTimer);
        if (failed) retryTimer = setTimeout(persist, 10000);
        else persist();
      });
    return inFlight;
  }

  const put = (key, value) => { if (value === null) data.delete(key); else data.set(key, value); };
  // Stage one synchronous edit before publishing any of its keys.
  let staged = null;
  function group(run) {
    if (staged) return run();
    const changes = staged = new Map();
    try { run(); } finally { staged = null; }
    if (!fileMode) writeLocal(changes);
    if (!changes.size) return;
    if (held?.committing) {
      for (const [key, value] of changes) held.later.set(key, value);
      if (changes.size > 1) (held.groups ??= []).push([...changes.keys()]);
      return;
    }
    for (const [key, value] of changes) {
      put(key, value);
      held?.keys.add(key);
    }
    rev++;
    dirty = fileMode;
    if (held) return;
    if (fileMode) mirror(changes);
    persist();
    for (const key of changes.keys()) announce(key);
  }

  function getItem(key) {
    if (staged?.has(key)) return staged.get(key);
    if (held?.later.has(key)) return held.later.get(key);
    if (!fileMode && ls && REREAD.has(key)) try { takeOver(key); } catch {} // a save reports it
    return data.has(key) ? data.get(key) : null;
  }

  function write(key, value) {
    key = String(key);
    if (value !== null) value = String(value);
    if (fileMode && getItem(key) === value) return;
    if (frozen) { report("close and reopen the app first."); throw new Error("The planner must be reopened."); }
    if (staged) staged.set(key, value);
    else group(() => staged.set(key, value));
  }

  // Account sync (website) listens for this to upload changes.
  function announce(key) {
    try { document.dispatchEvent(new CustomEvent("planner:store-change", { detail: { key } })); } catch {}
  }

  // An import with a data file: begin, write as usual, then commit or rollback.
  function begin() {
    if (!fileMode) throw new Error("There is no data file to save to.");
    if (held) throw new Error("Another import is still being saved.");
    held = { before: new Map(data), keys: new Set(), committing: false, later: new Map() };
  }

  // Resolves once the file holds the import. If it cannot be saved, the old planner is put back first,
  // with the edits made meanwhile. `lost` says that one of those was made to imported data.
  async function commit() {
    held.committing = true;
    while (dirty || saving) {
      if (await persist() === false) {
        const lost = [...held.later.keys()].some(key => held.keys.has(key));
        const reload = rollback();
        throw Object.assign(new Error("The planner could not be saved on this PC."), { rolledBack: true, reload, lost });
      }
    }
    const { keys, later } = held;
    held = null;
    if (later.size) { rev++; dirty = true; }
    for (const [key, value] of later) { put(key, value); keys.add(key); }
    mirrorAll();
    persist();
    for (const key of keys) announce(key);
  }

  // Returns false when a reload would not show the old planner, because only the data file has it.
  function rollback() {
    const { before, keys, later } = held;
    // An edit spanning an imported key must roll back as a whole.
    for (const group of held.groups || []) {
      if (group.some(key => keys.has(key))) for (const key of group) keys.add(key);
    }
    data = before;
    held = null;
    // An edit to something the import had replaced belongs to the import, so it goes with it.
    for (const [key, value] of later) if (!keys.has(key)) put(key, value);
    rev++; // newer than anything the import may have written
    dirty = true;
    mirrorAll();
    persist();
    frozen = !mirrorOk;
    return mirrorOk;
  }

  async function replaceSnapshot(next, preserve) {
    if (held) throw new Error("An import is still being saved.");
    takeOverAll();
    if (outdated.size) throw new Error("Reload this page before loading a synced copy.");
    if (!fileMode) {
      // The swap clears records first. Check access before removing anything.
      try {
        if (!ls) throw new Error("this browser is blocking storage for this site.");
        const first = data.keys().next().value;
        if (first) ls.setItem(first, data.get(first));
      } catch (error) { storageError(error); }
    }
    const before = data, beforeRev = rev;
    const replacement = new Map([...before].filter(([key]) => preserve.has(key)));
    for (const [key, value] of Object.entries(next)) {
      if (key.startsWith("bsd_") && key !== REV_KEY && !preserve.has(key) && typeof value === "string") replacement.set(key, value);
    }
    data = replacement;
    rev++;
    if (!fileMode) {
      // Clear every changed value before writing, so the swap needs no room for both copies.
      const swap = (from, to) => {
        for (const key of from.keys()) if (ls.getItem(key) !== (to.get(key) ?? null)) ls.removeItem(key);
        for (const [key, value] of to) if (ls.getItem(key) !== value) ls.setItem(key, value);
        ls.setItem(REV_KEY, String(rev));
      };
      try { swap(before, replacement); } catch (error) {
        data = before; rev = beforeRev;
        try { swap(replacement, before); } catch (restoreError) { storageError(restoreError); }
        storageError(error);
      }
      return;
    }
    dirty = true;
    held = { before, keys: new Set(), committing: true, later: new Map() };
    // Drain the same serialized queue used by ordinary planner saves.
    let saved = true;
    while (saved && (dirty || saving)) saved = await persist() !== false;
    const { later } = held;
    held = null;
    // An edit made meanwhile started from the old planner, so that planner comes back with the edit in
    // it. The next sync then sees changes on both sides and asks, instead of one silently winning.
    const edited = [...later.keys()].some(key => !preserve.has(key));
    if (!saved || edited) data = before;
    for (const [key, value] of later) put(key, value);
    if (!saved || later.size) { rev++; dirty = true; }
    mirrorAll();
    persist();
    for (const key of later.keys()) announce(key);
    if (!saved) throw new Error("The synced copy could not be saved on this PC.");
    if (edited) throw new Error("The planner changed while the synced copy was loading. Sync again.");
  }

  window.BSDStore = Object.freeze({
    getItem: key => getItem(String(key)),
    setItem: (key, value) => write(key, value),
    removeItem: key => write(key, null),
    snapshot: () => { takeOverAll(); return Object.fromEntries(data); },
    replaceSnapshot, begin, commit, rollback, group,
    // `mirrored`: even if the file cannot be written, the next start finds the latest changes in localStorage.
    status: () => ({ fileMode, boot: boot?.status || "none", source, notice, rev,
      problem: blocked ? "blocked" : outdated.size ? "outdated" : "", importing: Boolean(held),
      pending: dirty || saving || Boolean(held), mirrored: Boolean(ls && mirrorOk && !held) }),
    notice: () => notice
  });

  if (notice) console.warn(notice);
  persist();
})();
