/* Browser history. The address names the open page (#results), so Back, Forward and refresh
   work with no server routes. An open dialog, reader, menu or full-screen tool gets an entry of
   its own, so a phone's Back button closes it first. */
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

  let ours = false; // history.back() below was called and has not arrived yet

  // Makes the history entry match the screen.
  function sync() {
    if (ours) return;
    const page = window.PlannerNav.active(), open = Boolean(overlay()), entry = history.state || {};
    if (entry.over && !open && entry.page === page) { ours = true; history.back(); return; }
    if (entry.page !== page) {
      const replace = entry.over || !known(entry.page);
      history[replace ? "replaceState" : "pushState"]({ page }, "", "#" + page);
    }
    if (open && !history.state.over) history.pushState({ page, over: true }, "", "#" + page);
  }

  function start() {
    if (location.hash === "#send-code") return; // the sign-in page older Windows builds open (account-sync.js)
    history.scrollRestoration = "manual";
    const first = pageInAddress();
    if (first !== window.PlannerNav.active()) window.PlannerNav.open(first);

    window.addEventListener("popstate", () => {
      if (ours) { ours = false; sync(); return; }
      overlay()?.();
      const page = pageInAddress();
      if (!overlay() && page !== window.PlannerNav.active()) window.PlannerNav.go(page);
      sync();
    });
    document.addEventListener("planner:view", sync);
    // Each target is observed once: a second observe() on the same one would replace the first.
    const watch = new MutationObserver(sync);
    watch.observe(document, { subtree: true, attributes: true, attributeFilter: ["open"] }); // dialogs
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); // PSpice full screen
    watch.observe(document.body, { childList: true }); // handbook reader and Help
    watch.observe(document.querySelector("nav"), { attributes: true, attributeFilter: ["class"] }); // More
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
