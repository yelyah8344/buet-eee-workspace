/* Tab-to-tab motion. A filled pill slides under the active tab, and the
   incoming page slides in from the side you're heading to (right for a tab
   further along, left for one before it). Study's sub-tabs do the same.
   Also the phone "More" sheet, and the Laboratory's three
   steps (window.LabDeck).
   The look lives in planner-spatial.css. Nothing here changes data; with
   reduced motion the CSS turns it all off. */
(function () {
  "use strict";
  const root = document.documentElement;
  const { ask, create } = window.PlannerView;
  const motion = (part, data) => ask("plannerMotion", { part, ...data });

  function setDir(list, from, to) {
    const a = list.indexOf(from), b = list.indexOf(to);
    if (a < 0 || b < 0 || a === b) return false;
    root.dataset.navDir = b > a ? "fwd" : "back";
    return true;
  }

  function initNav() {
    const nav = document.querySelector("nav");
    if (!nav) return;
    const pill = create(motion("navPill"));
    nav.prepend(pill);
    root.classList.add("has-nav-pill");

    const tabs = () => [...nav.querySelectorAll("button[data-view]")];
    function move(instant) {
      const on = nav.querySelector("button[data-view].active");
      if (!on) { pill.style.opacity = "0"; return; }
      if (instant) pill.classList.add("no-anim");
      pill.style.opacity = "1";
      pill.style.width = on.offsetWidth + "px";
      pill.style.height = on.offsetHeight + "px";
      pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
      if (instant) { void pill.offsetWidth; pill.classList.remove("no-anim"); }
    }

    // Capture runs before app.js swaps the .active class, so we still know where we came from.
    nav.addEventListener("click", e => {
      const btn = e.target.closest("button[data-view]");
      const was = nav.querySelector("button[data-view].active");
      if (btn && was && btn !== was) setDir(tabs(), was, btn);
    }, true);
    document.addEventListener("planner:view", () => requestAnimationFrame(() => move(false)));
    const syncGeometry = () => {
      // The menu sits beside or below the page, so sticky panels need no top offset.
      root.style.setProperty("--nav-height", "0px");
      move(true);
    };
    if (window.ResizeObserver) new ResizeObserver(syncGeometry).observe(nav);
    window.addEventListener("resize", syncGeometry);
    document.fonts?.ready?.then(syncGeometry);
    syncGeometry();
    initSlim(nav);
    initMore(nav);
  }

  // Icons only in small windows, and beside the two tools that need the width.
  function initSlim(nav) {
    const small = window.matchMedia("(max-width: 1080px)");
    let wide = false;
    const apply = () => root.classList.toggle("rail-slim", small.matches || wide);
    for (const btn of nav.querySelectorAll("button[data-view]")) btn.title = btn.textContent.trim();
    small.addEventListener("change", apply);
    document.addEventListener("planner:view", e => { wide = e.detail === "programming" || e.detail === "engineering"; apply(); });
    apply();
  }

  function initMore(nav) {
    const more = nav.querySelector(".nav-more");
    if (!more) return;
    const open = on => {
      nav.classList.toggle("is-open", on);
      more.setAttribute("aria-expanded", String(on));
    };
    more.addEventListener("click", () => open(!nav.classList.contains("is-open")));
    document.addEventListener("planner:view", () => open(false));
    document.addEventListener("click", e => { if (!nav.contains(e.target)) open(false); });
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape" || !nav.classList.contains("is-open")) return;
      open(false);
      more.focus();
    });
  }

  // Tiles lean toward the mouse. Touch gets the press effect only.
  const STEPS = ["sheet", "readings"];
  function initLab() {
    const deck = document.querySelector(".lab-deck");
    if (!deck) return;
    const tabs = [...document.querySelectorAll("[data-lab-step]")];
    const panel = name => document.getElementById("lab-panel-" + name);
    let at = 1;
    function show(name, focus) {
      const to = STEPS.indexOf(name);
      if (to < 0) return;
      at = to;
      STEPS.forEach((step, i) => {
        const node = panel(step);
        node.dataset.pos = i < at ? "before" : i > at ? "after" : "on";
        node.inert = i !== at;
      });
      tabs.forEach(tab => {
        const on = tab.dataset.labStep === name;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      });
    }
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => show(STEPS[i]));
      tab.addEventListener("keydown", e => {
        const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (move) { e.preventDefault(); show(STEPS[(i + move + STEPS.length) % STEPS.length], true); }
      });
    });
    deck.addEventListener("click", e => {
      const go = e.target.closest("[data-lab-go]");
      if (go) { show(go.dataset.labGo, true); document.getElementById("laboratory-heading").scrollIntoView({ block: "start" }); }
    });
    window.LabDeck = Object.freeze({ show });
    show("readings");
  }

  function initStudyTabs() {
    const bar = document.querySelector(".learn-tabs");
    if (!bar) return;
    bar.addEventListener("click", e => {
      const btn = e.target.closest("[data-study-tab]");
      const was = bar.querySelector("[data-study-tab].is-on, [data-study-tab][aria-selected=true]");
      if (btn && was && btn !== was) setDir([...bar.querySelectorAll("[data-study-tab]")], was, btn);
    }, true);
  }

  // Phones have no room for the header message, so a new one shows above the bar for a moment.
  function initStatus() {
    const status = document.getElementById("status");
    if (!status) return;
    let timer = 0;
    status.setAttribute("role", "status");
    new MutationObserver(() => {
      clearTimeout(timer);
      status.classList.toggle("is-new", motion("statusActive", { text: status.textContent }).active);
      timer = setTimeout(() => status.classList.remove("is-new"), 4000);
    }).observe(status, { childList: true, characterData: true, subtree: true });
  }

  function start() { initNav(); initStudyTabs(); initLab(); initStatus(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
