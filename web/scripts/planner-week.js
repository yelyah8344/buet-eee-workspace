/* The Dashboard's week board. Blood draws it (blood/dashboard.blood); this file measures the page and keeps the pick.
   Styles: planner-spatial.css, .week-board. Read-only: PlannerTools owns the timetable. */
(function () {
  "use strict";
  const tools = window.PlannerTools;
  let target, input, actions, stamp = "", picked = null, width = 0;

  function weekPlan(snapshot, today) {
    const { days, from, to, count } = tools.weekBoard(snapshot, today);
    return { days, from, to, count };
  }

  function build(pressed) {
    const clock = new Date();
    const result = window.PlannerView.ask("week", { ...input, width, picked, pressed, minute: clock.getHours() * 60 + clock.getMinutes() });
    picked = result.picked;
    window.PlannerView.draw(target, result.view, ([name, value, id, index], event) => {
      if (name === "pick") {
        build({ date: value, id });
        if (id) window.PlannerNav.showClassPanel(input.days.find(day => day.date === value).classes[index], event.target.closest("button"));
      }
      else if (name === "course") actions.openCourse(value, false);
      else actions.openView(value);
    });
  }

  function render(element, snapshot, today, nextActions) {
    if (!element || !window.ResizeObserver) return;
    actions = nextActions;
    const { picked: first, ...plan } = tools.weekBoard(snapshot, today);
    const note = window.TermCalendar?.weekNote(snapshot.sem, plan.days[0].date) || "";
    const next = { ...plan, today, note, sem: snapshot.sem, routine: snapshot.routine.length > 0,
      courses: snapshot.courses.map(({ code, name, theory }) => ({ code, name, theory })) };
    const nextStamp = JSON.stringify(next);
    if (nextStamp === stamp) return;
    stamp = nextStamp;
    input = next;
    picked = { date: first, id: "" };
    const fresh = !target;
    target = element;
    build();
    if (!fresh) return;
    const scene = target.querySelector(".week-board-scene");
    new ResizeObserver(() => {
      if (!scene.clientWidth || scene.clientWidth === width) return;
      width = scene.clientWidth;
      build();
    }).observe(scene);
  }

  window.PlannerWeek = Object.freeze({ render, weekPlan });
})();
