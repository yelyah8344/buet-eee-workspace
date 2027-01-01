/* Accessible Ctrl+K command palette: read-only jump across views, Engineering Tools panels,
   courses, notes, and flashcard decks. Stores nothing. */
(function () {
  "use strict";

  const MAX_ITEMS = 2000;
  const DEFAULT_LIMIT = 40;

  // Screen trees, labels, and wording live in Blood (blood/command_palette_screen.blood).
  const { ask, draw } = window.PlannerView;
  const page = (part, data) => ask("commandPalette", { part, ...data });
  const msg = key => page("message", { key });
  const META = page("meta", {});
  const CATEGORIES = Object.freeze(META.categories);
  const CATEGORY_LABELS = Object.freeze(META.categoryLabels);

  const DEFAULT_VIEWS = Object.freeze([
    { id: "overview", label: "Dashboard" },
    { id: "routine", label: "Routine" },
    { id: "assessments", label: "Assessments" },
    { id: "results", label: "Results" },
    { id: "tuitions", label: "Tuitions" },
    { id: "academics", label: "Academics" },
    { id: "engineering", label: "Engineering Tools" },
    { id: "laboratory", label: "Laboratory" },
    { id: "programming", label: "Programming" },
    { id: "practice", label: "Term Final Practice" },
    { id: "study", label: "Study" },
    { id: "notebooks", label: "Notes" },
    { id: "assistant", label: "Assistant" },
    { id: "settings", label: "Settings" },
  ]);

  const ENGINEERING_TOOLS = Object.freeze(window.PlannerBlood.ask("screen_tool", "fixed", { name: "engineeringTools" }));

  const $ = id => document.getElementById(id);
  const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

  function navLabel(btn) {
    const textNode = [...(btn.childNodes || [])].find(node => node.nodeType === 3 && node.textContent.trim());
    return (textNode ? textNode.textContent : btn.textContent || "").trim();
  }

  function semLabel(sem) {
    return window.BUET_CATALOG?.SEMESTERS?.[sem]?.label || sem || "";
  }

  function collectViews() {
    const buttons = [...document.querySelectorAll("nav button[data-view]")];
    const source = buttons.length
      ? buttons.map(btn => ({ id: btn.dataset.view, label: navLabel(btn) })).filter(v => v.id && v.label)
      : DEFAULT_VIEWS;
    if (!source.some(v => v.id === "notebooks")) source.push({ id: "notebooks", label: "Notes" });
    if (!source.some(v => v.id === "routine")) source.push({ id: "routine", label: "Routine" });
    return source.map(v => ({
      uid: "view:" + v.id,
      category: "view",
      id: v.id,
      title: v.label,
      subtitle: "Planner section",
      keywords: v.id + " " + v.label + " tab view",
    }));
  }

  function collectEngineeringTools() {
    const domOpts = [...document.querySelectorAll("#engineering-tool option")];
    const source = domOpts.length
      ? domOpts.map(opt => ({
          id: opt.value,
          label: opt.textContent.trim(),
          keywords: ((opt.dataset?.parts || "").replace(/\w+:|;/g, " ") + " " + (opt.dataset?.keywords || "")).trim(),
          subject: opt.parentElement?.tagName === "OPTGROUP" ? opt.parentElement.label.trim() : "Engineering Tools",
        })).filter(t => t.id && t.label)
      : ENGINEERING_TOOLS;
    return source.map(t => ({
      uid: "engineering:" + t.id,
      category: "engineering",
      id: t.id,
      title: t.label,
      subtitle: t.subject,
      keywords: t.keywords,
    }));
  }

  function collectCourses() {
    const catalog = window.BUET_CATALOG;
    const semesters = catalog?.SEMESTERS || window.__BSD_TEST__?.SEMESTERS || {};
    const order = catalog?.SEM_ORDER || Object.keys(semesters);
    const activeSem = catalog?.active?.() || "";
    const out = [];
    for (const sem of order) {
      const info = semesters[sem];
      if (!info || !Array.isArray(info.courses)) continue;
      for (const course of info.courses) {
        if (!course?.code) continue;
        out.push({
          uid: "course:" + sem + ":" + course.code,
          category: "course",
          id: course.code,
          sem,
          semLabel: info.label || "",
          code: course.code,
          name: course.name || "",
          theory: !!course.theory,
          active: sem === activeSem,
        });
      }
    }
    return out;
  }

  function collectNotebooks() {
    if (typeof window.Notebooks?.list !== "function") return [];
    return window.Notebooks.list().map(note => ({
      uid: "notebook:" + note.id,
      category: "notebook",
      id: note.id,
      sem: note.sem,
      semLabel: semLabel(note.sem),
      course: note.course || "",
      title: note.title || "",
      snippet: (note.body || "").slice(0, 120),
    }));
  }

  function collectDecks() {
    if (typeof window.RevisionCards?.listDecks !== "function") return [];
    return window.RevisionCards.listDecks().map(deck => ({
      uid: "deck:" + deck.id,
      category: "deck",
      id: deck.id,
      sem: deck.sem,
      semLabel: semLabel(deck.sem),
      course: deck.course,
      title: deck.name,
    }));
  }

  function collectItems() {
    const raw = [
      ...collectViews(),
      { uid: "view:term-dates", category: "view", id: "term-dates", title: "Term dates",
        subtitle: "Routine", keywords: "class dates break Google Calendar registration finals" },
      ...(window.CourseBooks?.available() ? [{
        uid: "view:books",
        category: "view",
        id: "books",
        title: "Books",
        subtitle: "Academics",
        keywords: "books textbooks chapters reading list",
      }] : []),
      {
        uid: "view:lab-sheets",
        category: "view",
        id: "lab-sheets",
        title: "Lab sheets",
        subtitle: "Laboratory",
        keywords: "lab sheets laboratory experiments pdf",
      },
      ...[["numeric", "Numeric Lab", "matrix numerical plots"], ["cpp", "C/C++ Lab", "clang compiler code"]].map(([tab, title, keywords]) => ({
        uid: "view:programming-" + tab,
        category: "view",
        id: "programming-" + tab,
        title,
        subtitle: "Programming",
        keywords,
      })),
      ...collectEngineeringTools(),
      ...collectCourses(),
      { uid: "view:study-knowledge", category: "view",
        id: "study-knowledge", title: "Notes from lessons", subtitle: "Notes", keywords: "knowledge my notes graph" },
      ...collectNotebooks(),
      ...collectDecks(),
    ].slice(0, MAX_ITEMS);
    return page("items", { items: raw });
  }

  // Ranking and limits are in blood/pages.blood. Equal scores go by title, as this language sorts them.
  function search(query = "", options = {}) {
    if (!isRecord(options)) throw new Error(msg("badOptions"));
    const items = collectItems();
    const { category, limit = DEFAULT_LIMIT } = options;
    const found = window.PlannerBlood.ask("pages_tool", "search", { query, category, limit, items });
    if (query.trim()) found.sort((a, b) => b[1] - a[1] || items[a[0]].title.localeCompare(items[b[0]].title));
    return found.slice(0, limit).map(([at]) => items[at]);
  }

  function focusElement(node, options) {
    if (!node || node.disabled || node.hidden || typeof node.focus !== "function") return false;
    node.focus(options);
    return true;
  }

  const openView = view => window.PlannerNav.go(view);

  function jumpTo(itemOrUid) {
    const item = typeof itemOrUid === "string"
      ? collectItems().find(entry => entry.uid === itemOrUid)
      : itemOrUid;
    if (!isRecord(item) || !CATEGORIES.includes(item.category)) {
      throw new Error(msg("badResult"));
    }

    if (item.category === "view") {
      if (item.id === "term-dates") {
        window.PlannerNav.termDates();
      } else if (item.id === "study-knowledge") {
        window.Learn?.showTab("knowledge");
      } else if (item.id === "books") {
        if (!window.CourseBooks?.available()) return false;
        openView("academics");
        window.CourseBooks.focus();
      } else if (item.id === "lab-sheets") {
        openView("laboratory");
        window.LabSheets?.focus();
      } else if (item.id === "programming-numeric" || item.id === "programming-cpp") {
        window.ProgrammingLabs?.select(item.id.slice("programming-".length), false);
        openView("programming");
      } else {
        openView(item.id);
      }
      return true;
    }

    if (item.category === "engineering") {
      openView("engineering");
      const select = $("engineering-tool");
      if (select) {
        select.value = item.id;
        select.dispatchEvent(new Event("change"));
      }
      const panel = document.querySelector('[data-engineering-panel]:not([hidden])');
      const candidates = panel?.querySelectorAll?.("input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])") || [];
      for (const candidate of candidates) {
        if (!candidate.closest?.("[hidden]") && focusElement(candidate)) break;
      }
      return true;
    }

    if (item.category === "course") {
      if (window.Study?.selectCourse?.(item.sem, item.code)) {
        openView("study");
        window.Learn?.showTab?.("sections");
        focusElement($("study-course"));
        return true;
      }
      const activeSem = window.BUET_CATALOG?.active?.() || "";
      if (item.sem && activeSem !== item.sem) {
        const semSel = $("semester-select");
        if (semSel) {
          semSel.value = item.sem;
          semSel.dispatchEvent(new Event("change"));
        } else {
          window.__BSD_ROUTINE_HOOK__?.switchSemester?.(item.sem);
        }
      }
      openView("assessments");
      const card = [...document.querySelectorAll(".course-assess-card")].find(node => node.dataset.course === item.code);
      if (card) {
        card.tabIndex = -1;
        focusElement(card);
        card.scrollIntoView?.({ block: "nearest" });
      }
      return true;
    }

    if (item.category === "notebook") {
      if (window.Notebooks?.open?.(item.id)) return true;
      openView("notebooks");
      return true;
    }

    if (item.category === "deck") {
      openView("practice");
      document.querySelector('[data-exam-tab="revision"]')?.click();
      document.querySelector('[data-rev-tab="workspace"]')?.click();
      const semFilter = $("rev-filter-sem");
      const courseFilter = $("rev-filter-course");
      if (semFilter && semFilter.value !== "") {
        semFilter.value = "";
        semFilter.dispatchEvent(new Event("change"));
      }
      if (courseFilter && courseFilter.value !== "") {
        courseFilter.value = "";
        courseFilter.dispatchEvent(new Event("change"));
      }
      const decks = window.RevisionCards?.listDecks?.() || [];
      const index = decks.findIndex(d => d.id === item.id);
      const buttons = [...document.querySelectorAll("#rev-deck-list .rev-deck-row .dashboard-link")];
      const targetBtn = index >= 0 && buttons[index] ? buttons[index] : buttons.find(b => b.textContent === item.title);
      targetBtn?.click();
      return true;
    }

    return false;
  }

  // ── Accessible Dialog UI ──
  let dialogOpen = false;
  let results = [];
  let activeIndex = -1;
  let lastFocus = null;

  function ensureDialog() {
    let dialog = $("command-palette-dialog");
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.id = "command-palette-dialog";
    dialog.className = "planner-dialog cmd-palette-dialog";
    dialog.setAttribute("aria-labelledby", "cmd-palette-title");
    draw(dialog, page("dialog", {}), () => {});
    document.body?.appendChild?.(dialog);
    return dialog;
  }

  function handleListAction([action, index]) {
    if (action !== "pick") return;
    const chosen = results[Number(index)];
    if (!chosen) return;
    close();
    jumpTo(chosen);
  }

  function paintList() {
    const list = $("cmd-palette-results");
    const input = $("cmd-palette-input");
    const status = $("cmd-palette-status");
    if (!list || !input) return null;
    const view = page("results", { items: results, activeIndex });
    if (status) status.textContent = view.status;
    draw(list, view.rows, handleListAction);
    if (view.activeId) {
      input.setAttribute("aria-activedescendant", view.activeId);
      list.children[activeIndex]?.scrollIntoView?.({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
    return view;
  }

  function renderResults(queryOverride) {
    const input = $("cmd-palette-input");
    const list = $("cmd-palette-results");
    const status = $("cmd-palette-status");
    if (!input || !list) return;

    const query = typeof queryOverride === "string"
      ? queryOverride
      : (typeof input.value === "string" ? input.value : "");

    try {
      results = search(query);
      activeIndex = results.length ? 0 : -1;
      paintList();
    } catch (err) {
      if (status) status.textContent = err.message;
      draw(list, [], handleListAction);
    }
  }

  function open(initialQuery = "") {
    if (typeof initialQuery !== "string") throw new Error(msg("badQuery"));
    const dialog = ensureDialog();
    bindDialogEvents(dialog);
    if (!dialogOpen) lastFocus = document.activeElement;
    dialogOpen = true;
    const input = $("cmd-palette-input");
    if (input) input.value = initialQuery;
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.open = true;
      dialog.hidden = false;
    }
    renderResults(initialQuery);
    input?.focus?.();
    input?.select?.();
    return true;
  }

  function close() {
    const dialog = $("command-palette-dialog");
    dialogOpen = false;
    if (dialog) {
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      else {
        dialog.open = false;
        dialog.hidden = true;
      }
    }
    if (lastFocus && document.contains?.(lastFocus)) {
      lastFocus.focus?.({ preventScroll: true });
    }
    lastFocus = null;
  }

  function bindDialogEvents(dialog) {
    if (!dialog || dialog.dataset?.bound === "1") return;
    if (dialog.dataset) dialog.dataset.bound = "1";

    $("cmd-palette-close")?.addEventListener("click", close);
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener("click", event => {
      if (event.target === dialog) close();
    });

    const input = $("cmd-palette-input");
    input?.addEventListener("input", () => renderResults());
    input?.addEventListener("keydown", event => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!results.length) return;
        activeIndex = page("step", { count: results.length, activeIndex, key: event.key });
        paintList();
      } else if (event.key === "Enter") {
        if (activeIndex >= 0 && results[activeIndex]) {
          event.preventDefault();
          const chosen = results[activeIndex];
          close();
          jumpTo(chosen);
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
  }

  function init() {
    const dialog = $("command-palette-dialog");
    const label = dialog?.querySelector(".cmd-palette-search-label span");
    if (label) label.textContent = META.searchLabel;
    if (dialog) bindDialogEvents(dialog);
    document.addEventListener("planner:books-availability", () => {
      if (dialogOpen) renderResults();
    });

    for (const btn of document.querySelectorAll("[data-command-palette]")) {
      btn.addEventListener("click", () => open(""));
    }

    document.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
          typeof event.key === "string" && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialogOpen) close();
        else open("");
      }
    });
  }

  window.CommandPalette = Object.freeze({
    CATEGORIES,
    CATEGORY_LABELS,
    ENGINEERING_TOOLS,
    collectItems,
    search,
    jumpTo,
    open,
    close,
    isOpen: () => dialogOpen,
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
