(function () {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });

  // Term-final archive filters and the question renderer shared with practice sets.
  const $ = id => document.getElementById(id);
  // Terms loaded so far, and the chapters and question counts of every term (term-finals-index.js).
  const bank = () => window.BUET_TERM_FINALS || {};
  const index = () => window.BUET_TERM_FINALS_INDEX || {};
  const courses = sem => bank()[sem] || index()[sem] || {};
  const studyTool = (op, input) => window.PlannerBlood.ask("study_tool", op, input);
  const { ask, draw, replace } = window.PlannerView;
  const page = (part, data) => ask("termFinalPractice", { part, ...data });

  // Builds a detached DOM subtree from a Blood [tag, attrs, kids] node without assuming
  // full DOM methods on lightweight test stubs.
  function materialize(tree) {
    const [tag, attrs, kids] = tree;
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value === false || value == null) continue;
      if (name === "class") node.className = value;
      else if (name === "id") node.id = value;
      else if (name === "type") node.type = value;
      else if (name === "src") node.src = value;
      else if (name === "alt") node.alt = value;
      else if (name === "loading") node.loading = value;
      else if (name === "decoding") node.decoding = value;
      else if (name === "hidden") node.hidden = Boolean(value);
      else node.setAttribute(name, value === true ? "" : value);
    }
    if (tag === "p" && kids.length === 1 && typeof kids[0] === "string") {
      node.textContent = kids[0];
    } else {
      for (const kid of kids) node.append(typeof kid === "string" ? kid : materialize(kid));
    }
    return node;
  }

  // A loaded course replaces its index entry. Cache by asset identity so they
  // never share a stale view and an unloaded term can be collected.
  const indexes = new WeakMap();
  function courseIndex(asset) {
    if (indexes.has(asset)) return indexes.get(asset);
    const questions = [];
    const chapters = (asset.chapters || []).map(({ label, lessons }) => ({
      label, lessons: (lessons || []).map(lesson => ({
        id: lesson.id, title: lesson.title, count: lesson.count,
        questions: (lesson.questions || []).map(question => {
          questions.push({ question, chapter: label, section: lesson.title });
          return { q: question?.q, exam: question?.exam };
        }),
      })),
    }));
    const result = studyTool("bank", { chapters });
    result.questions = questions;
    result.byId = new Map();
    result.bySection = new Map();
    for (const chapter of result.chapters) for (const lesson of chapter.lessons) {
      if (!result.bySection.has(lesson.section)) result.bySection.set(lesson.section, lesson.count);
    }
    for (const { at } of result.rows) {
      const row = questions[at];
      if (!result.byId.has(row.question.id)) result.byId.set(row.question.id, row);
    }
    indexes.set(asset, result);
    return result;
  }

  // Each term is up to 1 MB, so it loads when a page first shows its questions. "failed" waits for a retry.
  const loads = new Map();
  const missing = sems => [...new Set(sems)].filter(sem => index()[sem] && !bank()[sem]);
  function load(sem) {
    if (!missing([sem]).length) return Promise.resolve();
    if (loads.has(sem)) return loads.get(sem).done;
    const entry = {};
    loads.set(sem, entry);
    return entry.done = new Promise(resolve => {
      const script = document.createElement("script");
      script.src = "scripts/term-finals-" + sem + ".js";
      script.onload = script.onerror = () => {
        entry.failed = !bank()[sem];
        if (entry.failed) script.remove();
        resolve();
      };
      document.head.append(script);
    }).then(() => { document.dispatchEvent(new CustomEvent("planner:term-finals", { detail: sem })); });
  }

  // Loads the terms that are still missing and says so in node. Returns "loading", "failed" or "" when all are here.
  function waiting(node, sems) {
    const left = missing(sems);
    if (!left.length) return "";
    left.forEach(load);
    if (left.some(sem => !loads.get(sem).failed)) {
      node.textContent = page("waiting", { state: "loading" }).text;
      return "loading";
    }
    const copy = page("waiting", { state: "failed" });
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "planner-button";
    retry.textContent = copy.button;
    retry.addEventListener("click", () => {
      left.forEach(sem => loads.delete(sem));
      left.forEach(load);
      document.dispatchEvent(new CustomEvent("planner:term-finals", { detail: left[0] }));
    });
    node.replaceChildren(copy.text, retry);
    return "failed";
  }

  // Semesters that have questions, in curriculum order.
  function terms() {
    const order = window.BUET_CATALOG?.SEM_ORDER || Object.keys({ ...index(), ...bank() }).sort();
    return order.filter(sem => Object.keys(courses(sem)).length);
  }

  function termLabel(sem) {
    return window.BUET_CATALOG?.SEMESTERS?.[sem]?.label || sem.replace(/^L(\d)T(\d)$/, "L-$1 T-$2");
  }

  function courseTitle(sem, code) {
    const c = window.BUET_CATALOG?.SEMESTERS?.[sem]?.courses?.find(x => x.code === code || window.CGPA?.codesOf(x.code).includes(code));
    return c ? c.name : "";
  }

  // [{ code, title, chapters: [{ index, label, lessons: [{ section, title, count }] }] }]
  function tree(sem) {
    return Object.entries(courses(sem)).map(([code, course]) => ({
      code, title: courseTitle(sem, code), chapters: courseIndex(course).chapters,
    }));
  }

  function counts(sem, code) {
    return (sem ? [sem] : terms()).flatMap(term => {
      const assets = courses(term);
      if (!code) return Object.entries(assets).map(([key, asset]) => [key, courseIndex(asset).total]);
      if (!assets[code]) return [];
      const { chapters, totals } = courseIndex(assets[code]);
      return chapters.map((chapter, i) => [chapter.label, totals[i]]);
    });
  }

  function countFor(sem, code, section) {
    const asset = courses(sem)[code];
    if (!asset) return 0;
    const data = courseIndex(asset);
    return section ? data.bySection.get(section) || 0 : data.total;
  }

  function questionsFor(sem, code, section) {
    return section ? matching({ sem, course: code, section }).map(row => row.question) : [];
  }

  const refKey = ref => ref?.source === "ct"
    ? JSON.stringify(["ct", ref.sem, ref.course, ref.id])
    : JSON.stringify([ref.sem, ref.course, ref.id]);
  const hasAnswer = question => typeof question.a === "string" && !!question.a.trim();

  function matching({ sem, course, chapter = "", section = "", year = "" }) {
    const asset = bank()[sem]?.[course];
    if (!asset) return [];
    const { rows, questions } = courseIndex(asset);
    return studyTool("matches", { rows, chapter: chapter ? Number(chapter) || -1 : 0, section, year })
      .map(at => ({ ...questions[at], ref: { sem, course, id: questions[at].question.id } }));
  }

  function years(sem, course) {
    const asset = bank()[sem]?.[course];
    return asset ? [...courseIndex(asset).years] : [];
  }

  function lookup(ref) {
    if (ref?.source === "ct") return window.CtArchive?.lookupRef?.(ref) || null;
    const asset = bank()[ref.sem]?.[ref.course];
    const row = asset && courseIndex(asset).byId.get(ref.id);
    return row ? { ...row, ref } : null;
  }

  function fill(select, items, placeholder) {
    const view = page("select", {
      previous: select.value,
      placeholder,
      items: items.map(([value, label]) => ({ value, label })),
    });
    replace(select, view.options, () => {});
    select.value = view.value;
    select.disabled = view.disabled;
  }

  const MATH = [
    { left: "\\[", right: "\\]", display: true },
    { left: "\\(", right: "\\)", display: false },
    { left: "\\begin{align*}", right: "\\end{align*}", display: true },
  ];
  function typeset(node) {
    if (typeof window.renderMathInElement !== "function" || node.dataset.typeset) return;
    node.dataset.typeset = "1";
    try { window.renderMathInElement(node, { delimiters: MATH, throwOnError: false }); } catch { /* keep the LaTeX text */ }
  }

  // Handbook figures arrive as their own line: [[fig:CODE/name.svg|caption]]. The SVGs ship in assets/term-figures.
  // Splits question or answer text into plain text and figures ({ src, caption }), and tables ({ rows }) when asked.
  // Tables arrive as consecutive lines of cells joined by " | " (the importer's flattening of LaTeX tabulars).
  const parts = (text, tables = false) => studyTool("parts", { text: String(text), tables });

  function questionNode(row, options = {}) {
    const { index = 0, idPrefix = "tf-a-", reveal = true, controls = [] } = options;
    const { question, ref } = row;
    const isCt = ref?.source === "ct";
    const view = page("question", {
      index, idPrefix, reveal, isCt,
      course: ref.course,
      exam: question.exam || "",
      q: String(question.q ?? ""),
      a: typeof question.a === "string" ? question.a : "",
      by: question.by || "",
      image: question.image || "",
    });
    const li = document.createElement("li");
    li.className = "tf-item";
    const head = materialize(view.head);
    const q = materialize(view.question);
    li.append(head, q);
    if (isCt && window.CtArchive?.renderMath) window.CtArchive.renderMath(q);
    else typeset(q);

    if (reveal) {
      const answer = materialize(view.answer);
      const button = materialize(view.button);
      button.addEventListener("click", () => {
        answer.hidden = !answer.hidden;
        if (!answer.hidden) {
          if (isCt && window.CtArchive?.renderMath) window.CtArchive.renderMath(answer);
          else typeset(answer);
        }
        button.textContent = answer.hidden ? view.showLabel : view.hideLabel;
        button.setAttribute("aria-expanded", String(!answer.hidden));
      });
      li.append(button, answer);
    }
    if (controls.length) {
      const actions = document.createElement("div");
      actions.className = "planner-actions tf-question-actions";
      actions.append(...controls);
      li.append(actions);
    }
    return li;
  }

  let pageSize = 1; // one question at a time, or 20 in the list
  let archivePage = 0;

  // Rebuilds a row of buttons without dropping keyboard focus from the one just pressed.
  function refill(node, trees, run) {
    const key = node.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    replace(node, trees, run);
    if (key != null) [...node.children].find(item => item.dataset?.key === key)?.focus();
  }

  // Presses go through the selects, so there is one place that holds the filters.
  function choose(id, value) {
    $(id).value = value;
    $(id).dispatchEvent(new Event("change", { bubbles: true }));
  }

  const total = chapter => chapter.lessons.reduce((sum, lesson) => sum + lesson.count, 0);
  function renderPickers(courses, course) {
    const panel = $("tf-courses").closest("[data-exam-panel]");
    const view = page("pickers", {
      hasCourse: !!course,
      chapter: $("tf-chapter").value,
      lesson: $("tf-lesson").value,
      total: course ? course.chapters.reduce((sum, ch) => sum + total(ch), 0) : 0,
      courses: course ? [] : courses.map(c => ({ code: c.code, title: c.title, count: c.chapters.reduce((sum, ch) => sum + total(ch), 0) })),
      chapters: course ? course.chapters.map(ch => ({
        index: String(ch.index), label: ch.label, total: total(ch),
        lessons: ch.lessons.map(l => ({ section: l.section, title: l.title, count: l.count })),
      })) : [],
    });
    panel.dataset.stage = view.stage;
    $("tf-all-courses").hidden = view.hideAllCourses;
    refill($("tf-courses"), view.courses, ([action, value]) => {
      if (action !== "course") return;
      choose("tf-course", value);
      $("tf-fact").focus({ preventScroll: true });
      $("practice-heading").scrollIntoView({ block: "start" });
    });
    if (!course) { replace($("tf-chapters"), [], () => {}); return; }
    refill($("tf-chapters"), view.chapters, ([action, value]) => {
      if (action === "chapter") choose("tf-chapter", value);
      else if (action === "lesson") choose("tf-lesson", value);
    });
  }

  function applyListState(view) {
    $("tf-fact").textContent = view.fact;
    $("tf-status").textContent = view.status;
    $("tf-pages").hidden = view.hidePages;
    $("tf-mode").hidden = view.hideMode;
  }

  function renderList(turn = "") {
    const sem = $("tf-term").value;
    const course = $("tf-course").value;
    const year = $("tf-year").value;
    const list = $("tf-questions");
    const status = $("tf-status");
    list.replaceChildren();
    list.dataset.turn = turn;
    const fact = $("tf-fact");
    const shown = fact.getClientRects().length > 0; // nothing loads for a page or tab that is not open
    if (sem && !terms().includes(sem)) {
      applyListState(page("listState", { state: "noTermQuestions", termLabel: termLabel(sem) }));
      return;
    }
    if (!sem || !course) {
      if (sem && shown) load(sem);
      const count = tree(sem).reduce((sum, c) => sum + c.chapters.reduce((n, ch) => n + total(ch), 0), 0);
      applyListState(page("listState", { state: "overview", count, hasTerms: !!terms().length }));
      return;
    }
    if (missing([sem]).length) {
      applyListState(page("listState", { state: "overview", count: 0, hasTerms: true }));
      if (shown) waiting(status, [sem]);
      else status.textContent = "";
      return;
    }
    const rows = matching({ sem, course, year, chapter: $("tf-chapter").value, section: $("tf-lesson").value });
    if (year) rows.sort((a, b) => a.question.exam.localeCompare(b.question.exam, undefined, { numeric: true }));
    if (!rows.length) {
      applyListState(page("listState", { state: "empty", total: 0, course }));
      return;
    }
    const answered = rows.filter(row => hasAnswer(row.question));
    const solved = answered.filter(row => row.question.by === "solved").length, book = answered.length - solved;
    const view = page("listState", {
      state: "list", total: rows.length, course, pageSize, page: archivePage, book, solved,
    });
    archivePage = view.page;
    applyListState(view);
    if (!view.hidePages) {
      $("tf-page-label").textContent = view.pageLabel;
      $("tf-previous").disabled = view.disablePrev;
      $("tf-next").disabled = view.disableNext;
    }
    rows.slice(view.first, view.last).forEach((row, index) => list.append(questionNode(row, {
      index: index + view.first,
      controls: window.ExamPrep?.bankControls(row.ref) || [],
    })));
  }

  let termChosen = false;
  function render() {
    const termSel = $("tf-term");
    // The student's own term stays in the list when it has no questions yet.
    const active = window.BUET_CATALOG?.active?.();
    const has = terms();
    const ts = (window.BUET_CATALOG?.SEM_ORDER || has).filter(sem => has.includes(sem) || sem === active || (termChosen && sem === termSel.value));
    if (!termChosen) {
      termSel.value = "";
      fill(termSel, ts.map(t => [t, termLabel(t)]), say("chooseTerm"));
      termSel.value = ts.includes(active) ? active : (ts[0] || "");
    } else {
      fill(termSel, ts.map(t => [t, termLabel(t)]), say("chooseTerm"));
    }
    const courses = tree(termSel.value);
    const courseSel = $("tf-course");
    fill(courseSel, courses.map(c => [c.code, c.code + (c.title ? " " + c.title : "")]), say("chooseCourse"));
    const course = courses.find(c => c.code === courseSel.value);
    const chapterSel = $("tf-chapter");
    fill(chapterSel, (course?.chapters || []).map(c => [String(c.index), c.label]), "All chapters");
    const chapter = course?.chapters.find(c => String(c.index) === chapterSel.value);
    const lessonSel = $("tf-lesson");
    fill(lessonSel, (chapter?.lessons || []).map(l =>
      [l.section, page("lessonLabel", {
        section: l.section,
        title: l.title,
        count: l.count,
        showSection: /^\d+\.\d+$/.test(l.section) && chapter.lessons.length > 1,
      })]), "All lessons");
    renderPickers(courses, course);
    const yearSel = $("tf-year");
    fill(yearSel, years(termSel.value, courseSel.value).map(year => [year, year]), say("allYears"));
    renderList();
  }

  let backTopic = null;
  let opening = false;
  function setBackTopic(info) {
    backTopic = info && info.sem && info.course && info.section ? info : null;
    const btn = $("tf-back-topic");
    if (!btn) return;
    if (!backTopic) {
      btn.hidden = true;
      btn.textContent = "";
      return;
    }
    btn.textContent = page("backTopic", { section: backTopic.section, title: backTopic.title || "" });
    btn.hidden = false;
  }

  function studyTopicInfo(sem, code, section) {
    if (!sem || !code || !section) return null;
    const course = window.BUET_STUDY?.[sem]?.find(c => c.code === code);
    const topic = course?.topics?.find(t => t.section === section);
    return topic ? { sem, course: code, section, title: topic.title } : null;
  }

  // Opens the question bank on a specific term, course and optional topic section.
  // Works before or after that term's question bank script has loaded.
  function open({ sem = "", course = "", section = "", back = null } = {}) {
    if (!$("tf-term") || !$("tf-course") || !sem) return false;
    const foundCourse = tree(sem).find(c => c.code === course);
    const foundChapter = section && foundCourse
      ? foundCourse.chapters.find(ch => ch.lessons.some(l => l.section === section))
      : null;
    opening = true;
    try {
      termChosen = true;
      archivePage = 0;
      if (![...$("tf-term").options].some(o => o.value === sem)) render();
      choose("tf-term", sem);
      if (foundCourse) choose("tf-course", foundCourse.code);
      if (foundChapter) {
        choose("tf-chapter", String(foundChapter.index));
        choose("tf-lesson", section);
      }
      archivePage = 0;
    } finally {
      opening = false;
    }
    setBackTopic(back || studyTopicInfo(sem, course, section));
    document.querySelector('[data-exam-tab="bank"]')?.click();
    window.PlannerNav?.open?.("practice");
    if (missing([sem]).length) void load(sem);
    return true;
  }

  function init() {
    if (!$("tf-course")) return;
    const fact = $("tf-fact");
    if (fact && !$("tf-back-topic")) {
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.id = "tf-back-topic";
      backBtn.className = "planner-button tf-back-topic";
      backBtn.hidden = true;
      backBtn.addEventListener("click", () => {
        if (!backTopic) return;
        const target = backTopic;
        window.Study?.openTopic?.(target.sem, target.course, target.section);
        window.PlannerNav?.open?.("study");
      });
      fact.before(backBtn);
    }
    const reset = () => { archivePage = 0; render(); };
    $("tf-term").addEventListener("change", () => {
      termChosen = true;
      if (!opening) setBackTopic(null);
      for (const id of ["tf-course", "tf-chapter", "tf-lesson", "tf-year"]) $(id).value = "";
      reset();
    });
    $("tf-course").addEventListener("change", () => {
      if (!opening) setBackTopic(null);
      for (const id of ["tf-chapter", "tf-lesson", "tf-year"]) $(id).value = "";
      reset();
    });
    $("tf-chapter").addEventListener("change", () => { $("tf-lesson").value = ""; reset(); });
    for (const id of ["tf-lesson", "tf-year"]) $(id).addEventListener("change", reset);
    const step = by => { archivePage = Math.max(0, archivePage + by); renderList(by > 0 ? "next" : "back"); };
    $("tf-previous").addEventListener("click", () => step(-1));
    $("tf-next").addEventListener("click", () => step(1));
    // Left and right arrows step too, once focus is not on something that uses them.
    document.addEventListener("keydown", e => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || $("tf-pages").hidden || !$("tf-pages").getClientRects().length) return;
      if (e.target !== document.body && !e.target.closest?.("#tf-pages, #tf-fact")) return;
      const button = $(by > 0 ? "tf-next" : "tf-previous");
      if (!button.disabled) { e.preventDefault(); step(by); }
    });
    $("tf-all-courses").addEventListener("click", () => {
      const code = $("tf-course").value;
      choose("tf-course", "");
      [...$("tf-courses").children].find(node => node.dataset.key === code)?.focus();
    });
    const modes = [...document.querySelectorAll("[data-tf-mode]")];
    for (const node of modes) node.addEventListener("click", () => {
      const at = archivePage * pageSize; // keep the reader's place
      pageSize = node.dataset.tfMode === "list" ? 20 : 1;
      archivePage = Math.floor(at / pageSize);
      for (const other of modes) other.setAttribute("aria-pressed", String(other === node));
      const labels = page("mode", { pageSize });
      $("tf-previous").textContent = labels.prev;
      $("tf-next").textContent = labels.next;
      renderList();
    });
    document.addEventListener("planner:view", e => {
      if (e.detail !== "practice") return;
      for (const [sem, entry] of loads) if (entry.failed) loads.delete(sem); // opening the page again is a retry
      render();
    });
    document.addEventListener("planner:term-finals", e => { if (e.detail === $("tf-term").value) render(); });
    render();
  }

  window.TermFinals = { load, missing, waiting, terms, tree, counts, countFor, open, questionsFor, parts, matching, years, lookup, refKey, questionNode, render, renderList };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
