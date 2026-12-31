/* Academics: every course of a term with its materials. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function init() {
    if (!$("academics-heading")) return;
    const term = $("academics-term");
    const catalog = window.BUET_CATALOG;
    const say = message => { $("academics-status").textContent = message; };

    const openView = window.PlannerNav.go;
    function openTopics(code) {
      window.Study.selectCourse(term.value, code);
      openView("study");
      window.Learn?.showTab("sections");
    }
    function openQuestions(code) {
      // Filters first, so only this term's questions load.
      for (const [id, value] of [["tf-term", term.value], ["tf-course", code]]) {
        $(id).value = value;
        $(id).dispatchEvent(new Event("change"));
      }
      document.querySelector('[data-exam-tab="bank"]').click();
      openView("practice");
    }
    function openNotes(code) {
      window.Notebooks.show(term.value, code);
      openView("notebooks");
    }
    function openSheets(code) {
      openView("laboratory");
      void window.LabSheets.focus({ term: catalog.SEMESTERS[term.value].label, course: code });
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
      // Materials are filed under one code of a combined entry; notes stay under the entry itself.
      const codes = window.CGPA.codesOf(item.code);
      const study = window.BUET_STUDY?.[sem]?.find(c => codes.includes(c.code));
      const topics = study?.topics || [];
      const done = topics.filter(t => window.Study.statusOf(study.code, t.section) === "ready").length;
      const [asked, entries] = window.TermFinals.counts(sem).find(([code]) => codes.includes(code)) || [];
      const sheets = lab && window.LabSheets?.has(item.code);
      const notes = window.Notebooks?.list(sem, item.code).length || 0;

      const row = el("li", "");
      row.className = "shelf-row" + (lab ? " is-lab" : "");
      row.style.setProperty("--share", topics.length ? done / topics.length : 0);
      const part = (className, text) => Object.assign(el("span", text), { className });
      const main = el("button", "");
      main.type = "button";
      main.className = "shelf-open";
      main.append(part("shelf-code", item.code), part("shelf-name", item.name),
        part("shelf-state", topics.length ? done + " of " + topics.length + " topics done" : sheets ? "Lab sheets" : "Notes only"));
      main.addEventListener("click", () => topics.length ? openTopics(study.code) : sheets ? openSheets(item.code) : openNotes(item.code));

      const more = el("div", "");
      more.className = "shelf-more";
      const add = (label, run, code) => {
        const button = el("button", label);
        button.type = "button";
        button.className = "planner-button";
        button.setAttribute("aria-label", item.code + ": " + label);
        button.addEventListener("click", () => run(code, button));
        more.append(button);
      };
      if (topics.length) add("Handbook", openHandbook, study.code);
      if (entries) add(entries + " past questions", openQuestions, asked);
      add(notes ? notes + (notes === 1 ? " note" : " notes") : "Notes", openNotes, item.code);
      row.append(main, more);
      return row;
    }

    function renderCourses() {
      const courses = catalog.SEMESTERS[term.value].courses;
      const topics = window.BUET_STUDY?.[term.value] || [];
      const total = topics.reduce((sum, c) => sum + c.topics.length, 0);
      const done = topics.reduce((sum, c) => sum + c.topics.filter(t => window.Study.statusOf(c.code, t.section) === "ready").length, 0);
      $("academics-fact").textContent = total ? done + " of " + total + " topics done." : courses.length + " courses this term. No topics or past questions yet.";
      $("academics-courses").replaceChildren(...courses.map(courseRow));
      say(topics.length ? "" : "Topics, handbooks, past questions and lab sheets are not ready for " + catalog.SEMESTERS[term.value].label +
        " yet. Your notes, routine, marks and the tools all work. You can pick another term above.");
    }

    for (const id of catalog.SEM_ORDER) term.add(new Option(catalog.SEMESTERS[id].label, id));
    term.value = catalog.active();
    renderCourses();
    term.addEventListener("change", renderCourses);
    document.addEventListener("planner:view", event => { if (event.detail === "academics") renderCourses(); });
    document.addEventListener("planner:backup-restored", renderCourses);
    $("semester-select").addEventListener("change", () => {
      term.value = catalog.active();
      renderCourses();
    });

    for (const button of document.querySelectorAll("[data-academics-link]")) {
      button.addEventListener("click", () => openView(button.dataset.academicsLink));
    }

  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
