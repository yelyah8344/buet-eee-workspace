(function () {
  "use strict";

  // Term-final archive filters and the question renderer shared with practice sets.
  const $ = id => document.getElementById(id);
  // Terms loaded so far, and the chapters and question counts of every term (term-finals-index.js).
  const bank = () => window.BUET_TERM_FINALS || {};
  const index = () => window.BUET_TERM_FINALS_INDEX || {};
  const courses = sem => bank()[sem] || index()[sem] || {};
  const studyTool = (op, input) => window.PlannerBlood.ask("study_tool", op, input);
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
      node.textContent = "Loading past questions…";
      return "loading";
    }
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "planner-button";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => {
      left.forEach(sem => loads.delete(sem));
      left.forEach(load);
      document.dispatchEvent(new CustomEvent("planner:term-finals", { detail: left[0] }));
    });
    node.replaceChildren("Could not load the past questions. Check your connection. ", retry);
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
    const previous = select.value;
    select.textContent = "";
    const blank = document.createElement("option");
    blank.value = "";
    blank.textContent = placeholder;
    select.appendChild(blank);
    for (const [value, text] of items) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = text;
      select.appendChild(opt);
    }
    select.value = items.some(([v]) => v === previous) ? previous : "";
    select.disabled = !items.length;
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
  function tableNode(rows) {
    const width = Math.max(...rows.map(r => r.length));
    // Wide two-row tables label their rows in the first column; taller ones have a header row.
    const headRow = rows.length > 2;
    const wrap = document.createElement("div");
    wrap.className = "tf-table-wrap";
    const table = document.createElement("table");
    table.className = "tf-table";
    rows.forEach((row, r) => {
      const tr = document.createElement("tr");
      for (let c = 0; c < width; c++) {
        const cell = document.createElement(headRow ? (r === 0 ? "th" : "td") : (c === 0 ? "th" : "td"));
        cell.textContent = row[c] || "";
        tr.appendChild(cell);
      }
      table.appendChild(tr);
    });
    wrap.appendChild(table);
    return wrap;
  }
  function fillRich(node, text) {
    for (const p of parts(text, true)) {
      if (typeof p === "string") { node.append(p); continue; }
      if (p.rows) { node.appendChild(tableNode(p.rows)); continue; }
      const fig = document.createElement("figure");
      fig.className = "tf-fig";
      const img = document.createElement("img");
      img.src = p.src;
      img.alt = p.caption || "Figure";
      img.loading = "lazy";
      img.decoding = "async";
      fig.appendChild(img);
      if (p.caption) {
        const cap = document.createElement("figcaption");
        cap.textContent = p.caption;
        fig.appendChild(cap);
      }
      node.appendChild(fig);
    }
  }

  function questionNode(row, options = {}) {
    const { index = 0, idPrefix = "tf-a-", reveal = true, controls = [] } = options;
    const { question, ref } = row;
    const li = document.createElement("li");
    li.className = "tf-item";
    const head = document.createElement("p");
    head.className = "tf-exam";
    head.textContent = "Item " + (index + 1) + " · " + ref.course + (question.exam ? " · " + question.exam : "");
    const q = document.createElement("div");
    q.className = "tf-q";
    if (ref?.source === "ct") {
      q.textContent = question.q;
      if (question.image) {
        const fig = document.createElement("figure");
        fig.className = "tf-fig";
        const img = document.createElement("img");
        img.src = question.image;
        img.alt = "Question attachment";
        img.loading = "lazy";
        fig.appendChild(img);
        q.appendChild(fig);
      }
      li.append(head, q);
      if (window.CtArchive?.renderMath) window.CtArchive.renderMath(q);
      else typeset(q);
    } else {
      fillRich(q, question.q);
      li.append(head, q);
      typeset(q);
    }

    if (reveal) {
      const answer = document.createElement("div");
      answer.className = "tf-a";
      answer.hidden = true;
      answer.id = idPrefix + index;
      if (hasAnswer(question)) {
        if (question.by === "solved") {
          const note = document.createElement("p");
          note.className = "cgpa-hint";
          note.textContent = "Not from your handbook. Worked out for this app, so check it before you rely on it.";
          answer.append(note);
        }
        if (ref?.source === "ct") answer.textContent = question.a;
        else fillRich(answer, question.a);
      } else {
        answer.textContent = ref?.source === "ct"
          ? "No solution saved for this CT question yet."
          : "The handbook has no answer for this question yet.";
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "planner-button tf-reveal";
      button.textContent = "Show answer";
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", answer.id);
      button.addEventListener("click", () => {
        answer.hidden = !answer.hidden;
        if (!answer.hidden) {
          if (ref?.source === "ct" && window.CtArchive?.renderMath) window.CtArchive.renderMath(answer);
          else typeset(answer);
        }
        button.textContent = answer.hidden ? "Show answer" : "Hide answer";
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
  const plural = n => n + (n === 1 ? " question" : " questions");

  // Rebuilds a row of buttons without dropping keyboard focus from the one just pressed.
  function refill(node, buttons) {
    const key = node.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    node.replaceChildren(...buttons);
    if (key != null) buttons.find(item => item.dataset.key === key)?.focus();
  }

  // Presses go through the selects, so there is one place that holds the filters.
  function choose(id, value) {
    $(id).value = value;
    $(id).dispatchEvent(new Event("change", { bubbles: true }));
  }

  function pickButton(key, texts, pressed, action) {
    const node = document.createElement("button");
    node.type = "button";
    node.dataset.key = key;
    if (pressed !== null) node.setAttribute("aria-pressed", String(pressed));
    ["strong", "span", "small"].forEach((tag, i) => {
      if (texts[i]) node.append(Object.assign(document.createElement(tag), { textContent: texts[i] }), " ");
    });
    node.addEventListener("click", action);
    return node;
  }

  const total = chapter => chapter.lessons.reduce((sum, lesson) => sum + lesson.count, 0);
  function renderPickers(courses, course) {
    const panel = $("tf-courses").closest("[data-exam-panel]");
    panel.dataset.stage = course ? "questions" : "course";
    $("tf-all-courses").hidden = !course;
    refill($("tf-courses"), course ? [] : courses.map(c => pickButton(c.code,
      [c.code, c.title, plural(c.chapters.reduce((sum, ch) => sum + total(ch), 0))], null,
      () => { choose("tf-course", c.code); $("tf-fact").focus({ preventScroll: true }); $("practice-heading").scrollIntoView({ block: "start" }); })));
    if (!course) { $("tf-chapters").replaceChildren(); return; }
    const chapter = $("tf-chapter").value, lesson = $("tf-lesson").value;
    const all = pickButton("", ["", "All chapters", String(course.chapters.reduce((sum, ch) => sum + total(ch), 0))], !chapter, () => choose("tf-chapter", ""));
    refill($("tf-chapters"), [all, ...course.chapters.flatMap(ch => {
      const index = String(ch.index), open = index === chapter;
      const row = pickButton(index, ["", ch.label, String(total(ch))], open, () => choose("tf-chapter", open ? "" : index));
      const lessons = !open || ch.lessons.length < 2 ? [] : ch.lessons.map(l => {
        const node = pickButton(index + "/" + l.section, ["", l.title, String(l.count)], l.section === lesson,
          () => choose("tf-lesson", l.section === lesson ? "" : l.section));
        node.className = "tf-lesson-row";
        return node;
      });
      return [row, ...lessons];
    })]);
  }

  function renderList(turn = "") {
    const sem = $("tf-term").value;
    const course = $("tf-course").value;
    const year = $("tf-year").value;
    const list = $("tf-questions");
    const status = $("tf-status");
    list.replaceChildren();
    list.dataset.turn = turn;
    $("tf-pages").hidden = true;
    $("tf-mode").hidden = true;
    const fact = $("tf-fact");
    fact.textContent = "Past term-final questions";
    const shown = fact.getClientRects().length > 0; // nothing loads for a page or tab that is not open
    if (sem && !terms().includes(sem)) {
      fact.textContent = "No past questions for " + termLabel(sem) + " yet";
      status.textContent = "CT questions, practice sets and revision cards still work. Pick another term to see its questions.";
      return;
    }
    if (!sem || !course) {
      if (sem && shown) load(sem);
      const count = tree(sem).reduce((sum, c) => sum + c.chapters.reduce((n, ch) => n + total(ch), 0), 0);
      if (count) fact.textContent = count.toLocaleString("en") + " past questions";
      status.textContent = terms().length ? "Choose a course to browse its questions." : "No past term-final questions yet.";
      return;
    }
    if (missing([sem]).length) {
      if (shown) waiting(status, [sem]);
      return;
    }
    const rows = matching({ sem, course, year, chapter: $("tf-chapter").value, section: $("tf-lesson").value });
    if (year) rows.sort((a, b) => a.question.exam.localeCompare(b.question.exam, undefined, { numeric: true }));
    fact.textContent = plural(rows.length) + " in " + course;
    if (!rows.length) {
      status.textContent = "No questions match these filters. Try another chapter or year.";
      return;
    }
    $("tf-mode").hidden = false;
    const lastPage = Math.floor((rows.length - 1) / pageSize);
    archivePage = Math.min(archivePage, lastPage);
    const first = archivePage * pageSize, last = Math.min(rows.length, first + pageSize);
    const answered = rows.filter(row => hasAnswer(row.question));
    const solved = answered.filter(row => row.question.by === "solved").length, book = answered.length - solved;
    status.textContent = (book ? book + (book === 1 ? " has" : " have") + " a handbook answer." : "No handbook answers for these yet.") +
      (solved ? " " + solved + (solved === 1 ? " has an answer" : " have answers") + " worked out for this app." : "");
    if (lastPage) {
      $("tf-pages").hidden = false;
      $("tf-page-label").textContent = (pageSize === 1 ? "" : (first + 1) + "–") + last + " of " + rows.length;
      $("tf-previous").disabled = archivePage === 0;
      $("tf-next").disabled = archivePage === lastPage;
    }
    rows.slice(first, last).forEach((row, index) => list.append(questionNode(row, {
      index: index + first,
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
      fill(termSel, ts.map(t => [t, termLabel(t)]), "Choose a term");
      termSel.value = ts.includes(active) ? active : (ts[0] || "");
    } else {
      fill(termSel, ts.map(t => [t, termLabel(t)]), "Choose a term");
    }
    const courses = tree(termSel.value);
    const courseSel = $("tf-course");
    fill(courseSel, courses.map(c => [c.code, c.code + (c.title ? " " + c.title : "")]), "Choose a course");
    const course = courses.find(c => c.code === courseSel.value);
    const chapterSel = $("tf-chapter");
    fill(chapterSel, (course?.chapters || []).map(c => [String(c.index), c.label]), "All chapters");
    const chapter = course?.chapters.find(c => String(c.index) === chapterSel.value);
    const lessonSel = $("tf-lesson");
    fill(lessonSel, (chapter?.lessons || []).map(l =>
      [l.section, (/^\d+\.\d+$/.test(l.section) && chapter.lessons.length > 1 ? l.section + " " : "") + l.title + " (" + l.count + ")" ]), "All lessons");
    renderPickers(courses, course);
    const yearSel = $("tf-year");
    fill(yearSel, years(termSel.value, courseSel.value).map(year => [year, year]), "All exam years");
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
    btn.textContent = "Back to " + backTopic.section + (backTopic.title ? " " + backTopic.title : "");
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
      const noun = pageSize === 1 ? "question" : "page";
      $("tf-previous").textContent = "Previous " + noun;
      $("tf-next").textContent = "Next " + noun;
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
