/* Read-only dashboard for the active semester. Planner tools continue to own schedule state. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const tools = window.PlannerTools;
  const core = window.PlannerBlood;
  const el = (tag, className, text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  const fingerprints = new Map();
  const files = new Map();
  let current = null;
  let queued = false;

  function workItems(snapshot, pending, reports) {
    const lists = { pending, assignments: snapshot.assignments, reports };
    return core.records(core.pending_work, lists).map(({ list, at, kind }) => ({ ...lists[list][at], kind }));
  }

  function courseProgress(snapshot, outline, statusOf) {
    const topics = new Map(outline.map(course => [course.code, course.topics]));
    return snapshot.courses.filter(course => topics.get(course.code)?.length).map(course => {
      const statuses = topics.get(course.code).map(topic => statusOf(course.code, topic.section));
      return {
        code: course.code, name: course.name, topics: statuses.length,
        done: statuses.filter(status => status === "ready").length,
        review: statuses.filter(status => status === "review").length,
      };
    });
  }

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

  function button(label, action, className = "planner-button") {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function list(id, rows, make, signature = rows) {
    const stamp = JSON.stringify(signature);
    if (fingerprints.get(id) === stamp) return;
    fingerprints.set(id, stamp);
    $(id).replaceChildren(...rows.map(make));
  }

  // A box shows only while it holds something. Below the boxes, a button to add each missing kind takes its place.
  function showBox(id, filled) {
    const box = document.querySelector('[data-box="' + id + '"]');
    if (!box) return;
    box.hidden = !filled;
    const buttons = [...document.querySelectorAll("[data-fills]")];
    for (const node of buttons) {
      node.hidden = node.dataset.fills.split(" ").every(name => !document.querySelector('[data-box="' + name + '"]').hidden);
    }
    $("dashboard-add").hidden = buttons.every(node => node.hidden);
  }

  function entry(title, detail, tag) {
    const li = el("li", "dashboard-entry");
    const labels = el("div", "dashboard-entry-copy");
    labels.append(el("strong", "", title));
    if (detail) labels.append(el("small", "", detail));
    li.append(labels);
    if (tag) li.append(el("span", "dashboard-tag", tag));
    return li;
  }

  function dateText(date, today) {
    return !date ? "No due date" : date === today ? "Today" : tools.dateLabel(date);
  }

  function counts(snapshot) {
    const values = [
      [snapshot.courses.length, "Courses", "academics"],
      [snapshot.courses.reduce((sum, course) => sum + (window.CGPA?.credits(course) || 0), 0), "Credits on the term plan", "results"],
    ];
    const stamp = JSON.stringify(values);
    if (fingerprints.get("counts") === stamp) return;
    fingerprints.set("counts", stamp);
    $("ov-counts").replaceChildren(...values.map(([value, label, view]) => {
      const card = button("", () => openView(view), "count-box");
      card.append(el("span", "num", String(value)), el("span", "lbl", label));
      return card;
    }));
  }

  function renderSchedule(snapshot, today, pending) {
    const exams = pending.filter(event => ["ct", "lab", "exam"].includes(event.type) && event.date >= today && event.date <= tools.shiftDate(today, 14));
    const reports = snapshot.courses.flatMap(course => window.Sessional?.workFor(snapshot.sem, course.code) || [])
      .filter(item => item.kind === "report");
    const work = workItems(snapshot, pending, reports);
    counts(snapshot);
    showBox("exams", exams.length);
    showBox("work", work.length);
    const kinds = { ct: "Class test", lab: "Lab assessment", exam: "Exam" };
    list("ov-upcoming", exams, event =>
      entry([event.course, event.title].filter(Boolean).join(" · "),
        [dateText(event.date, today), event.time, event.place].filter(Boolean).join(" · "), kinds[event.type]), [today, exams]);
    list("dashboard-work", work, item => {
      const overdue = item.date && item.date < today;
      const row = entry([item.course, item.title].filter(Boolean).join(" · "),
        [item.kind, dateText(item.date, today), item.time].filter(Boolean).join(" · "), overdue ? "Overdue" : "");
      if (overdue) row.classList.add("dashboard-overdue");
      return row;
    }, [today, work]);
  }

  function renderTerm(snapshot, today) {
    if (!window.TermCalendar) return;
    const rows = window.TermCalendar.summary(snapshot.sem, today);
    showBox("term", rows.length);
    list("dashboard-term", rows, row => entry(row.title, row.detail, row.tag));
  }

  function renderCourses(snapshot) {
    const courses = courseProgress(snapshot, window.BUET_STUDY?.[snapshot.sem] || [],
      (code, section) => window.Study?.statusOf(code, section));
    showBox("courses", courses.length);
    list("dashboard-courses", courses, course => {
      const li = el("li", "dashboard-progress-row");
      const title = button(course.code, () => openCourse(course.code, true), "dashboard-link");
      title.title = course.name;
      const progress = document.createElement("progress");
      progress.value = course.done;
      progress.max = course.topics;
      progress.setAttribute("aria-label", course.code + " topics done");
      li.append(title, progress, el("small", "", course.done + " of " + course.topics + " topics" + (course.review ? ", " + course.review + " to review" : "")));
      return li;
    }, [snapshot.sem, courses]);
  }

  function renderRecent(snapshot) {
    const recent = [...files.values()].filter(file => file.sem === snapshot.sem).reverse().slice(0, 4);
    list("dashboard-files", recent, file => {
      const li = el("li");
      li.append(button(file.title, async () => {
        const status = $("dashboard-file-status");
        status.textContent = "";
        try {
          const opened = await file.open();
          if (opened === false) status.textContent = "Could not reopen this PDF. Open it again from Study or Academics.";
        } catch {
          status.textContent = "Could not reopen this PDF. Open it again from Study or Academics.";
        }
      }, "dashboard-link"));
      return li;
    }, [snapshot.sem, recent.map(({ id, title }) => [id, title])]);
    const codes = new Set(snapshot.courses.map(course => course.code));
    const sessions = (window.LearnStore?.listSessions() || []).map(session => ({
      id: session.id, title: session.title, kind: session.kind, code: session.section?.course || session.folder,
    })).filter(session => codes.has(session.code)).slice(0, 4);
    list("dashboard-lessons", sessions, session => {
      const li = el("li", "dashboard-entry");
      li.append(button(session.title, () => {
        openView("study");
        window.Learn?.showTab("sessions");
        window.Learn?.open(session.id);
      }, "dashboard-link"), el("span", "dashboard-tag", session.kind === "practice" ? "Practice" : "Lesson"));
      return li;
    }, [snapshot.sem, sessions]);
    const notebooks = (window.Notebooks?.list(snapshot.sem) || []).slice(0, 4);
    list("dashboard-notebooks", notebooks, note => {
      const li = el("li", "dashboard-entry");
      li.append(button(note.title, () => window.Notebooks?.open(note.id), "dashboard-link"),
        el("span", "dashboard-tag", note.course || "General"));
      return li;
    }, [snapshot.sem, notebooks.map(note => [note.id, note.title, note.course])]);
    for (const [id, rows] of [["dashboard-files", recent], ["dashboard-lessons", sessions], ["dashboard-notebooks", notebooks]]) {
      $(id).parentElement.hidden = !rows.length;
    }
    showBox("recent", recent.length || sessions.length || notebooks.length);
  }

  function render(snapshot, today, pending) {
    if (!$("dashboard-semester")) return;
    current = { snapshot, today, pending };
    if (!$("view-overview").classList.contains("active")) return;
    $("dashboard-semester").textContent = window.BUET_CATALOG?.SEMESTERS[snapshot.sem]?.label || snapshot.sem;
    window.PlannerWeek?.render($("week-board"), snapshot, today, { openView, openCourse });
    renderTerm(snapshot, today);
    renderSchedule(snapshot, today, pending);
    renderCourses(snapshot);
    renderRecent(snapshot);
  }

  function recordFile(file) {
    if (!file.sem || !file.id) return;
    const key = file.sem + "|" + file.id;
    files.delete(key);
    files.set(key, file);
    if (files.size > 24) files.delete(files.keys().next().value);
    fingerprints.delete("dashboard-files");
    if (current && $("view-overview").classList.contains("active")) renderRecent(current.snapshot);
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
    const box = el("section", "card"), head = el("div", "dashboard-card-head"), rows = el("ul", "");
    const heading = el("h3", "", "Term calendar");
    box.dataset.box = "term";
    box.hidden = true;
    box.setAttribute("aria-labelledby", heading.id = "dashboard-term-heading");
    rows.id = "dashboard-term";
    head.append(heading, el("span", "dashboard-tag", "Tentative"), button("All dates", () => window.TermCalendar.open(current.snapshot.sem)));
    box.append(head, rows);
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
      const handle = button("⠿", () => {}, "dashboard-move");
      handle.setAttribute("aria-label", "Move " + heading.textContent + ". Drag it onto another box, or use the arrow keys.");
      handle.title = "Drag onto another box to swap them";
      heading.before(handle);
      handle.addEventListener("keydown", event => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const shown = order.filter(name => !boxes.get(name).hidden);
        const other = shown[shown.indexOf(id) + step];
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
    const heading = $("dashboard-notebooks")?.previousElementSibling;
    if (heading) heading.textContent = "Recent notes pages";
    for (const link of document.querySelectorAll('[data-dashboard-go="notebooks"]')) {
      const title = link.querySelector("strong");
      if (title) title.textContent = "Notes";
      else {
        link.textContent = "Notes page";
        link.addEventListener("click", () => window.Notebooks?.selectPane("pages"));
      }
    }
    initBoxes();
    for (const action of document.querySelectorAll("[data-dashboard-go]")) {
      action.addEventListener("click", () => openView(action.dataset.dashboardGo));
    }
    document.addEventListener("planner:notebooks-changed", () => {
      if (current && $("view-overview").classList.contains("active")) renderRecent(current.snapshot);
    });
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
    if (files.delete(sem + "|" + id) && current && $("view-overview").classList.contains("active")) {
      renderRecent(current.snapshot);
    }
  }

  window.PlannerDashboard = Object.freeze({ render, showBox, recordFile, removeFile, workItems, courseProgress, swapped, savedOrder });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
