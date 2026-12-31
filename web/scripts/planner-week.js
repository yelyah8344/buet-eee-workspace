/* The Dashboard's week: days and hours laid out as a flat board, each class a block on it.
   Press a block or a day for details. Styles: planner-spatial.css, .week-board.
   Read-only: PlannerTools owns the timetable. */
(function () {
  "use strict";
  const tools = window.PlannerTools;
  const el = (tag, className, text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  const minutes = time => { const [h, m] = time.split(":").map(Number); return h * 60 + m; };
  const dayName = (date, style) => new Date(date + "T12:00").toLocaleDateString(undefined, { weekday: style });

  const math = window.PlannerBlood;
  function weekPlan(snapshot, today) {
    const { days, from, to, count } = tools.weekBoard(snapshot, today);
    return { days, from, to, count };
  }

  let scene, board, detail, term, plan, snapshot, today, actions, stamp = "", picked = null;

  const courseOf = code => snapshot.courses.find(course => course.code === code);

  function showPick() {
    const day = plan.days.find(d => d.date === picked.date) || plan.days[0];
    const item = picked.id && day.classes.find(c => c.id === picked.id);
    for (const node of board.querySelectorAll("[data-date]")) {
      node.classList.toggle("is-day", node.dataset.date === day.date);
      node.classList.toggle("is-picked", Boolean(item) && node.dataset.id === item.id);
      node.setAttribute("aria-pressed", String(item ? node.dataset.id === item.id : !node.dataset.id && node.dataset.date === day.date));
    }
    const when = day.date === today ? "Today" : dayName(day.date, "long");
    const copy = el("div", "week-board-copy"), buttons = el("div", "week-board-actions");
    const act = (label, run) => {
      const button = el("button", "week-board-action", label);
      button.type = "button";
      button.addEventListener("click", run);
      buttons.append(button);
    };
    if (item) {
      const course = courseOf(item.course);
      copy.append(el("strong", "", [item.course, course?.name].filter(Boolean).join(" · ")),
        el("span", "", [when, item.start + "–" + item.end, item.place, item.moved ? "Moved" : item.extra ? "Extra class" : ""].filter(Boolean).join(" · ")));
      if (course) act("Marks and attendance", () => actions.openCourse(item.course, false));
    } else if (!plan.count && !snapshot.routine.length) {
      copy.append(el("strong", "", "No classes on the board yet"), el("span", "", "Add your routine from a screenshot and it appears here."));
    } else {
      const n = day.classes.length;
      copy.append(el("strong", "", when), el("span", "", n
        ? n + (n === 1 ? " class, " : " classes, ") + day.classes[0].start + " to " + day.classes.map(c => c.end).sort().at(-1)
        : "No classes"));
    }
    act(snapshot.routine.length ? "Edit routine" : "Add routine", () => actions.openView("routine"));
    detail.replaceChildren(copy, buttons);
  }

  function build() {
    math.withNumbers(9, (ptr, metrics) => drawBoard(ptr, metrics));
  }

  function drawBoard(ptr, metrics) {
    const upright = !!math.week_layout(scene.clientWidth, plan.days.length, plan.to - plan.from, ptr, metrics.length);
    const gutter = { x: metrics[0], y: metrics[1] };
    const cell = { day: metrics[2], hour: metrics[3] };
    const at = (node, day, from, to) => {
      math.week_block(upright, plan.from, day, from, to, ptr, metrics.length);
      ["--x", "--y", "--w", "--h"].forEach((name, i) => node.style.setProperty(name, metrics[i + 5] + "px"));
      return node;
    };
    board.style.height = metrics[4] + "px";
    board.classList.toggle("is-upright", upright);
    const nodes = [el("div", "week-board-floor")];
    nodes[0].style.cssText = `left:${gutter.x}px;top:${gutter.y}px;--hour:${cell.hour}px;--day:${cell.day}px`;
    for (let h = plan.from; h < plan.to; h++) {
      const label = el("span", "week-board-hour", String((h + 11) % 12 + 1));
      label.style.cssText = upright ? `left:0;top:${gutter.y + (h - plan.from) * cell.hour}px` : `top:0;left:${gutter.x + (h - plan.from) * cell.hour}px`;
      nodes.push(label);
    }
    plan.days.forEach((day, i) => {
      const label = el("button", "week-board-day", dayName(day.date, "short"));
      label.type = "button";
      label.dataset.date = day.date;
      label.setAttribute("aria-label", dayName(day.date, "long") + ", " + day.classes.length + " classes");
      label.style.cssText = upright ? `left:${gutter.x + i * cell.day}px;top:0;width:${cell.day}px;height:30px`
        : `left:0;top:${gutter.y + i * cell.day}px;width:${gutter.x}px;height:${cell.day}px`;
      label.addEventListener("click", () => { picked = { date: day.date }; showPick(); });
      nodes.push(label);
      for (const item of day.classes) {
        const block = at(el("button", "week-board-block"), i, minutes(item.start), minutes(item.end));
        block.type = "button";
        block.dataset.date = day.date;
        block.dataset.id = item.id;
        block.classList.toggle("is-lab", courseOf(item.course)?.theory === false);
        block.setAttribute("aria-label", [item.course, dayName(day.date, "long"), item.start + " to " + item.end, item.place].filter(Boolean).join(", "));
        block.append(el("strong", "", item.course));
        block.addEventListener("click", () => {
          picked = picked.id === item.id && picked.date === day.date ? { date: day.date } : { date: day.date, id: item.id };
          showPick();
        });
        nodes.push(block);
      }
    });
    const clock = new Date(), mins = clock.getHours() * 60 + clock.getMinutes();
    const row = plan.days.findIndex(day => day.date === today);
    if (row >= 0 && mins >= plan.from * 60 && mins < plan.to * 60) nodes.push(at(el("div", "week-board-now"), row, mins, mins + 2));
    board.replaceChildren(...nodes);
    showPick();
  }

  function mount(target) {
    scene = el("div", "week-board-scene");
    board = el("div", "week-board-grid");
    detail = el("div", "week-board-detail");
    detail.setAttribute("aria-live", "polite");
    scene.setAttribute("role", "group");
    scene.setAttribute("aria-label", "This week's classes");
    term = el("p", "week-board-term");
    scene.append(board);
    target.append(term, scene, detail);
    let width = 0;
    new ResizeObserver(() => {
      if (!scene.clientWidth || scene.clientWidth === width || !plan) return;
      width = scene.clientWidth;
      build();
    }).observe(scene);
  }

  function render(target, nextSnapshot, nextToday, nextActions) {
    if (!target || !window.ResizeObserver) return;
    snapshot = nextSnapshot; today = nextToday; actions = nextActions;
    const nextPlan = tools.weekBoard(snapshot, today);
    const note = window.TermCalendar?.weekNote(snapshot.sem, nextPlan.days[0].date) || "";
    const nextStamp = JSON.stringify([snapshot.sem, today, nextPlan, note]);
    if (nextStamp === stamp) return;
    stamp = nextStamp;
    plan = nextPlan;
    picked = { date: plan.picked };
    const fresh = !scene;
    if (fresh) mount(target);
    term.textContent = note;
    term.hidden = !note;
    if (!fresh && scene.clientWidth) build();
  }

  window.PlannerWeek = Object.freeze({ render, weekPlan });
})();
