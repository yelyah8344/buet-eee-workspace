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

  function button(text, onclick) {
    return Object.assign(document.createElement("button"), { type: "button", className: "planner-button", textContent: text, onclick });
  }

  function update() {
    const account = window.PlannerAccount;
    if (!account?.ready()) return;
    const hasData = account.hasData();
    if (hasData) void askToKeep();
    const due = hasData && !account.syncing() && !within(EXPORTED, 14) && !within(HIDDEN, 30);
    const shown = document.getElementById("backup-reminder");
    if (!due) { shown?.remove(); return; }
    if (shown) return;

    const done = () => window.PlannerNav.go("overview"); // checks again and gives the keyboard a place to go
    const signIn = account.signedIn() ? "Turn on sync" : "Sign in";
    const box = document.createElement("section");
    box.id = "backup-reminder";
    box.className = "card";
    box.setAttribute("aria-label", "Keep a copy of your planner");
    const text = document.createElement("p");
    text.textContent = "Your planner is saved only in this browser, and some browsers clear old site data. " +
      (account.signedIn() ? "Turn on sync" : "Sign in to sync it") + ", or export a backup.";
    const actions = document.createElement("div");
    actions.className = "planner-actions";
    actions.append(
      button(signIn, () => {
        window.PlannerNav.go("settings");
        document.querySelector("#sync-card input, #sync-card button")?.focus();
      }),
      button("Export a backup", () => { document.getElementById("export-btn").click(); done(); }),
      button("Not now", () => { stamp(HIDDEN); done(); }));
    box.append(text, actions);
    document.getElementById("view-overview").prepend(box);
  }

  // Stays until the page is reloaded: this tab cannot save, or shows older records than another tab.
  const PROBLEMS = {
    blocked: "This browser is blocking storage for this site, so nothing you add or change here can be saved. " +
      "Allow site data for this page, or leave private browsing, then reload.",
    outdated: "Your planner changed in another tab, so this one is out of date and cannot save over it. " +
      "Copy anything you are still typing, then reload.",
  };
  function warn() {
    const text = PROBLEMS[window.BSDStore?.status().problem];
    if (!text) return;
    let bar = document.getElementById("storage-warning");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "storage-warning";
      bar.setAttribute("role", "alert");
      bar.append(document.createElement("p"), button("Reload", () => location.reload()));
      document.body.append(bar);
    }
    bar.firstChild.textContent = text;
  }
  document.addEventListener("planner:storage-state", warn);
  warn();

  document.addEventListener("planner:account-session", update);
  document.addEventListener("planner:view", event => { if (event.detail === "overview") update(); });
})();
