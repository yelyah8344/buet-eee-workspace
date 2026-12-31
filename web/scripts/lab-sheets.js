(function () {
  "use strict";

  const LAST = "planner:lab-sheets:last";
  // The sheets themselves are listed only after sign-in; which courses have any is not a secret.
  const COURSES = ["EEE 102", "CSE 110", "EEE 106", "PHY 102", "CHEM 114", "EEE 202", "EEE 212", "EEE 206", "EEE 208", "ME 268", "EEE 306", "EEE 310", "EEE 312"];
  const has = code => COURSES.includes(code);
  const activeSem = () => window.BUET_CATALOG?.active?.() || "";
  const ownTerm = () => window.BUET_CATALOG?.SEMESTERS[activeSem()]?.label || "";
  const noSheets = term => "There are no lab sheets for " + term + " yet. Your readings and report still work.";
  const $ = id => document.getElementById(id);

  function readLast() {
    let last;
    try { last = JSON.parse(localStorage.getItem(LAST)); } catch { /* unreadable: start from the student's own term */ }
    // A choice made in an earlier term does not carry over to the student's new one.
    return last && (!ownTerm() || last.term === ownTerm() || last.sem === activeSem()) ? last : { term: ownTerm() };
  }
  function saveLast(choice) {
    try { localStorage.setItem(LAST, JSON.stringify({ ...choice, sem: activeSem() })); } catch { /* the picker still works */ }
  }

  function groupIndex(entries) {
    const terms = new Map();
    if (!Array.isArray(entries)) return terms;
    // blood/pages.blood keeps the entries that name a real sheet in its own course folder.
    for (const at of window.PlannerBlood.ask("pages_tool", "sheets", { entries })) {
      const sheet = entries[at];
      if (!terms.has(sheet.term)) terms.set(sheet.term, new Map());
      const courses = terms.get(sheet.term);
      if (!courses.has(sheet.course)) courses.set(sheet.course, new Map());
      const groups = courses.get(sheet.course);
      if (!groups.has(sheet.group)) groups.set(sheet.group, []);
      groups.get(sheet.group).push(sheet);
    }
    return terms;
  }

  function resolveSelection(index, last = {}) {
    const terms = [...index.keys()];
    const term = index.has(last.term) ? last.term : terms[0];
    const termCourses = index.get(term);
    const courses = termCourses ? [...termCourses.keys()] : [];
    const course = termCourses?.has(last.course) ? last.course : courses[0];
    const groups = termCourses?.get(course) ?? new Map();
    const sheets = [...groups.values()].flat();
    const savedFile = typeof last.file === "string" ? last.file.replace(/^handbooks\//, "") : "";
    const sheet = sheets.find(entry => entry.file.replace(/^handbooks\//, "") === savedFile) ?? sheets[0];
    return { terms, term, courses, course, groups, sheet };
  }

  let loading, account, renderLast, currentSheet = null;
  const current = () => currentSheet ? { ...currentSheet } : null;
  const notifyPick = () => document.dispatchEvent(new CustomEvent("lab-sheets:pick", { detail: current() }));

  function load() {
    if (!loading) {
      account ??= new AbortController();
      const { signal } = account;
      loading = loadCard(signal).then(card => {
        if (!card && !signal.aborted) loading = null;
        return card;
      });
    }
    return loading;
  }

  async function loadCard(signal) {
    const card = $("lab-sheets");
    if (!card) return null;
    let index;
    try {
      index = groupIndex(await window.PlannerAccount?.fetchLabSheets({ signal }));
    } catch {
      return null;
    }
    if (!index.size || signal.aborted) return null;

    const term = $("lab-sheets-term");
    const course = $("lab-sheets-course");
    const experiment = $("lab-sheets-experiment");
    const open = $("lab-sheets-open");
    const download = $("lab-sheets-download");
    const status = $("lab-sheets-status");
    let selection;

    function render(last) {
      selection = resolveSelection(index, last);
      const own = ownTerm();
      term.replaceChildren(...(own && !index.has(own) ? [...selection.terms, own].sort() : selection.terms).map(label => new Option(label)));
      const empty = !!own && last.term === own && !index.has(own);
      course.disabled = experiment.disabled = open.disabled = download.disabled = empty;
      if (empty) {
        currentSheet = null;
        term.value = own;
        course.replaceChildren();
        experiment.replaceChildren();
        saveLast({ term: own });
        status.textContent = noSheets(own) + " Pick another term to see its sheets.";
        notifyPick();
        return;
      }
      term.value = selection.term;
      course.replaceChildren(...selection.courses.map(label => new Option(label)));
      course.value = selection.course;
      experiment.replaceChildren();
      for (const [group, sheets] of selection.groups) {
        const options = sheets.map(sheet => new Option(sheet.title, sheet.file));
        if (group) {
          const optgroup = document.createElement("optgroup");
          optgroup.label = group;
          optgroup.append(...options);
          experiment.append(optgroup);
        } else {
          experiment.append(...options);
        }
      }
      const file = selection.sheet.file;
      currentSheet = { course: selection.sheet.course, title: selection.sheet.title };
      experiment.value = file;
      status.textContent = "";
      saveLast({ term: term.value, course: course.value, file });
      notifyPick();
    }

    term.onchange = () => render({ term: term.value });
    course.onchange = () => render({ term: term.value, course: course.value });
    experiment.onchange = () => render({ term: term.value, course: course.value, file: experiment.value });
    async function readSheet(save) {
      const sheet = selection.sheet;
      open.disabled = download.disabled = true;
      status.textContent = save ? "Downloading PDF…" : "Opening PDF…";
      try {
        const data = await window.PlannerAccount.fetchLabSheets({ file: "handbooks/" + sheet.file.replace(/^handbooks\//, ""), signal });
        if (signal.aborted) return;
        if (!data) throw new Error("PDF unavailable");
        if (selection.sheet !== sheet || !card.closest(".view.active")) return;
        const fileName = "buet-lab-sheet-" + sheet.file.split("/").pop();
        if (save) {
          const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
          const release = () => URL.revokeObjectURL(url);
          signal.addEventListener("abort", release, { once: true });
          setTimeout(() => { release(); signal.removeEventListener("abort", release); }, 30000);
          const link = document.createElement("a");
          link.href = url;
          link.download = fileName;
          link.click();
        } else {
          await window.PlannerHandbookReader.open({
            title: sheet.course + " · " + sheet.title,
            fileName,
            data,
            signal,
          });
        }
        if (!signal.aborted) status.textContent = "";
      } catch {
        if (!signal.aborted && selection.sheet === sheet) status.textContent = "Could not load this lab sheet. Check your connection and BUET EEE sign-in.";
      } finally {
        if (!signal.aborted) open.disabled = download.disabled = course.disabled; // still off for a term without sheets
      }
    }
    open.onclick = () => void readSheet(false);
    download.onclick = () => void readSheet(true);

    renderLast = () => render(readLast());
    renderLast();
    card.hidden = false;
    return card;
  }

  // Opens the sheets, on one course's when given: { term: "L-2 T-2", course: "EEE 206" }. The choice is
  // saved first, so it is still there after signing in.
  async function focus(want) {
    if (want) {
      const last = readLast();
      if (last.term !== want.term || last.course !== want.course) {
        saveLast(want);
        renderLast?.();
      }
      window.LabDeck?.show("sheet");
    }
    const card = await load();
    if (!card?.closest(".view.active")) return;
    window.LabDeck?.show("sheet");
    card.focus();
  }

  // Signed out, a term without sheets says so instead of only asking for a sign-in.
  function sayTerm() {
    const text = $("lab-signed-out-text");
    if (!text) return;
    text.dataset.sheets ??= text.textContent;
    const courses = window.BUET_CATALOG?.SEMESTERS[activeSem()]?.courses || [];
    text.textContent = !courses.length || courses.some(course => has(course.code)) ? text.dataset.sheets
      : noSheets(ownTerm()) + " To open another term's sheets, sign in with your BUET EEE account in Settings.";
  }

  document.addEventListener("planner:view", event => {
    if (event.detail !== "laboratory") return;
    sayTerm();
    renderLast?.();
    load();
  });
  $("semester-select")?.addEventListener("change", () => { sayTerm(); renderLast?.(); });
  document.addEventListener("planner:account-session", () => {
    account?.abort();
    account = loading = renderLast = currentSheet = null;
    const card = $("lab-sheets");
    if (!card) return;
    card.hidden = true;
    if (card.closest(".view.active")) void load();
  });
  window.LabSheets = Object.freeze({ has, groupIndex, resolveSelection, focus, current });
})();
