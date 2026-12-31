/* Accessible Ctrl+K command palette: read-only jump across views, Engineering Tools panels,
   courses, notes, and flashcard decks. Stores nothing. */
(function () {
  "use strict";

  const MAX_QUERY = 200;
  const MAX_ITEMS = 2000;
  const DEFAULT_LIMIT = 40;

  const CATEGORIES = Object.freeze([
    "view",
    "engineering",
    "course",
    "notebook",
    "deck",
  ]);

  const CATEGORY_LABELS = Object.freeze({
    view: "View",
    engineering: "Engineering Tool",
    course: "Course",
    notebook: "Notes",
    deck: "Flashcard Deck",
  });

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

  const ENGINEERING_TOOLS = Object.freeze([
    { id: "circuitlab", label: "PSpice 9.2", subject: "Circuits", keywords: "circuit lab schematic simulator" },
    { id: "acpower", label: "AC power", subject: "Circuits", keywords: "Three-phase loads Power factor correction wye delta star capacitor" },
    { id: "resistors", label: "Resistors", subject: "Circuits", keywords: "Colour code Standard values E12 E24 E96 divider" },
    { id: "math", label: "Math solver", subject: "Mathematics", keywords: "integrate derivative integral solve roots plot differential equations ODE wolfram Taylor Maclaurin curvature tangent normal beta gamma curl divergence gradient Cauchy Riemann Euler PDE wave transport MATH 157 159 257" },
    { id: "matrix", label: "Matrices", subject: "Mathematics", keywords: "determinant inverse eigenvalues eigenvectors linear system ref rref echelon gaussian elimination cayley hamilton polynomial rank nullity bases kernel range gram schmidt qr lu projection least squares quadratic form diagonalization transpose trace adjugate cramer" },
    { id: "complex", label: "Complex numbers", subject: "Mathematics", keywords: "phasor polar rectangular" },
    { id: "stats", label: "Statistics and probability", subject: "Mathematics", keywords: "normal binomial poisson regression" },
    { id: "transformer", label: "Transformer", subject: "Machines", keywords: "OC SC open short circuit tests" },
    { id: "dcmachine", label: "DC machine", subject: "Machines", keywords: "shunt separately excited motor generator" },
    { id: "induction", label: "Induction motor", subject: "Machines", keywords: "Thevenin torque slip" },
    { id: "syncmachine", label: "Synchronous machine", subject: "Machines", keywords: "round rotor generator motor" },
    { id: "perunit", label: "Per-unit", subject: "Power systems", keywords: "base change" },
    { id: "txline", label: "Transmission line", subject: "Power systems", keywords: "ABCD" },
    { id: "fault", label: "Faults", subject: "Power systems", keywords: "sequence networks symmetrical" },
    { id: "loadflow", label: "Load flow", subject: "Power systems", keywords: "Newton-Raphson power flow" },
    { id: "powerelec", label: "Rectifiers and converters", subject: "Power electronics", keywords: "Rectifiers Buck and boost thyristor SCR firing angle DC-DC" },
    { id: "signals", label: "Signals and filters", subject: "Signals", keywords: "Spectrum Convolution Sampling FIR filter DSP DFT FFT aliasing" },
    { id: "controls", label: "Control systems", subject: "Control", keywords: "Second order Transfer function State space PID Bode root locus step response" },
    { id: "logicsim", label: "Logic simulator", subject: "Digital", keywords: "Gates Flip-flops truth table sequential combinational" },
    { id: "kmap", label: "K-map", subject: "Digital", keywords: "Karnaugh Boolean minimiser" },
    { id: "numconv", label: "Number converter", subject: "Digital", keywords: "binary hexadecimal octal BCD Gray" },
    { id: "modulate", label: "Modulation", subject: "Communication", keywords: "Waveforms Bit errors AM FM BPSK QPSK QAM BER" },
    { id: "infotheory", label: "Information theory", subject: "Communication", keywords: "entropy capacity Huffman" },
    { id: "smith", label: "Smith chart", subject: "Electromagnetics", keywords: "impedance matching" },
    { id: "fieldmap", label: "Field map", subject: "Electromagnetics", keywords: "point charge line current" },
    { id: "antenna", label: "Antennas", subject: "Electromagnetics", keywords: "dipole linear array pattern" },
    { id: "devices", label: "Semiconductors", subject: "Devices", keywords: "PN junction Carriers and Fermi level diode depletion built-in potential doping" },
    { id: "reference", label: "Units, constants and formulas", subject: "Reference", keywords: "Units Constants Formulas converter scientific CODATA SI" },
  ]);

  const $ = id => document.getElementById(id);
  const el = (tag, text = "", className = "") =>
    Object.assign(document.createElement(tag), { textContent: text, className });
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
    return source.map(v => ({
      uid: "view:" + v.id,
      category: "view",
      badge: CATEGORY_LABELS.view,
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
      badge: CATEGORY_LABELS.engineering,
      id: t.id,
      title: t.label,
      subtitle: t.subject,
      keywords: t.id + " " + t.label + " " + t.subject + " engineering tool " + t.keywords,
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
        const term = info.label || sem;
        const kind = course.theory ? "Theory" : "Sessional";
        out.push({
          uid: "course:" + sem + ":" + course.code,
          category: "course",
          badge: CATEGORY_LABELS.course,
          id: course.code,
          sem,
          code: course.code,
          title: course.code + " - " + (course.name || course.code),
          subtitle: term + (sem === activeSem ? " (Active term)" : "") + " · " + kind,
          keywords: [sem, term, course.code, course.code.replace(/\s+/g, ""), course.name, kind].filter(Boolean).join(" "),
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
      badge: CATEGORY_LABELS.notebook,
      id: note.id,
      sem: note.sem,
      course: note.course || "",
      title: note.title || "Untitled page",
      subtitle: [note.course || "General", semLabel(note.sem)].filter(Boolean).join(" · "),
      keywords: [note.title, note.course, note.sem, semLabel(note.sem), (note.body || "").slice(0, 120)].filter(Boolean).join(" "),
    }));
  }

  function collectDecks() {
    if (typeof window.RevisionCards?.listDecks !== "function") return [];
    return window.RevisionCards.listDecks().map(deck => ({
      uid: "deck:" + deck.id,
      category: "deck",
      badge: CATEGORY_LABELS.deck,
      id: deck.id,
      sem: deck.sem,
      course: deck.course,
      title: deck.name,
      subtitle: [deck.course, semLabel(deck.sem)].filter(Boolean).join(" · "),
      keywords: [deck.name, deck.course, deck.sem, semLabel(deck.sem)].filter(Boolean).join(" "),
    }));
  }

  function collectItems() {
    return [
      ...collectViews(),
      ...(window.CourseBooks?.available() ? [{
        uid: "view:books",
        category: "view",
        badge: CATEGORY_LABELS.view,
        id: "books",
        title: "Books",
        subtitle: "Academics",
        keywords: "books textbooks chapters reading list",
      }] : []),
      {
        uid: "view:lab-sheets",
        category: "view",
        badge: CATEGORY_LABELS.view,
        id: "lab-sheets",
        title: "Lab sheets",
        subtitle: "Laboratory",
        keywords: "lab sheets laboratory experiments pdf",
      },
      ...[["numeric", "Numeric Lab", "matrix numerical plots"], ["cpp", "C/C++ Lab", "clang compiler code"]].map(([tab, title, keywords]) => ({
        uid: "view:programming-" + tab,
        category: "view",
        badge: CATEGORY_LABELS.view,
        id: "programming-" + tab,
        title,
        subtitle: "Programming",
        keywords,
      })),
      ...collectEngineeringTools(),
      ...collectCourses(),
      { uid: "view:study-knowledge", category: "view", badge: CATEGORY_LABELS.view,
        id: "study-knowledge", title: "Notes from lessons", subtitle: "Notes", keywords: "knowledge my notes graph" },
      ...collectNotebooks(),
      ...collectDecks(),
    ].slice(0, MAX_ITEMS);
  }

  // Ranking and limits are in blood/pages.blood. Equal scores go by title, as this language sorts them.
  function search(query = "", options = {}) {
    if (!isRecord(options)) throw new Error("Search options must be an object.");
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
      throw new Error("Choose a valid search result to open.");
    }

    if (item.category === "view") {
      if (item.id === "study-knowledge") {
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

    const head = el("div", "", "cmd-palette-head");
    const title = el("h2", "Quick jump", "cmd-palette-heading");
    title.id = "cmd-palette-title";
    const closeBtn = el("button", "Close", "planner-button");
    closeBtn.type = "button";
    closeBtn.id = "cmd-palette-close";
    head.append(title, closeBtn);

    const label = document.createElement("label");
    label.className = "cmd-palette-search-label";
    label.append(el("span", "Search views, tools, courses, notes, and flashcard decks"));
    const input = document.createElement("input");
    input.id = "cmd-palette-input";
    input.type = "search";
    input.maxLength = MAX_QUERY;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = "Type a view, tool, course code, note, or deck";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "cmd-palette-results");
    label.append(input);

    const status = el("p", "", "cgpa-hint");
    status.id = "cmd-palette-status";
    status.setAttribute("role", "status");

    const list = el("ul", "", "cmd-palette-results");
    list.id = "cmd-palette-results";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Search results");

    dialog.append(head, label, status, list);
    document.body?.appendChild?.(dialog);
    return dialog;
  }

  function syncSelection() {
    const list = $("cmd-palette-results");
    const input = $("cmd-palette-input");
    if (!list || !input) return;
    const options = [...list.children];
    options.forEach((opt, idx) => {
      const selected = idx === activeIndex;
      opt.setAttribute("aria-selected", String(selected));
      if (selected) opt.scrollIntoView?.({ block: "nearest" });
    });
    if (activeIndex >= 0 && options[activeIndex]) {
      input.setAttribute("aria-activedescendant", options[activeIndex].id);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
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
      if (status) {
        status.textContent = results.length
          ? results.length + (results.length === 1 ? " result" : " results") + " (Enter to jump, Up/Down to move)"
          : "No matching views, tools, courses, or items.";
      }
      list.replaceChildren(...results.map((item, idx) => {
        const li = el("li", "", "cmd-palette-item");
        li.id = "cmd-palette-opt-" + idx;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(idx === activeIndex));
        const copy = el("div", "", "cmd-palette-copy");
        copy.append(el("span", item.title, "cmd-palette-title"), el("span", item.subtitle, "cmd-palette-sub"));
        li.append(copy, el("span", item.badge, "cmd-palette-badge"));
        li.addEventListener("click", () => {
          close();
          jumpTo(item);
        });
        return li;
      }));
      syncSelection();
    } catch (err) {
      if (status) status.textContent = err.message;
      list.replaceChildren();
    }
  }

  function open(initialQuery = "") {
    if (typeof initialQuery !== "string") throw new Error("Initial query must be text.");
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
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (!results.length) return;
        activeIndex = (activeIndex + 1) % results.length;
        syncSelection();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (!results.length) return;
        activeIndex = (activeIndex - 1 + results.length) % results.length;
        syncSelection();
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
    if (label) label.textContent = "Search views, tools, courses, notes, and flashcard decks";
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
