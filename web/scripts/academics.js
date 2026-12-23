/* Academics: every course of a term with its materials, then past question analytics. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function examStats(sem, course) {
    const years = new Map();
    const chapters = course.chapters.map(chapter => {
      let count = 0;
      for (const lesson of chapter.lessons) {
        for (const question of window.TermFinals.questionsFor(sem, course.code, lesson.section)) {
          const year = window.TermFinals.examYear(question) || "Unlabelled";
          years.set(year, (years.get(year) || 0) + 1);
          count++;
        }
      }
      return [chapter.label, count];
    });
    return { chapters, years: [...years].sort(([a], [b]) => b.localeCompare(a)) };
  }

  function countsTable(caption, label, rows) {
    const table = document.createElement("table");
    const head = table.createTHead().insertRow();
    const body = table.createTBody();
    const most = Math.max(1, ...rows.map(([, count]) => count));
    table.createCaption().textContent = caption;
    for (const heading of [label, "Entries"]) {
      const cell = el("th", heading);
      cell.scope = "col";
      head.append(cell);
    }
    for (const [name, count] of rows) {
      const row = body.insertRow();
      const cell = el("th", name);
      cell.scope = "row";
      row.append(cell, el("td", String(count)));
      row.style.setProperty("--share", count / most);
    }
    return table;
  }

  function init() {
    if (!$("academics-heading")) return;
    const term = $("academics-term"), course = $("academics-course");
    const tableArea = $("academics-stats"), statsStatus = $("academics-stats-status");
    function renderStats(refreshCourses) {
      if (!window.BUET_TERM_FINALS) { statsStatus.textContent = "Loading past questions…"; return; }
      const courses = window.TermFinals.tree(term.value);
      if (refreshCourses) {
        course.replaceChildren(...courses.map(item => new Option(
          item.title ? item.code + " · " + item.title : item.code, item.code
        )));
        course.disabled = !courses.length;
      }
      tableArea.replaceChildren();
      const selected = courses.find(item => item.code === course.value);
      if (!selected) {
        statsStatus.textContent = "No past questions are indexed for this term.";
        return;
      }
      const { chapters, years } = examStats(term.value, selected);
      const total = chapters.reduce((sum, [, count]) => sum + count, 0);
      statsStatus.textContent = total + " question entries in the archive. One exam question may have several parts.";
      if (!total) return;
      tableArea.append(countsTable("By chapter", "Chapter", chapters), countsTable("By exam year", "Exam year", years));
    }

    const catalog = window.BUET_CATALOG;
    const say = message => { $("academics-status").textContent = message; };

    function openView(view) {
      if (window.PlannerNav) window.PlannerNav.open(view);
      else document.querySelector('nav [data-view="' + view + '"]')?.click();
      const heading = $("view-" + view).querySelector("h2");
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    function openTopics(code) {
      window.Study.selectCourse(term.value, code);
      openView("study");
      window.Learn?.showTab("sections");
    }
    function openQuestions(code) {
      openView("practice");
      for (const [id, value] of [["tf-term", term.value], ["tf-course", code]]) {
        $(id).value = value;
        $(id).dispatchEvent(new Event("change"));
      }
    }
    function openNotes(code) {
      window.Notebooks.show(term.value, code);
      openView("notebooks");
    }
    async function openHandbook(code, button) {
      button.disabled = true;
      say("Opening the " + code + " handbook…");
      const opened = await window.Study.openHandbook(code);
      button.disabled = false;
      say(opened ? "" : $("study-status").textContent);
    }

    function courseRow(item) {
      const sem = term.value, lab = item.theory === false;
      const topics = window.BUET_STUDY?.[sem]?.find(c => c.code === item.code)?.topics || [];
      const done = topics.filter(t => window.Study.statusOf(item.code, t.section) === "ready").length;
      const questions = window.BUET_TERM_FINALS && window.TermFinals.tree(sem).find(c => c.code === item.code);
      const entries = questions ? examStats(sem, questions).chapters.reduce((sum, [, count]) => sum + count, 0) : 0;
      const notes = window.Notebooks?.list(sem, item.code).length || 0;

      const row = el("li", "");
      row.className = "shelf-row" + (lab ? " is-lab" : "");
      row.style.setProperty("--share", topics.length ? done / topics.length : 0);
      const part = (className, text) => Object.assign(el("span", text), { className });
      const main = el("button", "");
      main.type = "button";
      main.className = "shelf-open";
      main.append(part("shelf-code", item.code), part("shelf-name", item.name),
        part("shelf-state", topics.length ? done + " of " + topics.length + " topics done" : lab ? "Lab sheets and reports" : "Notes only"));
      main.addEventListener("click", () => topics.length ? openTopics(item.code) : lab ? openView("laboratory") : openNotes(item.code));

      const more = el("div", "");
      more.className = "shelf-more";
      const add = (label, run) => {
        const button = el("button", label);
        button.type = "button";
        button.className = "planner-button";
        button.setAttribute("aria-label", item.code + ": " + label);
        button.addEventListener("click", () => run(item.code, button));
        more.append(button);
      };
      if (topics.length) add("Handbook", openHandbook);
      if (entries) add(entries + " past questions", openQuestions);
      add(notes ? notes + (notes === 1 ? " note" : " notes") : "Notes", openNotes);
      row.append(main, more);
      return row;
    }

    function renderCourses() {
      const courses = catalog.SEMESTERS[term.value].courses;
      const topics = window.BUET_STUDY?.[term.value] || [];
      const total = topics.reduce((sum, c) => sum + c.topics.length, 0);
      const done = topics.reduce((sum, c) => sum + c.topics.filter(t => window.Study.statusOf(c.code, t.section) === "ready").length, 0);
      $("academics-fact").textContent = total ? done + " of " + total + " topics done." : courses.length + " courses this term.";
      $("academics-courses").replaceChildren(...courses.map(courseRow));
      say("");
    }

    for (const id of catalog.SEM_ORDER) term.add(new Option(catalog.SEMESTERS[id].label, id));
    term.value = catalog.active();
    const renderAll = () => { renderCourses(); renderStats(true); };
    renderAll();
    term.addEventListener("change", renderAll);
    document.addEventListener("planner:view", event => { if (event.detail === "academics") renderCourses(); });
    document.addEventListener("planner:backup-restored", renderCourses);
    course.addEventListener("change", () => renderStats(false));
    document.addEventListener("planner:term-finals", renderAll);
    $("semester-select").addEventListener("change", () => {
      term.value = catalog.active();
      renderAll();
    });

    for (const button of document.querySelectorAll("[data-academics-link]")) {
      button.addEventListener("click", () => openView(button.dataset.academicsLink));
    }

  }

  window.Academics = Object.freeze({ examStats });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
