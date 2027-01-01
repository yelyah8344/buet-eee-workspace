/* Website only. Browsers may clear a site's data when space is short or, on an iPhone, after a while
   away. Once there is student data, this asks the browser to keep it, and reminds a student who
   neither syncs nor exported lately to do one of them. The dates are this device's own, so they stay
   out of planner data. It also shows the warning when this tab cannot save. */
(function () {
  "use strict";
  if (!window.PLANNER_WEB) return;
  const DAY = 86400000;
  const ASKED = "planner:storage-asked", HIDDEN = "planner:backup-reminder-hidden";
  const EXPORTED = "planner:exported-at"; // written by exportData in app.js
  const { ask, create, fill, draw } = window.PlannerView;
  const screen = (part, data) => ask("keepData", { part, ...data });

  function within(key, days) {
    try {
      const age = Date.now() - Number(localStorage.getItem(key));
      return age >= 0 && age < days * DAY;
    } catch { return false; }
  }
  function stamp(key) { try { localStorage.setItem(key, String(Date.now())); } catch { /* asks again next visit */ } }

  async function askToKeep() {
    if (!navigator.storage?.persist || within(ASKED, 7)) return;
    stamp(ASKED); // some browsers show a question, so not on every visit
    try { if (!await navigator.storage.persisted()) await navigator.storage.persist(); } catch { /* a refusal changes nothing */ }
  }

  function update() {
    const account = window.PlannerAccount;
    if (!account?.ready()) return;
    const hasData = account.hasData();
    if (hasData) void askToKeep();
    const due = hasData && !account.syncing() && !within(EXPORTED, 14) && !within(HIDDEN, 30);
    const shown = document.getElementById("backup-reminder");
    const view = screen("reminder", { due, signedIn: account.signedIn() });
    if (!view.show) { shown?.remove(); return; }
    if (shown) return;

    const done = () => window.PlannerNav.go("overview"); // checks again and gives the keyboard a place to go
    const box = create(view.node);
    draw(box, view.node[2], ([action]) => {
      if (action === "settings") {
        window.PlannerNav.go("settings");
        document.querySelector("#sync-card input, #sync-card button")?.focus();
      } else if (action === "export") {
        document.getElementById("export-btn").click();
        done();
      } else if (action === "later") {
        stamp(HIDDEN);
        done();
      }
    });
    document.getElementById("view-overview").prepend(box);
  }

  // Stays until the page is reloaded: this tab cannot save, or shows older records than another tab.
  function warn() {
    const view = screen("warning", { problem: window.BSDStore?.status().problem || "" });
    if (!view.show) return;
    let bar = document.getElementById("storage-warning");
    if (!bar) {
      bar = create(view.node);
      document.body.append(bar);
    } else {
      fill(bar, view.node);
    }
    draw(bar, view.node[2], ([action]) => {
      if (action === "reload") location.reload();
    });
  }
  document.addEventListener("planner:storage-state", warn);
  warn();

  document.addEventListener("planner:account-session", update);
  document.addEventListener("planner:view", event => { if (event.detail === "overview") update(); });
})();
