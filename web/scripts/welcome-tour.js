/* Welcome card and guided tutorials on the real UI.
   - First launch, with nothing saved: one short card that asks for the term.
   - The "Help" button opens the guide for the current page (or Study sub-tab).
   Steps spotlight an actual control. "click" steps wait for the user to press
   it; the others say what to type or do there and go on with Next.
   The welcome shows once, remembered in BSDStore key bsd_welcome_seen_v1 (a
   device preference, not part of the JSON export). */
(function () {
  "use strict";

  const KEY = "bsd_welcome_seen_v1";
  const nav = v => `nav [data-view="${v}"]`;
  const sub = t => `[data-study-tab="${t}"]`;

  // All section copy, card trees, icons, and coach steps live in Blood (blood/welcome_tour_screen.blood).
  const { ask, draw } = window.PlannerView;
  const page = (part, data) => ask("welcomeTour", { part, ...data });
  const SECTIONS = page("sections", {});

  let root = null, hole = null, tip = null, card = null, shades = [];
  let plan = [];      // the running tutorial: a list of items
  let idx = 0;        // where we are in plan
  let target = null, raf = 0, lastFocus = null, token = 0, lastIdx = 0;

  const seen = () => { try { return window.BSDStore?.getItem(KEY) === "1"; } catch { return false; } };
  const markSeen = () => { try { window.BSDStore?.setItem(KEY, "1"); } catch { /* storage blocked */ } };
  // Anything saved here before, or brought in by sync or an import, counts more than the welcome card.
  const hasPlanner = () => !window.BSDStore || BSDStore.status?.().problem || Boolean(BSDStore.notice()) ||
    Object.keys(BSDStore.snapshot()).some(key => key !== KEY && !key.endsWith("_migrated_v1"));
  const visible = el => el && el.getClientRects().length > 0 && !el.closest("[hidden]");

  function activeView() {
    const view = document.querySelector(".view.active");
    if (view?.id?.startsWith("view-")) return view.id.slice(5);
    return document.querySelector("nav [data-view].active")?.dataset.view || "overview";
  }
  function activeStudyTab() { return document.querySelector("[data-study-tab].is-on, [data-study-tab][aria-selected=true]")?.dataset.studyTab || "sections"; }

  function goTo(sec) {
    if (activeView() !== sec.view) {
      if (window.PlannerNav) window.PlannerNav.open(sec.view);
      else document.querySelector(nav(sec.view))?.click();
    }
    if (sec.view === "notebooks") window.Notebooks?.selectPane(sec.id === "study-knowledge" ? "lessons" : "pages");
    if (sec.studyTab && activeStudyTab() !== sec.studyTab) document.querySelector(sub(sec.studyTab))?.click();
  }

  /* The running plan is a list of items: {kind: "splash" | "section" | "step" | "done", sec, step}. */
  function stepsOf(sec) {
    if (!window.PLANNER_WEB) return sec.steps;
    return sec.steps.filter(step => step.web !== false).map(step => (step.web ? { ...step, ...step.web } : step));
  }

  function buildSection(sec) {
    const steps = stepsOf(sec);
    return [{ kind: "section", sec, solo: true }, ...steps.map(step => ({ kind: "step", sec, step })), { kind: "done", sec }];
  }

  function find(s) {
    for (const sel of [s.target, s.fallback]) {
      if (!sel) continue;
      const el = [...document.querySelectorAll(sel)].find(visible);
      if (el) return el;
    }
    return null;
  }

  // Wait up to ~1.2 s for a target that a view renders after it opens.
  function waitFor(s, cb) {
    const mine = ++token;
    let tries = 0;
    (function poll() {
      if (mine !== token || !root) return;
      const el = find(s);
      if (el || tries++ > 24) cb(el);
      else setTimeout(poll, 50);
    })();
  }

  function runAction([action]) {
    if (action === "next") go(idx + 1);
    else if (action === "back") go(idx - 1);
    else close();
  }

  /* ── cards: welcome, section intro, done ─────────────── */
  function showCard(item) {
    cancelAnimationFrame(raf);
    root.classList.add("wt-carded");
    root.classList.remove("wt-busy", "wt-wait-click");
    target = null;
    const data = item.kind === "splash"
      ? { kind: "splash", terms: window.BUET_CATALOG.SEM_ORDER.map(id => ({ id, label: window.BUET_CATALOG.SEMESTERS[id].label })) }
      : item.kind === "section"
        ? { kind: "section", icon: item.sec.icon, name: item.sec.name, lead: item.sec.lead, titles: stepsOf(item.sec).map(s => s.title) }
        : { kind: "done", name: item.sec.name };
    card.replaceChildren();
    draw(card, page("card", data), runAction);
    card.classList.remove("wt-card-in");
    void card.offsetWidth;
    card.classList.add("wt-card-in");
    card.querySelector("input, .wt-primary")?.focus({ preventScroll: true });
  }

  /* ── coach steps ──────────────────────────────────── */
  function showStep(item) {
    const s = item.step, sec = item.sec;
    root.classList.remove("wt-carded");
    root.classList.add("wt-busy");
    goTo(sec);
    if (sec.view === "routine") document.getElementById(s.target === "#routine-dates-tab" ? "routine-dates-tab" : "routine-week-tab").click();
    if (s.lab) window.LabDeck?.show(s.lab);
    waitFor(s, el => {
      if (!el) { // nothing to point at (e.g. no questions loaded): pass over it
        go(idx >= lastIdx ? idx + 1 : idx - 1);
        return;
      }
      if (s.open && el.tagName === "DETAILS") el.open = true;
      root.classList.remove("wt-busy");
      target = el;
      const tall = el.offsetHeight > window.innerHeight * 0.6;
      el.scrollIntoView({ block: tall ? "start" : "center", inline: "nearest", behavior: "auto" });
      const secSteps = plan.filter(p => p.kind === "step" && p.sec === sec);
      const pos = secSteps.indexOf(item) + 1;
      tip.replaceChildren();
      draw(tip, page("tip", {
        icon: sec.icon, name: sec.name, pos, total: secSteps.length,
        title: s.title, text: s.text, click: Boolean(s.click), target: s.target, idx,
      }), runAction);
      root.classList.toggle("wt-wait-click", Boolean(s.click));
      tip.classList.remove("wt-in");
      void tip.offsetWidth;
      tip.classList.add("wt-in");
      place();
      cancelAnimationFrame(raf);
      const loop = () => { place(); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
      (tip.querySelector(".wt-primary") || tip.querySelector('[data-wt="next"]'))?.focus({ preventScroll: true });
    });
  }

  // Position the spotlight, the four click-blocking shades and the tip.
  function place() {
    if (!target || !root) return;
    const item = plan[idx];
    if (item?.step && (!document.contains(target) || !visible(target))) target = find(item.step) || target;
    const pad = 8, r = target.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
    const w = Math.max(0, Math.min(vw - 8, r.right + pad) - x), h = Math.max(0, Math.min(vh - 8, r.bottom + pad) - y);
    Object.assign(hole.style, { transform: `translate(${x}px,${y}px)`, width: w + "px", height: h + "px" });
    const [t, b, l, rr] = shades;
    Object.assign(t.style, { left: 0, top: 0, width: vw + "px", height: y + "px" });
    Object.assign(b.style, { left: 0, top: y + h + "px", width: vw + "px", height: Math.max(0, vh - y - h) + "px" });
    Object.assign(l.style, { left: 0, top: y + "px", width: x + "px", height: h + "px" });
    Object.assign(rr.style, { left: x + w + "px", top: y + "px", width: Math.max(0, vw - x - w) + "px", height: h + "px" });

    const tw = tip.offsetWidth, th = tip.offsetHeight, gap = 14;
    let ty = y + h + gap, side = "below";
    if (ty + th > vh - 8) { ty = y - th - gap; side = "above"; }
    if (ty < 8) { ty = Math.min(vh - th - 8, Math.max(8, y + h / 2 - th / 2)); side = "beside"; }
    const tx = side === "beside"
      ? (x + w + gap + tw < vw - 8 ? x + w + gap : Math.max(8, x - tw - gap))
      : Math.min(vw - tw - 8, Math.max(8, x + w / 2 - tw / 2));
    tip.style.transform = `translate(${Math.round(tx)}px,${Math.round(ty)}px)`;
    tip.dataset.side = side;
  }

  function go(to) {
    if (!root) return;
    lastIdx = idx;
    idx = Math.max(0, to);
    token++;
    if (idx >= plan.length) { close(); return; }
    const item = plan[idx];
    if (item.kind === "step") showStep(item);
    else showCard(item);
  }

  function close() {
    if (!root) return;
    token++;
    cancelAnimationFrame(raf);
    const el = root;
    root = null; target = null;
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("click", onDocClick, true);
    window.removeEventListener("resize", place);
    el.classList.add("wt-leaving");
    setTimeout(() => el.remove(), 220);
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }

  // A press on the spotlit control finishes a click step (after the app handles it).
  function onDocClick(e) {
    if (!root) return;
    const item = plan[idx];
    if (item?.kind === "step" && item.step.click && target && target.contains(e.target)) {
      const at = idx;
      setTimeout(() => { if (root && idx === at) go(idx + 1); }, 80);
    }
  }

  function onKey(e) {
    if (!root) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (!typing && e.key === "ArrowRight") { e.preventDefault(); go(idx + 1); }
    else if (!typing && e.key === "ArrowLeft" && idx > 0) { e.preventDefault(); go(idx - 1); }
  }

  function mount() {
    lastFocus = document.activeElement;
    root = document.createElement("div");
    root.className = "wt-root wt-carded";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "false");
    root.setAttribute("aria-labelledby", "wt-title");
    draw(root, page("shell", {}), () => {});
    shades = [...root.querySelectorAll(".wt-shade")];
    hole = root.querySelector(".wt-hole");
    tip = root.querySelector(".wt-tip");
    card = root.querySelector(".wt-card");
    root.addEventListener("submit", e => {
      e.preventDefault();
      chooseTerm(e.target.elements.term.value);
      close();
    });
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onDocClick, true);
    window.addEventListener("resize", place);
    document.body.appendChild(root);
  }

  function chooseTerm(id) {
    const select = document.getElementById("semester-select");
    if (hasPlanner() || !select) return;
    select.value = id;
    select.dispatchEvent(new Event("change"));
  }

  // First launch: one short welcome card that asks for the term.
  function open() {
    if (root) return;
    markSeen(); // once opened it never pops up by itself again
    plan = [{ kind: "splash" }];
    mount();
    idx = 0; lastIdx = 0;
    go(0);
  }

  function openSection(id) {
    if (root) return;
    const sec = SECTIONS.find(s => s.id === id) || currentSection();
    plan = buildSection(sec);
    mount();
    goTo(sec);
    idx = 0; lastIdx = 0;
    go(0);
  }

  function currentSection() {
    const v = activeView();
    if (v === "notebooks" && document.getElementById("learn-pane-knowledge")?.hidden === false) return SECTIONS.find(s => s.id === "study-knowledge");
    if (v === "study") {
      const t = activeStudyTab();
      return SECTIONS.find(s => s.view === "study" && s.studyTab === t) || SECTIONS.find(s => s.id === "study");
    }
    return SECTIONS.find(s => s.view === v && s.id !== "backup") || SECTIONS[0];
  }

  function addButtons() {
    if (!document.getElementById("wt-guide")) {
      const g = document.createElement("button");
      g.type = "button";
      g.id = "wt-guide";
      g.className = "wt-guide";
      draw(g, page("guide", {}), () => {});
      const label = () => {
        const title = page("guideLabel", { name: currentSection().name });
        g.title = title;
        g.setAttribute("aria-label", title);
      };
      label();
      document.addEventListener("planner:view", label);
      document.addEventListener("click", e => { if (e.target.closest?.("[data-study-tab], [data-notes-pane]")) setTimeout(label, 0); });
      g.addEventListener("click", () => { if (!root) openSection(currentSection().id); });
      document.querySelector(".header-right").append(g);
    }
  }

  function start() {
    addButtons();
    setTimeout(() => { if (!seen() && !hasPlanner()) open(); }, 250);
  }

  window.PlannerWelcome = { open, openSection, close, sections: SECTIONS, KEY };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
