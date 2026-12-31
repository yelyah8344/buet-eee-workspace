(function (window) {
  "use strict";

  const core = window.PlannerBlood;
  const lists = ["routine", "changes", "events", "marks", "assignments"];
  function fail(message) { throw new Error(message); }

  // These two still need the term calendar and the Assistant's wording.
  const edits = {
    set_class_dates(draft, change) {
      const calendar = window.TermCalendar;
      if (!calendar) throw new Error("Class dates are not available here.");
      draft.termDates = calendar.withClassDates(draft.termDates, draft.sem, change);
      const dates = calendar.classDates(draft.sem, draft.termDates);
      if (!dates) return "Class dates removed. The routine repeats every week again.";
      return (change.clear ? "Back to the BUET dates" : "Class dates") + " \u00b7 " + dates.start + " to " + dates.end +
        (dates.breakStart ? " \u00b7 break " + dates.breakStart + " to " + dates.breakEnd : " \u00b7 no break");
    },
    delete_record: (draft, action) => window.AssistantEdits.delete_record(draft, action)
  };

  // Blood checks one action and returns its receipt with the five edited lists.
  function edit(draft, action, env, ids) {
    const calendar = window.TermCalendar;
    while (ids.length < 2) ids.push(env.uid());
    const input = { sem: draft.sem, courses: draft.courses, action, today: env.today, confirmDelete: Boolean(env.confirmDelete),
      held: !calendar || !env.tools.validDate(action.originalDate) || calendar.isClassDay(draft.sem, action.originalDate, draft.termDates),
      uids: ids };
    for (const field of lists) input[field] = draft[field];
    const result = core.records(core.planner_edit, input);
    if (!result) fail("The saved planner data could not be read, so nothing was changed.");
    if (result.error) fail(result.error);
    ids.splice(0, result.used);
    for (const field of lists) draft[field] = result[field];
    return result.receipt;
  }

  function apply(snapshot, changes, actions, env) {
    if (!Array.isArray(actions) || actions.length < 1 || actions.length > 6) {
      fail("Please send up to six planner changes at a time.");
    }
    const draft = structuredClone({ ...snapshot, changes });
    const ids = []; // unused ones go to the next action, so a replayed change gets the same ids
    const receipt = actions.map(action => {
      if (!action || typeof action !== "object") fail("I couldn't read the requested change.");
      return (Object.hasOwn(edits, action.type) && edits[action.type] || edit)(draft, action, env, ids);
    });
    return {draft, receipt};
  }

  function changeIds(id) {
    let index = 0;
    return () => id + "-" + index++;
  }

  window.PlannerActions = {apply, changeIds};
})(typeof window === "undefined" ? globalThis : window);
