/* The Dashboard. Blood draws its lists (blood/dashboard.blood); this file gathers the records and opens what is pressed.
   Planner tools continue to own schedule state. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const tools = window.PlannerTools;
  const core = window.PlannerBlood;
  const { ask, draw, create } = window.PlannerView;
  const extra = (part, data) => ask("dashboardExtra", { part, ...data });
  const files = new Map();
  let current = null;
  let queued = false;

  function workItems(snapshot, pending, reports) {
    const lists = { pending, assignments: snapshot.assignments, reports };
    return core.records(core.pending_work, lists).map(({ list, at, kind }) => ({ ...lists[list][at], kind }));
  }

  const topicStatuses = (snapshot, outline, statusOf) => snapshot.courses.map(({ code, name }) => ({
    code, name, statuses: (outline.find(course => course.code === code)?.topics || []).map(topic => statusOf(code, topic.section) || ""),
  }));
  const courseProgress = (snapshot, outline, statusOf) => ask("topics", { progress: topicStatuses(snapshot, outline, statusOf) });

  const openView = view => window.PlannerNav.go(view);

  function openCourse(code, hasTopics) {
    if (hasTopics) {
      openView("study");
      window.Learn?.showTab("sections");
      window.Study?.selectCourse(current.snapshot.sem, code);
      $("study-course")?.focus();
      return;
    }
    openView("assessments");
    const card = [...document.querySelectorAll(".course-assess-card")].find(node => node.dataset.course === code);
    if (card) {
      card.tabIndex = -1;
      card.focus();
      card.scrollIntoView({ block: "nearest" });
    }
  }

  const filled = {};
  function showBox(id, on) {
    const box = document.querySelector('[data-box="' + id + '"]');
    if (!box) return;
    filled[id] = Boolean(on);
    box.hidden = !on;
    const buttons = [...document.querySelectorAll("[data-fills]")];
    const hidden = ask("addButtons", { filled, fills: buttons.map(node => node.dataset.fills) });
    buttons.forEach((node, i) => { node.hidden = hidden[i]; });
    $("dashboard-add").hidden = hidden.every(Boolean);
  }

  async function openFile(id) {
    const status = $("dashboard-file-status");
    status.textContent = "";
    const opened = await Promise.resolve().then(() => files.get(current.snapshot.sem + "|" + id).open()).catch(() => false);
    if (opened === false) status.textContent = extra("message", { key: "fileOpenFailed" });
  }

  function run([name, value, topics]) {
    if (name === "go") openView(value);
    else if (name === "course") openCourse(value, Boolean(topics));
    else if (name === "file") openFile(value);
    else if (name === "note") window.Notebooks?.open(value);
    else if (name === "lesson") {
      openView("study");
      window.Learn?.showTab("sessions");
      window.Learn?.open(value);
    }
  }

  function render(snapshot, today, pending) {
    if (!$("dashboard-semester")) return;
    current = { snapshot, today, pending };
    if (!$("view-overview").classList.contains("active")) return;
    $("dashboard-semester").textContent = window.BUET_CATALOG?.SEMESTERS[snapshot.sem]?.label || snapshot.sem;
    window.PlannerWeek?.render($("week-board"), snapshot, today, { openView, openCourse });
    const { sem, courses, assignments } = snapshot;
    const page = ask("dashboard", {
      today, pending, assignments, courses: courses.map(({ code, name }) => ({ code, name })),
      reports: courses.flatMap(course => window.Sessional?.workFor(sem, course.code) || []).filter(item => item.kind === "report"),
      credits: courses.reduce((sum, course) => sum + (window.CGPA?.credits(course) || 0), 0),
      term: window.TermCalendar?.summary(sem, today) || [],
      progress: topicStatuses(snapshot, window.BUET_STUDY?.[sem] || [], (code, section) => window.Study?.statusOf(code, section)),
      files: [...files.values()].filter(file => file.sem === sem).reverse().slice(0, 4).map(({ id, title }) => ({ id, title })),
      lessons: (window.LearnStore?.listSessions() || []).map(({ id, title, kind, section, folder }) => ({ id, title, kind, code: section?.course || folder })),
      notebooks: (window.Notebooks?.list(sem) || []).map(({ id, title, course }) => ({ id, title, course })),
    });
    for (const [id, kids] of Object.entries(page.parts)) {
      if (!$(id)) continue;
      draw($(id), kids, run);
      if (/files|lessons|notebooks/.test(id)) $(id).parentElement.hidden = !kids.length;
    }
    for (const [id, on] of Object.entries(page.boxes)) showBox(id, on);
  }

  const redraw = () => { if (current) render(current.snapshot, current.today, current.pending); };

  function recordFile(file) {
    if (!file.sem || !file.id) return;
    const key = file.sem + "|" + file.id;
    files.delete(key);
    files.set(key, file);
    if (files.size > 24) files.delete(files.keys().next().value);
    redraw();
  }

  // Boxes swap places by dragging a heading or its handle, or with the arrow keys on the handle.
  // Pointer events, because the Windows shell keeps HTML drag and drop to itself.
  const ORDER_KEY = "bsd_dashboard_v1";
  const swapped = (order, a, b) => core.records(core.box_order, { ids: order, saved: [], a, b });
  function savedOrder(ids) {
    let saved = null;
    try { saved = JSON.parse(window.BSDStore.getItem(ORDER_KEY)); } catch {}
    return core.records(core.box_order, { ids, saved });
  }

  function termBox() {
    const view = extra("termBox");
    const box = create(view);
    draw(box, view[2], ([action]) => {
      if (action === "allDates") window.PlannerNav.termDates();
    });
    return box;
  }

  function initBoxes() {
    const grid = document.querySelector(".dashboard-grid");
    if (window.TermCalendar) grid.prepend(termBox());
    const boxes = new Map([...grid.children].map(node => [node.dataset.box, node]));
    let order = savedOrder([...boxes.keys()]);
    const place = () => grid.append(...order.map(id => boxes.get(id)));
    function swap(a, b) {
      order = swapped(order, a, b);
      place();
      try { window.BSDStore.setItem(ORDER_KEY, JSON.stringify(order)); } catch {} // the store reports it
    }
    place();

    for (const [id, box] of boxes) {
      const heading = box.querySelector("h3");
      const handle = create(extra("moveHandle", { heading: heading.textContent }));
      heading.before(handle);
      handle.addEventListener("keydown", event => {
        if (!event.key.startsWith("Arrow")) return;
        event.preventDefault();
        const other = ask("nextBox", { id, key: event.key, shown: order.filter(name => !boxes.get(name).hidden) });
        if (other) { swap(id, other); handle.focus(); }
      });
      const start = event => {
        if (event.button || !event.isPrimary) return;
        event.preventDefault();
        const from = { x: event.pageX, y: event.pageY };
        const bottom = document.documentElement.scrollHeight - innerHeight; // the dragged box can stretch the page
        let at = { x: event.clientX, y: event.clientY }, target = null, frame = 0;
        const aim = () => {
          box.style.transform = "translate(" + (at.x + scrollX - from.x) + "px," + (at.y + scrollY - from.y) + "px)";
          const over = document.elementFromPoint(at.x, at.y)?.closest(".dashboard-grid > *") || null;
          if (over === target) return;
          target?.classList.remove("is-drop");
          target = over === box ? null : over;
          target?.classList.add("is-drop");
        };
        const step = () => {
          const edge = at.y < 60 ? -10 : at.y > innerHeight - 60 ? 10 : 0;
          if (edge) window.scrollTo({ top: Math.min(bottom, scrollY + edge), behavior: "instant" });
          aim();
          frame = requestAnimationFrame(step);
        };
        const move = e => { if (e.pointerId === event.pointerId) at = { x: e.clientX, y: e.clientY }; };
        const stop = e => {
          if (e.type === "keydown" ? e.key !== "Escape" : e.pointerId !== event.pointerId) return;
          if (e.type === "pointerup") { move(e); aim(); }
          cancelAnimationFrame(frame);
          for (const [type, run] of listeners) window.removeEventListener(type, run, true);
          box.classList.remove("is-dragging");
          box.style.transform = "";
          target?.classList.remove("is-drop");
          if (e.type === "pointerup" && target) swap(id, target.dataset.box);
        };
        const listeners = [["pointermove", move], ["pointerup", stop], ["pointercancel", stop], ["keydown", stop]];
        for (const [type, run] of listeners) window.addEventListener(type, run, true);
        box.classList.add("is-dragging");
        step();
      };
      handle.addEventListener("pointerdown", start);
      heading.addEventListener("pointerdown", event => { if (event.pointerType === "mouse") start(event); });
    }
  }

  function init() {
    if (!$("dashboard-semester")) return;
    const labels = extra("notesLabels");
    const heading = $("dashboard-notebooks")?.previousElementSibling;
    if (heading) heading.textContent = labels.heading;
    for (const link of document.querySelectorAll('[data-dashboard-go="notebooks"]')) {
      const title = link.querySelector("strong");
      if (title) title.textContent = labels.cardTitle;
      else {
        link.textContent = labels.addLabel;
        link.addEventListener("click", () => window.Notebooks?.selectPane("pages"));
      }
    }
    initBoxes();
    for (const action of document.querySelectorAll("[data-dashboard-go]")) {
      action.addEventListener("click", () => openView(action.dataset.dashboardGo));
    }
    document.addEventListener("planner:notebooks-changed", redraw);
    document.addEventListener("planner:store-change", ({ detail }) => {
      if (!/^bsd_(?:planner_tools|study|learn_sessions|cgpa|sessional|term_calendar)_v1$/.test(detail?.key) || queued) return;
      queued = true;
      Promise.resolve().then(() => {
        queued = false;
        if (current) tools.renderToday(current.snapshot);
      });
    });
  }

  function removeFile(sem, id) {
    if (files.delete(sem + "|" + id)) redraw();
  }

  window.PlannerDashboard = Object.freeze({ render, showBox, recordFile, removeFile, workItems, courseProgress, swapped, savedOrder });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
