/* Tentative BUET term dates, with the student's own corrections.
   Every date is a plain local "YYYY-MM-DD" string; the day arithmetic belongs to PlannerTools. */
(function (window) {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });
  const KEY = "bsd_term_calendar_v1"; // { L2T2: { classes1: ["2027-01-02", "2027-02-26"] } }, changed rows only
  // A term without a break keeps one "classes" row in place of classes1, break and classes2.
  const tools = window.PlannerTools;
  const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const view = window.PlannerView; // absent on the server, which only uses the dates

  // `week` is what the routine calls a week inside that period; `from` and `to` bound a correction.
  const TERMS = window.PlannerBlood.ask("screen_tool", "fixed", { name: "termDates" });

  const OWN = { from: "2020-01-01", to: "2049-12-31" }; // bounds for a term without its own notice
  // Every level follows the same BUET calendar this term, so a term without its own notice uses this one.
  // shortcut: the July 2026 term only, replace the dates in fixed_lists.blood before the next term begins on 2027-07-10
  const noticeFor = sem => TERMS[sem] || (/^L[1-4]T[12]$/.test(sem) ? { ...TERMS.L2T2, ...OWN } : null);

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
    const term = noticeFor(sem) || OWN;
    return {
      published: !!term.rows, lower: term.from, upper: term.to,
      rows: term.rows || TERMS.L2T2.rows, fixes: all[sem] || {}
    };
  }

  const rowsFor = (sem, all) => core.records(core.calendar_rows, termInput(sem, all));
  const query = (op, sem, date, all) => core.records(core.calendar_action, { ...termInput(sem, all), op, date });
  const classDates = (sem, all) => query("bounds", sem, "", all);
  const classTurn = (sem, date, all) => query("turn", sem, date, all);
  const isClassDay = (sem, date, all) => query("day", sem, date, all);

  function withClassDates(all, sem, change) {
    const fixes = core.records(core.calendar_action, { ...termInput(sem, all), op: "edit", change });
    if (typeof fixes === "string") throw new Error(fixes);
    if (!fixes) throw new Error(say("classDatesFailed"));
    const next = { ...all };
    delete next[sem];
    if (Object.keys(fixes).length) next[sem] = fixes;
    return next;
  }

  // Blood returns calendar days. Only the host knows the user's date locale.
  const localize = value => value.replace(/\d{4}-\d{2}-\d{2}/g, day => tools.dateLabel(day));
  const weekNote = (sem, saturday) => localize(query("week", sem, saturday));
  function summary(sem, today) {
    if (!noticeFor(sem)) return [];
    return query("summary", sem, today).map(item => ({ ...item, detail: localize(item.detail) }));
  }

  function render(sem, label, today) {
    const input = { ...termInput(sem), periods: rowsFor(sem), now: classDates(sem), label, today };
    const screen = view.ask("termCalendar", input);
    const dialog = document.getElementById("term-calendar");
    const list = document.getElementById("routine-dates");
    view.draw(list, screen.page, ([action, edit]) => {
      if (action === "reset") return finish({}, list);
      view.replace(dialog, view.ask("termCalendar", { ...input, edit }).editor, () => dialog.close());
      dialog.onsubmit = submit;
      dialog.showModal();
      dialog.querySelector("input[name='" + edit + "']")?.focus();
    });
    function finish(fixes, target) {
      const next = saved();
      if (Object.keys(fixes).length) next[sem] = fixes;
      else delete next[sem];
      if (!store(next)) {
        (target.querySelector("output") || document.getElementById("routine-fact")).textContent = view.ask("tcSaveError", {});
        return;
      }
      dialog.close();
      document.dispatchEvent(new Event("planner:routine-changed"));
    }
    function submit(event) {
      event.preventDefault();
      const form = event.target;
      const result = view.ask("tcSubmit", { ...input, values: Object.fromEntries(new FormData(form)) });
      const error = form.querySelector("output");
      for (const field of form.querySelectorAll("[aria-invalid]")) {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-describedby");
      }
      error.textContent = result.problem || "";
      if (result.problem) {
        if (result.field) {
          const field = form.elements[result.field];
          for (const [name, value] of Object.entries(result.attrs)) field.setAttribute(name, value);
          field.focus();
        }
        return;
      }
      try {
        finish(result.change ? withClassDates(saved(), sem, result.change)[sem] || {} : result.fixes, form);
      } catch (problem) { error.textContent = problem.message; }
    }
    return screen.headline;
  }

  window.TermCalendar = Object.freeze({
    KEY, saved, classDates, isClassDay, classTurn, withClassDates, render,
    weekNote, summary, rowsFor,
    getBackup: () => ({ terms: saved() }),
    restoreBackup: raw => isRecord(raw?.terms) && store(normalize(raw.terms)),
  });
})(typeof window === "undefined" ? globalThis : window);
