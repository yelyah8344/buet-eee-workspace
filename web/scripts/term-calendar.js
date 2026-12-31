/* Tentative BUET term dates, with the student's own corrections.
   Every date is a plain local "YYYY-MM-DD" string; the day arithmetic belongs to PlannerTools. */
(function (window) {
  "use strict";
  const KEY = "bsd_term_calendar_v1"; // { L2T2: { classes1: ["2027-01-02", "2027-02-26"] } }, changed rows only
  // A term without a break keeps one "classes" row in place of classes1, break and classes2.
  const tools = window.PlannerTools;
  const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const el = (tag, className, text = "") => Object.assign(document.createElement(tag), { className, textContent: text });

  // Terms without published dates are left out, so nothing is shown for them.
  // `week` is what the routine calls a week inside that period; `from` and `to` bound a correction.
  const TERMS = {
    L2T2: { notice: "July 2026", from: "2026-07-01", to: "2027-12-31", rows: [
      { id: "registration", name: "Course registration", deadline: true, start: "2027-01-02", end: "2027-01-15" },
      { id: "late", name: "Registration with a late fee", deadline: true, single: true, start: "2027-01-22", end: "2027-01-22" },
      { id: "addDrop", name: "Add or drop courses", deadline: true, single: true, start: "2027-01-24", end: "2027-01-24" },
      { id: "classes1", name: "Classes", week: "Class week", start: "2027-01-02", end: "2027-02-26" },
      { id: "break", name: "Ramadan and Eid-ul-Fitr break", week: "Break", start: "2027-02-27", end: "2027-03-19" },
      { id: "classes2", name: "Classes after the break", week: "Class week", start: "2027-03-20", end: "2027-04-30" },
      { id: "prep", name: "Preparatory leave and Eid-ul-Adha", week: "Preparatory leave", start: "2027-05-01", end: "2027-05-28" },
      { id: "finals", name: "Term finals", week: "Term finals", start: "2027-05-29", end: "2027-06-23" },
      { id: "next", name: "Next term begins", single: true, start: "2027-07-10", end: "2027-07-10" },
    ] },
  };

  const OWN = { from: "2020-01-01", to: "2049-12-31" }; // bounds for a term without published dates
  const CLASS_ROWS = ["classes", "classes1", "break", "classes2"];

  const core = window.PlannerBlood;
  const normalize = raw => core.records(core.calendar_fixes, raw);

  function saved() {
    try { return normalize(JSON.parse(window.BSDStore.getItem(KEY))); } catch { return {}; }
  }

  function store(next) {
    try {
      if (Object.keys(next).length) window.BSDStore.setItem(KEY, JSON.stringify(next));
      else window.BSDStore.removeItem(KEY);
      return true;
    } catch { return false; } // the store reports it
  }

  function termInput(sem, all = saved()) {
    const term = TERMS[sem] || OWN;
    return {
      published: !!TERMS[sem], lower: term.from, upper: term.to,
      rows: term.rows || TERMS.L2T2.rows, fixes: all[sem] || {}
    };
  }

  const rowsFor = (sem, all) => core.records(core.calendar_rows, termInput(sem, all));
  const query = (op, sem, date, all) => core.records(core.calendar_action, { ...termInput(sem, all), op, date });
  const classDates = (sem, all) => query("bounds", sem, "", all);
  const isClassDay = (sem, date, all) => query("day", sem, date, all);

  function withClassDates(all, sem, change) {
    const fixes = core.records(core.calendar_action, { ...termInput(sem, all), op: "edit", change });
    if (typeof fixes === "string") throw new Error(fixes);
    if (!fixes) throw new Error("Could not update class dates.");
    const next = { ...all };
    delete next[sem];
    if (Object.keys(fixes).length) next[sem] = fixes;
    return next;
  }

  // Blood returns calendar days. Only the host knows the user's date locale.
  const localize = value => value.replace(/\d{4}-\d{2}-\d{2}/g, day => tools.dateLabel(day));
  const weekNote = (sem, saturday) => localize(query("week", sem, saturday));
  function summary(sem, today) {
    if (!TERMS[sem]) return [];
    return query("summary", sem, today).map(item => ({ ...item, detail: localize(item.detail) }));
  }

  const dates = row => row.single ? (row.deadline ? "By " : "About ") + tools.dateLabel(row.end)
    : tools.dateLabel(row.start) + " to " + tools.dateLabel(row.end);

  let dialog, status, body;

  function button(label, action, className = "planner-button") {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function field(label, name, value, term) {
    const wrap = el("label", ""), input = el("input", "");
    input.type = "date";
    input.name = name;
    input.required = true;
    input.min = term.from;
    input.max = term.to;
    input.defaultValue = value;
    wrap.append(el("span", "", label), input);
    return wrap;
  }

  function finish(sem, next, message) {
    if (!store(next)) { status.textContent = "The dates could not be saved."; return; }
    draw(sem);
    status.textContent = message;
    dialog.scrollTop = 0;
    body.querySelector("summary").focus({ preventScroll: true });
    document.dispatchEvent(new Event("planner:routine-changed"));
  }

  function draw(sem) {
    const term = TERMS[sem], rows = rowsFor(sem);
    const list = el("ul", "term-dates");
    for (const row of rows) {
      const item = el("li", "");
      item.append(el("strong", "", row.name), el("span", "", dates(row) + (row.changed ? " (changed by you)" : "")));
      list.append(item);
    }
    const form = el("form", ""), error = el("output", "term-error"), actions = el("div", "planner-actions");
    error.id = "term-calendar-error";
    error.setAttribute("aria-live", "polite");
    for (const row of rows) {
      const group = el("fieldset", "");
      group.append(el("legend", "", row.name));
      if (row.single) group.append(field(row.deadline ? "Last day" : "First day", row.id + "-end", row.end, term));
      else {
        const pair = el("div", "form-row");
        pair.append(field("First day", row.id + "-start", row.start, term), field("Last day", row.id + "-end", row.end, term));
        group.append(pair);
      }
      form.append(group);
    }
    const submit = el("button", "", "Save dates");
    submit.type = "submit";
    actions.append(submit);
    if (rows.some(row => row.changed)) actions.append(button("Use the original dates", () => {
      const next = saved();
      delete next[sem];
      finish(sem, next, "The original dates are back.");
    }));
    form.append(error, actions);
    form.addEventListener("submit", event => {
      event.preventDefault();
      error.textContent = "";
      const fixes = {};
      for (const row of rows) {
        const known = term.rows.find(item => item.id === row.id);
        const last = form.elements[row.id + "-end"], first = form.elements[row.id + "-start"] || last;
        last.removeAttribute("aria-invalid");
        last.removeAttribute("aria-describedby");
        if (last.value < first.value) {
          error.textContent = row.name + ": the last day is before the first day.";
          last.setAttribute("aria-invalid", "true");
          last.setAttribute("aria-describedby", error.id);
          last.focus();
          return;
        }
        if (first.value !== known?.start || last.value !== known.end) fixes[row.id] = [first.value, last.value];
      }
      const next = saved();
      delete next[sem];
      if (Object.keys(fixes).length) next[sem] = fixes;
      finish(sem, next, "Dates saved.");
    });
    const edit = el("details", "");
    edit.append(el("summary", "", "Correct a date"), form);
    body.replaceChildren(list, edit);
  }

  function open(sem) {
    if (!TERMS[sem]) return;
    if (!dialog) {
      dialog = el("dialog", "planner-dialog");
      dialog.id = "term-calendar";
      dialog.setAttribute("aria-labelledby", "term-calendar-title");
      const title = el("h3", "", "Term calendar");
      title.id = "term-calendar-title";
      status = el("output", "");
      status.setAttribute("aria-live", "polite");
      body = el("div", "");
      dialog.append(title, el("p", ""), status, body, button("Close", () => dialog.close()));
      dialog.addEventListener("close", () => body.replaceChildren()); // dates typed but not saved are dropped
      document.body.append(dialog);
    }
    dialog.querySelector("p").textContent = "Tentative dates from the BUET notice for the " + TERMS[sem].notice + " term. They can change.";
    status.textContent = "";
    draw(sem);
    dialog.showModal();
  }

  let classDialog;

  // The Routine page's Class dates window.
  function openClasses(sem) {
    classDialog?.remove();
    const term = TERMS[sem] || OWN, now = classDates(sem) || {}, form = el("form", "");
    classDialog = el("dialog", "planner-dialog");
    classDialog.id = "class-dates";
    classDialog.setAttribute("aria-labelledby", "class-dates-title");
    const title = el("h3", "", "Class dates for " + (window.BUET_CATALOG?.SEMESTERS?.[sem]?.label || sem));
    title.id = "class-dates-title";
    const pair = (first, last) => {
      const row = el("div", "form-row");
      row.append(field(...first, term), field(...last, term));
      return row;
    };
    const pause = pair(["Break starts", "breakStart", now.breakStart || ""], ["Break ends", "breakEnd", now.breakEnd || ""]);
    for (const input of pause.querySelectorAll("input")) input.required = false;
    const error = el("output", "term-error"), actions = el("div", "planner-actions"), submit = el("button", "", "Save dates");
    error.setAttribute("aria-live", "polite");
    submit.type = "submit";
    const save = change => {
      try {
        if (!store(withClassDates(saved(), sem, change))) throw new Error("The dates could not be saved.");
      } catch (problem) { error.textContent = problem.message; return; }
      classDialog.close();
      document.dispatchEvent(new Event("planner:routine-changed"));
    };
    actions.append(submit);
    if (CLASS_ROWS.some(id => saved()[sem]?.[id])) actions.append(button(TERMS[sem] ? "Use the BUET dates" : "Remove dates", () => save({ clear: true })));
    actions.append(button("Close", () => classDialog.close()));
    form.append(title, el("p", "", "Weekly classes show only between these days. Extra and moved classes always show."),
      pair(["First day of classes", "start", now.start || ""], ["Last day of classes", "end", now.end || ""]),
      el("p", "", "Leave the break empty if there is none."), pause, error, actions);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const [start, end, breakStart, breakEnd] = ["start", "end", "breakStart", "breakEnd"].map(name => form.elements[name].value);
      if (!breakStart !== !breakEnd) { error.textContent = "Give both the first and the last day of the break."; return; }
      save({ start, end, breakStart, breakEnd, noBreak: !breakStart });
    });
    classDialog.append(form);
    document.body.append(classDialog);
    classDialog.showModal();
  }

  window.TermCalendar = Object.freeze({
    KEY, saved, classDates, isClassDay, withClassDates, openClasses,
    weekNote, summary, open, rowsFor,
    getBackup: () => ({ terms: saved() }),
    restoreBackup: raw => isRecord(raw?.terms) && store(normalize(raw.terms)),
  });
})(typeof window === "undefined" ? globalThis : window);
