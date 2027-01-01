/* Circuit Lab is for signed-in BUET EEE accounts. The app has no copy of it: the account server sends it after sign-in. */
(function () {
  "use strict";
  const storageKey = "bsd_circuit_lab_v1", storeLimit = 2 * 1024 * 1024;
  const { ask, create, draw } = window.PlannerView;
  const screen = (part, data) => ask("circuitLabGate", { part, ...data });

  // Backups must keep saved circuits while the lab is locked. The lab replaces this with full validation once loaded.
  function validateBackup(data) {
    if (!data || !Array.isArray(data.schematics) || data.schematics.length > 100 ||
        JSON.stringify(data).length > storeLimit) throw new Error(screen("message", { key: "invalidBackup" }));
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
    let gate = null;

    function run([action]) {
      if (action === "retry") { failed = false; void update(); return; }
      if (action === "signin") {
        document.querySelector('[data-view="settings"]')?.click();
        document.getElementById("sync-card")?.scrollIntoView({ block: "start" });
      }
    }

    async function update() {
      if (known && !account?.signedIn()) failed = false;
      const view = screen("gate", { known, signedIn: Boolean(account?.signedIn()), loaded, failed });
      if (!view.show) {
        gate?.remove();
        root.removeAttribute("data-locked");
        return;
      }
      if (!gate) gate = create(view.node);
      if (gate.parentNode !== root) root.prepend(gate);
      root.setAttribute("data-locked", "");
      draw(gate, view.node[2], run);
      if (!view.shouldLoad) return;
      if (!known || loading || root.hidden || !root.closest(".view").classList.contains("active")) return;
      loading = true;
      try {
        const ready = new Promise((resolve, reject) => {
          document.addEventListener("circuit-lab:loaded", resolve, { once: true });
          setTimeout(reject, 45000, new Error(screen("message", { key: "startTimeout" })));
        });
        ready.catch(() => {});
        await account.openCircuitLab();
        await ready;
        loaded = true;
      } catch { failed = true; }
      loading = false;
      update();
    }

    document.addEventListener("planner:account-session", () => { known = true; account ||= window.PlannerAccount; update(); });
    document.addEventListener("planner:view", update);
    document.getElementById("engineering-tool")?.addEventListener("change", update);
    account = window.PlannerAccount; // account-sync.js loads after this script
    known = !account || account.ready();
    update();
  });
})();
