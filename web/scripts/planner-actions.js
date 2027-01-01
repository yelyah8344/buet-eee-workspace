(function (window) {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });

  const core = window.PlannerBlood;
  const lists = ["routine", "changes", "events", "marks", "assignments"];
  function fail(message) { throw new Error(message); }

  // These two still need the term calendar and the Assistant's wording.
  const edits = {
    set_class_dates(draft, change) {
      const calendar = window.TermCalendar;
      if (!calendar) throw new Error(say("noClassDates"));
      draft.termDates = calendar.withClassDates(draft.termDates, draft.sem, change);
      const dates = calendar.classDates(draft.sem, draft.termDates);
      if (!dates) return say("classDatesRemoved");
      return say("classDates", { clear: Boolean(change.clear), start: dates.start, end: dates.end,
        breakStart: dates.breakStart || "", breakEnd: dates.breakEnd || "" });
    },
    delete_record: (draft, action) => window.AssistantEdits.delete_record(draft, action)
  };

  // Blood checks one action and returns its receipt with the five edited lists.
  function edit(draft, action, env, ids) {
    const calendar = window.TermCalendar;
    while (ids.length < 2) ids.push(env.uid());
    const input = { sem: draft.sem, courses: draft.courses, action, today: env.today, confirmDelete: Boolean(env.confirmDelete),
      turn: calendar && env.tools.validDate(action.originalDate) ? calendar.classTurn(draft.sem, action.originalDate, draft.termDates) : -1,
      uids: ids };
    for (const field of lists) input[field] = draft[field];
    const result = core.records(core.planner_edit, input);
    if (!result) fail(say("plannerUnreadable"));
    if (result.error) fail(result.error);
    ids.splice(0, result.used);
    for (const field of lists) draft[field] = result[field];
    return result.receipt;
  }

  function apply(snapshot, changes, actions, env) {
    if (!Array.isArray(actions) || actions.length < 1 || actions.length > 6) {
      fail(say("sixChanges"));
    }
    const draft = structuredClone({ ...snapshot, changes });
    const ids = []; // unused ones go to the next action, so a replayed change gets the same ids
    const receipt = actions.map(action => {
      if (!action || typeof action !== "object") fail(say("badChange"));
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
