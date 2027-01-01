/* User-entered CT question archive and combined CT + term-final past-question analytics. */
(function () {
  "use strict";

  const KEY = "bsd_ct_archive_v1";
  const MAX_IMAGE_CHARS = 350000;
  const MAX_BULK_BLOCKS = 100;

  const { ask, draw, create } = window.PlannerView;
  const page = (part, data) => ask("ctArchive", { part, ...data });
  const msg = (key, data) => page("message", { key, ...data });
  const PRIORITY_FORMULA = msg("formula");

  const DEFAULT_SEMS = ["L1T1", "L1T2", "L2T1", "L2T2", "L3T1", "L3T2", "L4T1", "L4T2"];
  const MATH_DELIMITERS = [
    { left: "$$", right: "$$", display: true },
    { left: "\\[", right: "\\]", display: true },
    { left: "\\(", right: "\\)", display: false },
    { left: "$", right: "$", display: false },
  ];

  const $ = id => document.getElementById(id);
  const val = id => {
    const value = $(id)?.value;
    return typeof value === "string" ? value : "";
  };
  const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const normKey = value => String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const nowIso = () => new Date().toISOString();

  let idSeq = 0;
  function makeId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    idSeq += 1;
    return "ct-" + Date.now().toString(36) + "-" + idSeq.toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  // Checks, imports, search and topic counts are in Blood (blood/archive.blood).
  const archiveTool = (op, input) => window.PlannerBlood.ask("archive_tool", op, input);
  const normalize = raw => archiveTool("clean", { raw, now: nowIso() });
  const withoutImages = list => list.map(q => ({ ...q, image: "" }));

  let state;
  try {
    state = normalize(JSON.parse(BSDStore.getItem(KEY)));
  } catch {
    state = normalize();
  }

  function persist(next) {
    try {
      BSDStore.setItem(KEY, JSON.stringify(next));
      state = next;
    } catch {
      throw new Error(msg("saveError"));
    }
  }

  const findById = id => state.questions.find(q => q.id === id);

  function changeQuestion(action, id, raw) {
    const existing = action === "add" ? undefined : findById(id);
    const item = archiveTool("question", {
      action, id, raw, existing, now: nowIso(),
      sizes: state.questions.map(q => q === existing ? 0 : q.image?.length || 0),
    });
    const questions = state.questions.slice();
    if (!existing) questions.unshift(item);
    else if (item) questions[questions.indexOf(existing)] = item;
    else questions.splice(questions.indexOf(existing), 1);
    persist({ questions });
    return item ? structuredClone(item) : true;
  }
  const addQuestion = input => changeQuestion("add", makeId(), input);
  const updateQuestion = (id, patch) => changeQuestion("update", id, patch);
  const deleteQuestion = id => changeQuestion("delete", id);

  // Give equal strings the same collation rank, including numeric ties like 1 and 01.
  function ranks(values, numeric = false) {
    const compare = new Intl.Collator(undefined, { numeric }).compare;
    const sorted = [...new Set(values)].sort(compare);
    const result = new Map();
    let rank = 0;
    sorted.forEach((value, i) => {
      if (i && compare(sorted[i - 1], value)) rank++;
      result.set(value, rank);
    });
    return result;
  }

  function listQuestions(filter = {}) {
    const courses = ranks(state.questions.map(q => q.course));
    const numbers = ranks(state.questions.map(q => q.questionNumber), true);
    const questions = withoutImages(state.questions).map(q => ({
      ...q, courseRank: courses.get(q.course), questionRank: numbers.get(q.questionNumber),
    }));
    return archiveTool("find", { questions, filter }).map(i => structuredClone(state.questions[i]));
  }

  function ctRef(item) {
    return { source: "ct", sem: item.sem, course: item.course, id: item.id };
  }

  const formatCtExamLabel = item => page("examLabel", {
    item: { year: item.year, ctNumber: item.ctNumber, questionNumber: item.questionNumber, marks: item.marks, teacher: item.teacher || "" },
  });

  function lookupRef(ref) {
    if (!ref || ref.source !== "ct") return null;
    const item = findById(ref.id);
    if (!item || item.sem !== ref.sem || item.course !== ref.course) return null;
    return {
      question: {
        id: item.id,
        exam: formatCtExamLabel(item),
        q: item.question,
        a: item.solution,
        image: item.image,
        marks: item.marks,
        topic: item.topic,
        chapter: item.chapter,
        ctNumber: item.ctNumber,
        year: item.year,
        teacher: item.teacher,
        questionNumber: item.questionNumber,
      },
      ref: ctRef(item),
      chapter: item.chapter || item.topic,
      section: item.topic,
    };
  }

  const pasted = (text, defaults) => ({ text, defaults, now: nowIso(), ids: Array.from({ length: MAX_BULK_BLOCKS }, makeId) });
  const parseBulkBlocks = (rawText, defaults = {}) => archiveTool("paste", pasted(rawText, defaults));

  function bulkImport(rawText, defaults = {}) {
    const { questions, skipped } = archiveTool("import", { ...pasted(rawText, defaults), questions: withoutImages(state.questions) });
    if (questions.length) persist({ questions: [...questions, ...state.questions] });
    return { added: questions.length, skipped, questions: structuredClone(questions) };
  }

  // The past papers as lessons with the exam names of their questions.
  function finalLessons(sem) {
    const bank = window.BUET_TERM_FINALS || {};
    return (sem ? [sem] : Object.keys(bank)).flatMap(s => Object.entries(bank[s] || {}).flatMap(([course, { chapters = [] }]) =>
      chapters.flatMap(chapter => (chapter.lessons || []).map(lesson => ({
        course, chapter: chapter.label, title: lesson.title,
        exams: (lesson.questions || []).filter(q => typeof q?.q === "string" && q.q.trim()).map(q => q.exam || ""),
      })))));
  }

  function computeAnalytics(options = {}) {
    if (!isRecord(options)) throw new Error(msg("badOptions"));
    const sem = typeof options.sem === "string" ? options.sem.trim().toUpperCase() : "";
    const result = archiveTool("topics", {
      options, thisYear: new Date().getFullYear(), finals: finalLessons(sem),
      questions: state.questions.map(({ sem, course, topic, year, startYear, marks }) => ({ sem, course, topic, year, startYear, marks })),
    });
    const topics = result.topics;
    const names = ranks(topics.map(t => t.topic));
    const order = archiveTool("order", { rows: topics.map(t => ({ ...t, rank: names.get(t.topic) })) });
    return {
      ...result, formula: PRIORITY_FORMULA,
      topics: order.priority.map(i => topics[i]),
      notAskedTopics: order.gaps.map(i => topics[i]),
    };
  }

  function restoreBackup(raw) {
    if (!isRecord(raw) || !Array.isArray(raw.questions)) return false;
    persist(normalize(raw));
    return true;
  }

  // ── UI ──
  let editingId = "";
  let pendingImage = "";

  function renderMath(node) {
    if (typeof window.renderMathInElement !== "function" || !node || node.dataset.typeset) return;
    node.dataset.typeset = "1";
    try {
      window.renderMathInElement(node, { delimiters: MATH_DELIMITERS, throwOnError: false });
    } catch {
      // Keep raw LaTeX text when delimiters are malformed.
    }
  }

  function feedback(message) {
    const node = $("ct-feedback");
    if (node) node.textContent = message;
  }

  function analyticsStatus(message) {
    const node = $("ct-an-status");
    if (node) node.textContent = message;
  }

  function semList() {
    const order = window.BUET_CATALOG?.SEM_ORDER;
    return Array.isArray(order) && order.length ? order : DEFAULT_SEMS;
  }

  function semLabel(sem) {
    return window.BUET_CATALOG?.SEMESTERS?.[sem]?.label || sem.replace(/^L(\d)T(\d)$/, "L-$1 T-$2");
  }

  function catalogCourses(sem) {
    if (!sem) {
      const seen = new Set();
      const out = [];
      for (const s of semList()) {
        for (const c of window.BUET_CATALOG?.SEMESTERS?.[s]?.courses || []) {
          if (seen.has(c.code)) continue;
          seen.add(c.code);
          out.push(c);
        }
      }
      return out;
    }
    return window.BUET_CATALOG?.SEMESTERS?.[sem]?.courses || [];
  }

  function fillSelect(select, entries, blankLabel) {
    if (!select || typeof select.replaceChildren !== "function") return;
    const view = page("select", {
      previous: select.value,
      hasBlank: blankLabel !== null,
      blankLabel: blankLabel ?? "",
      entries: entries.map(([value, label]) => ({ value, label })),
    });
    draw(select, view.options, () => {});
    select.value = view.value;
  }

  function syncFormCourseSelect() {
    const sem = val("ct-sem");
    const courses = catalogCourses(sem).map(c => [c.code, c.code + " - " + c.name]);
    fillSelect($("ct-course"), courses, null);
  }

  function allKnownCourses(sem) {
    const map = new Map();
    for (const c of catalogCourses(sem)) map.set(c.code, c.code + " - " + c.name);
    for (const q of state.questions) {
      if (sem && q.sem !== sem) continue;
      if (!map.has(q.course)) map.set(q.course, q.course);
    }
    for (const [code] of window.TermFinals?.counts(sem) || []) if (!map.has(code)) map.set(code, code);
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  function syncCtFilters() {
    const courseEntries = allKnownCourses("");
    fillSelect($("ct-filter-course"), courseEntries, msg("allCourses"));
    const years = [...new Set(state.questions.map(q => q.year))].sort().reverse();
    fillSelect($("ct-filter-year"), years.map(y => [y, y]), msg("allYears"));
    const cts = [...new Set(state.questions.map(q => q.ctNumber))].sort((a, b) => a - b);
    fillSelect($("ct-filter-ct"), cts.map(n => [String(n), "CT " + n]), msg("allCts"));
    const topicMap = new Map();
    for (const q of state.questions) {
      const k = normKey(q.topic);
      if (k && !topicMap.has(k)) topicMap.set(k, q.topic);
    }
    const topics = [...topicMap.values()].sort((a, b) => a.localeCompare(b));
    fillSelect($("ct-filter-topic"), topics.map(t => [t, t]), msg("allTopics"));
  }

  function updateImagePreview() {
    const wrap = $("ct-image-preview-wrap");
    const img = $("ct-image-preview");
    if (!wrap || !img) return;
    wrap.hidden = !pendingImage;
    img.src = pendingImage || "";
  }

  async function compressImageFile(file) {
    if (!file) return "";
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      throw new Error(msg("badImageType"));
    }
    if (file.size > 15 * 1024 * 1024) {
      throw new Error(msg("badImageSize"));
    }
    if (typeof createImageBitmap !== "function") {
      throw new Error(msg("noImageApi"));
    }
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error(msg("badImageRead", { name: file.name }));
    }
    try {
      for (const [maxSide, quality] of [[1200, 0.85], [900, 0.78], [640, 0.72]]) {
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL("image/jpeg", quality);
        if (url.length <= MAX_IMAGE_CHARS) return url;
      }
      throw new Error(msg("imageTooBig"));
    } finally {
      bitmap.close?.();
    }
  }

  function resetForm() {
    editingId = "";
    pendingImage = "";
    const active = window.BUET_CATALOG?.active?.() || "L1T1";
    if ($("ct-sem")) $("ct-sem").value = active;
    syncFormCourseSelect();
    if ($("ct-year")) $("ct-year").value = "2024-25";
    if ($("ct-number")) $("ct-number").value = "1";
    if ($("ct-teacher")) $("ct-teacher").value = "";
    if ($("ct-qnum")) $("ct-qnum").value = "1(a)";
    if ($("ct-topic")) $("ct-topic").value = "General";
    if ($("ct-chapter")) $("ct-chapter").value = "";
    if ($("ct-marks")) $("ct-marks").value = "10";
    if ($("ct-question")) $("ct-question").value = "";
    if ($("ct-solution")) $("ct-solution").value = "";
    if ($("ct-image-file")) $("ct-image-file").value = "";
    updateImagePreview();
    if ($("ct-submit")) $("ct-submit").textContent = msg("submitAdd");
    if ($("ct-form-cancel")) $("ct-form-cancel").hidden = true;
  }

  function startEdit(item) {
    editingId = item.id;
    pendingImage = item.image || "";
    if ($("ct-sem")) $("ct-sem").value = item.sem;
    syncFormCourseSelect();
    const courseSel = $("ct-course");
    if (courseSel) {
      if (![...courseSel.options].some(o => o.value === item.course)) {
        courseSel.add(new Option(item.course, item.course));
      }
      courseSel.value = item.course;
    }
    if ($("ct-year")) $("ct-year").value = item.year;
    if ($("ct-number")) $("ct-number").value = String(item.ctNumber);
    if ($("ct-teacher")) $("ct-teacher").value = item.teacher || "";
    if ($("ct-qnum")) $("ct-qnum").value = item.questionNumber;
    if ($("ct-topic")) $("ct-topic").value = item.topic;
    if ($("ct-chapter")) $("ct-chapter").value = item.chapter || "";
    if ($("ct-marks")) $("ct-marks").value = String(item.marks);
    if ($("ct-question")) $("ct-question").value = item.question;
    if ($("ct-solution")) $("ct-solution").value = item.solution || "";
    if ($("ct-image-file")) $("ct-image-file").value = "";
    updateImagePreview();
    if ($("ct-submit")) $("ct-submit").textContent = msg("submitSave");
    if ($("ct-form-cancel")) $("ct-form-cancel").hidden = false;
    if ($("ct-add")) $("ct-add").open = true;
    $("ct-question")?.focus();
  }

  function renderList() {
    const list = $("ct-list");
    const status = $("ct-list-status");
    if (!list || !status) return;
    syncCtFilters();
    const filter = {
      course: val("ct-filter-course"),
      year: val("ct-filter-year"),
      ctNumber: val("ct-filter-ct"),
      topicExact: val("ct-filter-topic"),
      search: val("ct-filter-search"),
    };
    let rows = [];
    try {
      rows = listQuestions(filter);
    } catch (error) {
      status.textContent = error.message;
      draw(list, [], () => {});
      return;
    }
    const view = page("list", {
      savedCount: state.questions.length,
      rows: rows.map(item => ({
        id: item.id,
        semLabel: semLabel(item.sem),
        course: item.course,
        year: item.year,
        ctNumber: item.ctNumber,
        questionNumber: item.questionNumber,
        marks: item.marks,
        teacher: item.teacher || "",
        topic: item.topic,
        chapter: item.chapter || "",
        question: item.question,
        solution: item.solution || "",
        hasImage: Boolean(item.image),
      })),
    });
    if ($("ct-fact")) $("ct-fact").textContent = view.fact;
    if ($("ct-filters")) $("ct-filters").hidden = view.hideFilters;
    status.textContent = view.status;
    list.replaceChildren();
    draw(list, view.items, ([action, arg], event) => {
      if (action === "toggle") {
        const ans = $("ct-ans-" + arg);
        if (!ans) return;
        ans.hidden = !ans.hidden;
        if (!ans.hidden) renderMath(ans);
        event.target.textContent = ans.hidden ? view.showLabel : view.hideLabel;
        event.target.setAttribute("aria-expanded", String(!ans.hidden));
        return;
      }
      const item = findById(arg);
      if (!item) return;
      if (action === "edit") {
        startEdit(item);
      } else if (action === "delete") {
        if (!confirm(msg("deleteConfirm", { course: item.course, ctNumber: item.ctNumber, questionNumber: item.questionNumber }))) return;
        try {
          deleteQuestion(item.id);
          if (editingId === item.id) resetForm();
          renderList();
          renderAnalytics();
          feedback(msg("deleted"));
        } catch (error) {
          feedback(error.message);
        }
      }
    });
    rows.forEach((item, idx) => {
      const li = list.children[idx];
      if (!li) return;
      const qNode = li.querySelector(".tf-q");
      if (qNode) renderMath(qNode);
      if (item.image) {
        const img = li.querySelector("img");
        if (img) img.src = item.image;
      }
      const actions = li.querySelector(".tf-question-actions");
      const prepControls = window.ExamPrep?.bankControls ? window.ExamPrep.bankControls(ctRef(item)) : [];
      if (actions && prepControls.length) actions.prepend(...prepControls);
    });
  }

  function syncAnalyticsCourseSelect() {
    const sem = val("ct-an-sem");
    fillSelect($("ct-an-course"), allKnownCourses(sem), msg("allCourses"));
  }

  function renderAnalytics() {
    if (!$("exam-analytics")?.open || !$("ct-an-form")?.getClientRects().length) return;
    const summaryBox = $("ct-an-summary");
    const resultsBox = $("ct-an-results");
    if (!summaryBox || !resultsBox) return;
    summaryBox.replaceChildren();
    resultsBox.replaceChildren();

    const finals = window.TermFinals;
    const sems = !finals || val("ct-an-source") === "ct" ? [] : val("ct-an-sem") ? [val("ct-an-sem")] : finals.terms();
    if (finals?.missing(sems).length) {
      if ($("ct-an-fact")) $("ct-an-fact").textContent = msg("analyticsHeading");
      if ($("ct-an-lead")) $("ct-an-lead").textContent = "";
      finals.waiting($("ct-an-status"), sems);
      return;
    }

    let report;
    try {
      report = computeAnalytics({
        sem: val("ct-an-sem"),
        course: val("ct-an-course"),
        source: val("ct-an-source") || "all",
        nYears: val("ct-an-nyears") || "3",
        referenceYear: val("ct-an-refyear"),
      });
    } catch (error) {
      analyticsStatus(error.message);
      return;
    }

    const sem = val("ct-an-sem");
    const course = val("ct-an-course");
    const top = report.topics[0];
    const topPriority = report.topics.slice(0, 15);
    const topMarks = [...report.topics]
      .sort((a, b) => b.totalMarks - a.totalMarks || b.frequency - a.frequency || a.topic.localeCompare(b.topic))
      .slice(0, 15);
    const view = page("analytics", {
      totalQuestions: report.totalQuestions,
      ctQuestions: report.ctQuestions,
      finalQuestions: report.finalQuestions,
      marksText: String(window.PlannerPlots ? window.PlannerPlots.format(report.totalMarks) : report.totalMarks),
      topicCount: report.topics.length,
      gapCount: report.notAskedTopics.length,
      nYears: report.nYears,
      referenceYear: report.referenceYear,
      cutoffYear: report.cutoffYear,
      unmarkedQuestions: report.unmarkedQuestions,
      hasTop: Boolean(top),
      topTopic: top ? top.topic : "",
      topFrequency: top ? top.frequency : 0,
      hasTopYear: Boolean(top && top.lastYear !== null),
      topLastYear: top && top.lastYear !== null ? top.lastYear : 0,
      sem,
      semLabel: sem ? semLabel(sem) : "",
      hasFinals: Boolean(finals),
      semHasFinals: Boolean(finals && sem && finals.terms().includes(sem)),
      hasCourse: Boolean(course),
      topPriorityCount: topPriority.length,
      topMarksCount: topMarks.length,
    });

    draw(summaryBox, view.kpis, () => {});
    if ($("ct-an-fact")) $("ct-an-fact").textContent = view.fact;
    if ($("ct-an-lead")) $("ct-an-lead").textContent = view.lead;
    analyticsStatus(view.status);
    if (view.empty) return;

    const plots = window.PlannerPlots;
    const counts = plots && val("ct-an-source") !== "ct" ? window.TermFinals?.counts(sem, course) || [] : [];
    if (counts.length) {
      resultsBox.append(plots.table(view.countsCaption, view.countsHeaders, counts));
    }
    resultsBox.append(create(view.formula));
    if (!plots) return;

    const drawnCanvases = [];
    if (report.years.length) {
      const yearPts = report.years.map(y => [y.year, y.totalCount]);
      const figYear = plots.chart(view.yearChartTitle, yearPts, {
        xLabel: view.yearXLabel,
        yLabel: view.yearYLabel,
        bars: true,
        xTick: v => String(Math.round(v)),
      });
      resultsBox.append(figYear);
      drawnCanvases.push(figYear.querySelector("canvas"));
    }

    if (topPriority.length) {
      const prioPts = topPriority.map((t, i) => [i + 1, t.priorityScore]);
      const figPrio = plots.chart(view.prioChartTitle, prioPts, {
        xLabel: view.prioXLabel,
        yLabel: view.prioYLabel,
        bars: true,
        xTick: v => "#" + Math.round(v),
      });
      resultsBox.append(figPrio);
      drawnCanvases.push(figPrio.querySelector("canvas"));
    }

    if (topMarks.length) {
      const marksPts = topMarks.map((t, i) => [i + 1, t.totalMarks]);
      const figMarks = plots.chart(view.marksChartTitle, marksPts, {
        xLabel: view.marksXLabel,
        yLabel: view.marksYLabel,
        bars: true,
        xTick: v => "#" + Math.round(v),
      });
      resultsBox.append(figMarks);
      drawnCanvases.push(figMarks.querySelector("canvas"));
    }

    resultsBox.append(plots.table(
      view.topicCaption,
      view.topicHeaders,
      report.topics.map((t, i) => [
        i + 1,
        t.topic,
        t.frequency,
        t.ctCount,
        t.finalCount,
        t.totalMarks,
        t.lastYear !== null ? t.lastYear : view.undated,
        t.recencyWeight,
        t.priorityScore,
      ])
    ));

    if (report.notAskedTopics.length) {
      resultsBox.append(plots.table(
        view.gapsCaption,
        view.gapsHeaders,
        report.notAskedTopics.map(t => [
          t.topic,
          t.lastYear !== null ? t.lastYear : view.undated,
          t.yearsSince !== null ? t.yearsSince : view.na,
          t.frequency,
          t.totalMarks,
        ])
      ));
    } else {
      resultsBox.append(create(view.noGaps));
    }

    if (report.years.length) {
      resultsBox.append(plots.table(
        view.yearsCaption,
        view.yearsHeaders,
        report.years.map(y => [y.yearLabel, y.ctCount, y.finalCount, y.totalCount, y.totalMarks])
      ));
    }

    for (const canvas of drawnCanvases) {
      if (canvas) plots.draw(canvas);
    }
  }

  function init() {
    if (!$("ct-form")) return;

    const terms = semList().map(s => [s, semLabel(s)]);
    const active = window.BUET_CATALOG?.active?.() || "L1T1";
    fillSelect($("ct-sem"), terms, null);
    fillSelect($("ct-an-sem"), terms, msg("allTerms"));
    if ($("ct-sem")) $("ct-sem").value = active;
    if ($("ct-an-sem")) $("ct-an-sem").value = active;

    syncFormCourseSelect();
    syncAnalyticsCourseSelect();
    resetForm();

    $("ct-sem")?.addEventListener("change", syncFormCourseSelect);
    let own = active;
    $("semester-select")?.addEventListener("change", () => {
      // Analytics follows the student's term until they pick another one there.
      if ($("ct-an-sem")?.value === own) {
        $("ct-an-sem").value = window.BUET_CATALOG?.active?.() || own;
        syncAnalyticsCourseSelect();
        renderAnalytics();
      }
      own = window.BUET_CATALOG?.active?.() || own;
      if (!editingId && $("ct-sem")) {
        $("ct-sem").value = window.BUET_CATALOG?.active?.() || active;
        syncFormCourseSelect();
      }
    });

    $("ct-image-file")?.addEventListener("change", async () => {
      const file = $("ct-image-file")?.files?.[0];
      if (!file) return;
      try {
        pendingImage = await compressImageFile(file);
        updateImagePreview();
        feedback(msg("imageAttached"));
      } catch (error) {
        if ($("ct-image-file")) $("ct-image-file").value = "";
        feedback(error.message);
      }
    });

    $("ct-image-clear")?.addEventListener("click", () => {
      pendingImage = "";
      if ($("ct-image-file")) $("ct-image-file").value = "";
      updateImagePreview();
    });

    $("ct-form")?.addEventListener("submit", event => {
      event.preventDefault();
      try {
        const payload = {
          sem: val("ct-sem"),
          course: val("ct-course"),
          year: val("ct-year"),
          ctNumber: val("ct-number"),
          teacher: val("ct-teacher"),
          questionNumber: val("ct-qnum"),
          topic: val("ct-topic"),
          chapter: val("ct-chapter"),
          marks: val("ct-marks"),
          question: val("ct-question"),
          solution: val("ct-solution"),
          image: pendingImage,
        };
        if (editingId) {
          updateQuestion(editingId, payload);
          resetForm();
          feedback(msg("updated"));
        } else {
          addQuestion(payload);
          resetForm();
          feedback(msg("added"));
        }
        renderList();
        renderAnalytics();
      } catch (error) {
        feedback(error.message);
      }
    });

    $("ct-form-cancel")?.addEventListener("click", () => {
      resetForm();
      feedback("");
    });

    $("ct-bulk-form")?.addEventListener("submit", event => {
      event.preventDefault();
      try {
        const defaults = {
          sem: val("ct-sem") || active,
          course: val("ct-course"),
          year: val("ct-year") || "2024-25",
          ctNumber: val("ct-number") || "1",
          teacher: val("ct-teacher"),
          topic: val("ct-topic") || "General",
          chapter: val("ct-chapter"),
          marks: val("ct-marks") || "10",
        };
        const result = bulkImport(val("ct-bulk-text"), defaults);
        if ($("ct-bulk-text")) $("ct-bulk-text").value = "";
        renderList();
        renderAnalytics();
        feedback(msg("imported", { added: result.added, skipped: result.skipped }));
      } catch (error) {
        feedback(error.message);
      }
    });

    for (const id of ["ct-filter-course", "ct-filter-year", "ct-filter-ct", "ct-filter-topic"]) {
      $(id)?.addEventListener("change", renderList);
    }
    $("ct-filter-search")?.addEventListener("input", renderList);

    $("ct-an-sem")?.addEventListener("change", () => {
      syncAnalyticsCourseSelect();
      renderAnalytics();
    });
    $("ct-an-course")?.addEventListener("change", renderAnalytics);
    $("ct-an-source")?.addEventListener("change", renderAnalytics);
    $("ct-an-form")?.addEventListener("submit", event => {
      event.preventDefault();
      renderAnalytics();
    });

    for (const tab of document.querySelectorAll('[data-exam-tab="ct"]')) {
      tab.addEventListener("click", renderList);
    }
    $("exam-analytics")?.addEventListener("toggle", renderAnalytics);

    document.addEventListener("planner:term-finals", renderAnalytics);
    document.addEventListener("planner:view", event => { if (event.detail === "practice") renderAnalytics(); });
    document.addEventListener("planner:backup-restored", () => {
      try { state = normalize(JSON.parse(BSDStore.getItem(KEY))); }
      catch { state = normalize(); }
      resetForm();
      renderList();
      renderAnalytics();
    });

    renderList();
  }

  window.CtArchive = Object.freeze({
    STORAGE_KEY: KEY,
    PRIORITY_FORMULA,
    addQuestion,
    updateQuestion,
    deleteQuestion,
    listQuestions,
    parseBulkBlocks,
    bulkImport,
    computeAnalytics,
    lookupRef,
    ctRef,
    renderList,
    renderAnalytics,
    renderMath,
    getBackup: () => structuredClone(state),
    restoreBackup,
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
