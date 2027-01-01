/* Browser history. The address names the open page (#results), so Back, Forward and refresh
   work with no server routes. An open dialog, reader, menu or full-screen tool gets an entry of
   its own, so a phone's Back button closes it first. Tabs inside a page count as places too.
   The row above every page (#place-bar) shows Back, Forward and the path. */
(function () {
  "use strict";
  const known = view => Boolean(document.getElementById("view-" + view) &&
    document.querySelector('nav [data-view="' + window.PlannerNav.parentOf(view) + '"]:not([hidden])'));
  function pageInAddress() {
    const view = location.hash.slice(1);
    return known(view) ? view : "overview";
  }

  // How to close what lies over the page, topmost first; null when nothing does.
  function overlay() {
    const dialogs = [...document.querySelectorAll("dialog:modal")];
    const dialog = dialogs.find(node => node.contains(document.activeElement)) || dialogs.at(-1);
    if (dialog) return () => dialog.close();
    if (document.querySelector(".wt-root:not(.wt-leaving)")) return window.PlannerWelcome.close;
    if (window.PlannerHandbookReader?.isOpen()) return window.PlannerHandbookReader.close;
    const button = document.querySelector('.cl-full [data-cl="full"], nav.is-open .nav-more');
    return button && (() => button.click());
  }

  // The open page's tabs from the outermost in: [{ label, at, open(index) }]. A tool in Engineering Tools counts as one.
  const TABS = "[data-routine-tab], [data-study-tab], [data-notes-pane], [data-exam-tab], [data-rev-tab], [data-lab-step], [data-code-tab], .engineering-parts button";
  const isOn = tab => tab.getAttribute("aria-selected") === "true" || tab.getAttribute("aria-pressed") === "true";
  function groups() {
    const page = window.PlannerNav.active(), view = document.getElementById("view-" + page), found = [];
    if (page === "engineering") {
      const tool = document.getElementById("engineering-tool");
      found.push({ label: tool.value && tool.selectedOptions[0].label, at: tool.selectedIndex,
        open(index) { tool.selectedIndex = index; tool.dispatchEvent(new Event("change", { bubbles: true })); } });
    }
    const shown = [...view.querySelectorAll(TABS)].filter(tab => !tab.closest("[hidden]"));
    for (const row of new Set(shown.map(tab => tab.parentElement))) {
      const tabs = shown.filter(tab => tab.parentElement === row), at = tabs.findIndex(isOn);
      if (at >= 0) found.push({ label: tabs[at].firstChild.textContent.trim(), at, open: index => tabs[index]?.click() });
    }
    return found;
  }

  let ours = false; // history.back() in sync() was called and has not arrived yet
  let moving = false; // the same for a press on the row
  let acted = false; // something was pressed since the last entry
  let at = 0, top = 0; // this entry's number, and the last one Forward can reach
  // shortcut: a refresh forgets how far Forward reached, so the button is grey until the next Back

  function write(how, state) {
    history[how + "State"]({ ...state, at }, "", "#" + state.page);
  }

  // Makes the history entry match the screen.
  function sync() {
    if (ours || moving) return;
    const page = window.PlannerNav.active(), tabs = groups().map(group => group.at);
    const open = Boolean(overlay()), entry = history.state || {};
    const same = entry.page === page && String(entry.tabs ?? []) === String(tabs);
    if (entry.over && !open && same) { ours = true; history.back(); return; }
    if (!same) {
      // A tab that changes by itself, such as after loading, belongs to the press before it.
      const replace = entry.over || !known(entry.page) || (entry.page === page && !acted);
      if (!replace) at += 1;
      if (!replace || entry.over) top = at;
      write(replace ? "replace" : "push", { page, tabs });
      acted = false;
    }
    if (open && !history.state.over) {
      top = at += 1;
      write("push", { page, tabs, over: true });
    }
    show(page);
  }

  function show(view) {
    const bar = document.getElementById("place-bar");
    if (!bar) return;
    window.PlannerView.draw(bar, window.PlannerView.ask("placeBar", {
      view, parent: window.PlannerNav.parentOf(view), back: at > 0, forward: at < top,
      tabs: groups().map(group => ({ label: group.label, first: group.at === 0 })),
    }), press);
    bar.lastElementChild.scrollLeft = bar.scrollWidth; // on a phone a long path shows its end
  }

  function press([action, value]) {
    if (action === "back" || action === "forward") { moving = true; history[action](); }
    else if (action === "open") window.PlannerNav.go(value);
    else {
      // Up to a step of the path: every row of tabs below it returns to its first one.
      window.PlannerNav.go(window.PlannerNav.active());
      for (let depth = Number(value), group; (group = groups()[depth]); depth += 1) if (group.at) group.open(0);
    }
  }

  function start() {
    if (location.hash === "#send-code") return; // the sign-in page older Windows builds open (account-sync.js)
    history.scrollRestoration = "manual";
    top = at = history.state?.at ?? 0;
    const first = pageInAddress();
    if (first !== window.PlannerNav.active()) window.PlannerNav.open(first);

    for (const type of ["click", "keydown", "change"]) document.addEventListener(type, () => { acted = true; }, true);
    window.addEventListener("popstate", () => {
      moving = false;
      at = history.state?.at ?? at + 1;
      if (ours) { ours = false; top = at; sync(); return; }
      const close = overlay();
      top = close ? at : Math.max(top, at); // what was just closed is not a place to go forward to
      close?.();
      if (!overlay()) {
        const page = pageInAddress();
        if (page !== window.PlannerNav.active()) window.PlannerNav.go(page);
        (history.state?.tabs || []).forEach((want, depth) => {
          const group = groups()[depth];
          if (group && group.at !== want) group.open(want);
        });
      }
      acted = false;
      sync();
    });
    // Once the press is handled in full, so a page and the tab it opens on make one entry.
    document.addEventListener("planner:view", () => queueMicrotask(sync));
    // Each target is observed once: a second observe() on the same one would replace the first.
    const watch = new MutationObserver(sync);
    watch.observe(document, { subtree: true, attributes: true, attributeFilter: ["open"] }); // dialogs
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); // PSpice full screen
    watch.observe(document.body, { childList: true }); // handbook reader and Help
    watch.observe(document.querySelector("nav"), { attributes: true, attributeFilter: ["class"] }); // More
    watch.observe(document.querySelector("main"), { subtree: true, attributes: true, attributeFilter: ["aria-selected", "aria-pressed", "hidden"] }); // tabs
    // Links within a page only move there; the address is for pages.
    document.addEventListener("click", event => {
      const link = event.target.closest?.('a[href^="#"]');
      if (!link) return;
      event.preventDefault();
      const to = document.getElementById(link.hash.slice(1));
      if (to) { to.tabIndex = -1; to.focus(); to.scrollIntoView(); }
    });
    sync();
  }
  // After every other script has set up, so the page that opens is ready to draw.
  document.addEventListener("DOMContentLoaded", () => setTimeout(start));
})();
