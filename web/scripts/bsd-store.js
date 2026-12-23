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
    ["planner:circuit-lab", "bsd_circuit_lab_v1", "schematics", "id", 100, 2 * 1024 * 1024],
    ["planner:numlab", "bsd_numlab_v1", "scripts", "name", 200, Infinity],
    ["planner:cpp-lab", "bsd_cpp_lab_v1", "programs", "name", 200, Infinity],
  ];
  const adopted = []; // old copies to delete once the data file holds the new ones

  function mergeLab(current, old, list, id, maxItems, maxChars) {
    const into = JSON.parse(current), from = JSON.parse(old);
    const has = item => into[list].some(other => other[id] === item[id]);
    for (const item of from[list]) {
      if (into[list].some(other => JSON.stringify(other) === JSON.stringify(item))) continue;
      const copy = { ...item };
      for (let n = 1; has(copy); n++) {
        copy.name = item.name.slice(0, 80) + " (this device" + (n > 1 ? " " + n : "") + ")";
        if (id === "id") copy.id = item.id.slice(0, 60) + "-device-" + n;
      }
      into[list].push(copy);
    }
    const text = JSON.stringify(into);
    if (into[list].length > maxItems || text.length > maxChars) throw new Error("The combined lab library is too large.");
    return text;
  }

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
        ls.removeItem(oldKey);
        try { ls.setItem(key, value); } catch { ls.setItem(oldKey, old); continue; }
      }
      data.set(key, value);
      rev++;
      if (fileMode) { mirror(key, value); adopted.push(oldKey); dirty = true; }
      else try { ls.setItem(REV_KEY, String(rev)); } catch {}
    }
  }
  adoptLabs();
  // Lab libraries are re-read before each save, so another tab's files must show up here.
  if (!fileMode) window.addEventListener("storage", event => {
    if (!LABS.some(lab => lab[1] === event.key)) return;
    if (event.newValue === null) data.delete(event.key); else data.set(event.key, event.newValue);
  });

  // One-line notice for the status bar; empty when the load was routine.
  function bootNotice() {
    if (!boot) return "";
    if (boot.status === "error") return "Planner data is not being saved to a file: " + boot.message;
    if (boot.status !== "recovered" && boot.status !== "corrupt") return "";
    const head = "Your data file was damaged and was kept as " + boot.aside + ". ";
    if (source === "backup") return head + "Restored from " + boot.source + ".";
    if (data.size) return head + "Restored from the app's internal copy, which had your latest changes.";
    return head + "No readable copy was found, so the planner started empty. Use Import to restore a backup.";
  }
  const notice = bootNotice();

  function mirror(key, value) {
    if (!ls || !mirrorOk) return;
    try {
      if (value === null) ls.removeItem(key); else ls.setItem(key, value);
      ls.setItem(REV_KEY, String(rev));
    } catch {
      // A partial mirror must never look newer than the file.
      mirrorOk = false;
      try { ls.removeItem(REV_KEY); } catch {}
    }
  }

  // Without a data file, localStorage is the only copy: a write lands there or fails.
  function writeLocal(key, value) {
    if (!ls) return;
    const before = ls.getItem(key);
    try {
      if (value === null) ls.removeItem(key); else ls.setItem(key, value);
      ls.setItem(REV_KEY, String(rev + 1));
    } catch (error) {
      try { if (before === null) ls.removeItem(key); else ls.setItem(key, before); } catch {}
      const full = error?.name === "QuotaExceededError" || error?.name === "NS_ERROR_DOM_QUOTA_REACHED";
      report(full ? "this browser's storage is full. The last change was not saved." : String(error?.message || error));
      throw error;
    }
  }

  function mirrorAll() {
    if (!ls) return;
    for (const [key, value] of data) mirror(key, value);
  }

  let saving = false, retryTimer = 0, inFlight;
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
    if (!fileMode || !dirty) return;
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

  function write(key, value) {
    key = String(key);
    if (value !== null) value = String(value);
    if (value === null ? !data.has(key) : data.get(key) === value) return;
    if (!fileMode) writeLocal(key, value); // throws before anything changes in memory
    if (value === null) data.delete(key); else data.set(key, value);
    rev++;
    if (fileMode) mirror(key, value);
    dirty = true;
    persist();
    // Account sync (website) listens for this to upload changes.
    try { document.dispatchEvent(new CustomEvent("planner:store-change", { detail: { key } })); } catch {}
  }

  async function replaceSnapshot(next, preserve) {
    const before = data, beforeRev = rev;
    const replacement = new Map([...before].filter(([key]) => preserve.has(key)));
    for (const [key, value] of Object.entries(next)) {
      if (key.startsWith("bsd_") && key !== REV_KEY && !preserve.has(key) && typeof value === "string") replacement.set(key, value);
    }
    data = replacement;
    rev++;
    if (!fileMode) {
      if (!ls) { data = before; rev = beforeRev; throw new Error("Local planner storage is unavailable."); }
      // Clear every changed value before writing, so the swap needs no room for both copies.
      const swap = (from, to) => {
        for (const key of from.keys()) if (ls.getItem(key) !== (to.get(key) ?? null)) ls.removeItem(key);
        for (const [key, value] of to) if (ls.getItem(key) !== value) ls.setItem(key, value);
        ls.setItem(REV_KEY, String(rev));
      };
      try { swap(before, replacement); } catch (error) {
        data = before; rev = beforeRev;
        swap(replacement, before);
        throw error;
      }
      return;
    }
    dirty = true;
    // Drain the same serialized queue used by ordinary planner saves.
    while (dirty || saving) {
      if (await persist() === false) {
        if (data === replacement && rev === beforeRev + 1) { data = before; rev++; }
        throw new Error("The synced copy could not be saved on this PC.");
      }
    }
    for (const key of before.keys()) if (!data.has(key)) mirror(key, null);
    mirrorAll();
  }

  window.BSDStore = Object.freeze({
    getItem: key => (data.has(String(key)) ? data.get(String(key)) : null),
    setItem: (key, value) => write(key, value),
    removeItem: key => write(key, null),
    snapshot: () => Object.fromEntries(data),
    replaceSnapshot,
    status: () => ({ fileMode, boot: boot?.status || "none", source, notice, rev, pending: dirty || saving }),
    notice: () => notice
  });

  if (notice) console.warn(notice);
  persist();
})();
