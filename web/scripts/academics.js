/* Academics: every course of a term with its materials. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const { ask, draw, replace } = window.PlannerView;
  const screen = (part, data) => ask("academics", { part, ...data });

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
      say(screen("message", { key: "opening", code }));
      const opened = await window.Study.openHandbook(code);
      button.disabled = false;
      say(opened ? "" : $("study-status").textContent);
    }

    function run([action, first, second], event) {
      if (action === "open") {
        if (first === "topics") openTopics(second);
        else if (first === "sheets") openSheets(second);
        else openNotes(second);
      } else if (action === "handbook") {
        void openHandbook(first, event.target);
      } else if (action === "questions") {
        openQuestions(first);
      } else if (action === "notes") {
        openNotes(first);
      }
    }

    function describeCourse(sem, item) {
      // Materials are filed under one code of a combined entry; notes stay under the entry itself.
      const codes = window.CGPA.codesOf(item.code);
      const study = window.BUET_STUDY?.[sem]?.find(c => codes.includes(c.code));
      const topics = study?.topics || [];
      const done = topics.filter(t => window.Study.statusOf(study.code, t.section) === "ready").length;
      const [asked, entries] = window.TermFinals.counts(sem).find(([code]) => codes.includes(code)) || [];
      return {
        code: item.code,
        name: item.name,
        lab: item.theory === false,
        topicsTotal: topics.length,
        topicsDone: done,
        studyCode: study?.code || "",
        askedCode: asked || "",
        pastCount: entries || 0,
        sheets: Boolean(item.theory === false && window.LabSheets?.has(item.code)),
        notes: window.Notebooks?.list(sem, item.code).length || 0,
      };
    }

    function renderCourses() {
      const sem = term.value;
      const meta = catalog.SEMESTERS[sem];
      const study = window.BUET_STUDY?.[sem] || [];
      const view = screen("courses", {
        termLabel: meta.label,
        hasStudy: study.length > 0,
        courses: meta.courses.map(item => describeCourse(sem, item)),
      });
      $("academics-fact").textContent = view.fact;
      replace($("academics-courses"), view.rows, run);
      say(view.status);
    }

    draw(term, screen("terms", {
      terms: catalog.SEM_ORDER.map(id => ({ value: id, label: catalog.SEMESTERS[id].label })),
    }), () => {});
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
