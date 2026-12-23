/* Circuit Lab is for signed-in BUET EEE accounts. The app has no copy of it: the account server sends it after sign-in. */
(function () {
  "use strict";
  const storageKey = "bsd_circuit_lab_v1", storeLimit = 2 * 1024 * 1024;

  // Backups must keep saved circuits while the lab is locked. The lab replaces this with full validation once loaded.
  function validateBackup(data) {
    if (!data || !Array.isArray(data.schematics) || data.schematics.length > 100 ||
        JSON.stringify(data).length > storeLimit) throw new Error("Invalid Circuit Lab library or library size limit exceeded.");
    return data;
  }
  const read = () => BSDStore.getItem(storageKey), write = text => BSDStore.setItem(storageKey, text);
  window.CircuitLab = Object.freeze({
    read, write, validateBackup,
    getBackup: () => JSON.parse(read()) || { lastOpen: null, schematics: [] },
    restoreBackup: data => write(JSON.stringify(validateBackup(data))),
  });

  let account, known = false, loaded = false, loading = false, failed = false;

  document.addEventListener("DOMContentLoaded", () => {
    const root = document.querySelector('[data-engineering-panel="circuitlab"]');
    if (!root) return;
    const gate = document.createElement("div"), text = document.createElement("p"), action = document.createElement("button");
    gate.className = "cl-gate";
    text.setAttribute("role", "status");
    action.type = "button";
    action.className = "planner-button";
    gate.append(text, action);

    function show(message, label = "") {
      if (gate.parentNode !== root) root.prepend(gate);
      root.setAttribute("data-locked", "");
      text.textContent = message;
      action.textContent = label;
      action.hidden = !label;
    }

    async function update() {
      if (known && !account?.signedIn()) {
        failed = false;
        return show("PSpice 9.2 is for BUET EEE students. Sign in with your BUET EEE email to open it.", "Sign in");
      }
      if (loaded) { gate.remove(); root.removeAttribute("data-locked"); return; }
      if (failed) return show("Could not open PSpice 9.2. Check your connection and try again.", "Try again");
      show("Opening PSpice 9.2…");
      if (!known || loading || root.hidden || !root.closest(".view").classList.contains("active")) return;
      loading = true;
      try {
        const ready = new Promise((resolve, reject) => {
          document.addEventListener("circuit-lab:loaded", resolve, { once: true });
          setTimeout(reject, 45000, new Error("PSpice 9.2 did not start."));
        });
        ready.catch(() => {});
        await account.openCircuitLab();
        await ready;
        loaded = true;
      } catch { failed = true; }
      loading = false;
      update();
    }

    action.addEventListener("click", () => {
      if (failed) { failed = false; update(); return; }
      document.querySelector('[data-view="settings"]')?.click();
      document.getElementById("sync-card")?.scrollIntoView({ block: "start" });
    });
    document.addEventListener("planner:account-session", () => { known = true; account ||= window.PlannerAccount; update(); });
    document.addEventListener("planner:view", update);
    document.getElementById("engineering-tool")?.addEventListener("change", update);
    account = window.PlannerAccount; // account-sync.js loads after this script
    known = !account || account.ready();
    update();
  });
})();
