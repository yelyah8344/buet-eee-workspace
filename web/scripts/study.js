(function () {
  "use strict";

  // Study tab: handbook-section routes (study-catalog.js), per-section progress and
  // the user's reading lists. The tutor is in learn.js.
  // Shapes: context/data-model.md.
  const storageKey = "bsd_study_v1";
  const TERMS = ["L1T1", "L1T2", "L2T1", "L2T2", "L3T1", "L3T2", "L4T1", "L4T2"];

  const isRecord = value => value && typeof value === "object" && !Array.isArray(value);
  const invoke = window.__TAURI__?.core?.invoke;
  // Terms with study routes, in curriculum order. The Study tab shows one term at a time
  // (opening on the planner's active term); course codes are unique across terms.
  const studyTerms = () => TERMS.filter(t => window.BUET_STUDY?.[t]?.length);
  let sem = "";
  const ownTerm = () => window.BUET_CATALOG?.active?.();
  const currentTerm = () => sem || ownTerm() || studyTerms()[0] || "L1T1";
  // The student's own term is offered even when it has no topics yet.
  const canShow = term => studyTerms().includes(term) || (!!term && term === ownTerm());
  const catalog = term => (window.BUET_STUDY && window.BUET_STUDY[term || currentTerm()]) || [];
  const termOf = code => studyTerms().find(t => window.BUET_STUDY[t].some(c => c.code === code)) || currentTerm();
  const findTopic = (code, section) => {
    const course = catalog(termOf(code)).find(c => c.code === code);
    const topic = course && course.topics.find(t => t.section === section);
    return topic ? { course, topic } : null;
  };
  const progressKey = (code, section) => termOf(code) + "/" + code + "/" + section;

  // Checks, notes, the next topic and the map are in Blood (blood/study.blood).
  const studyTool = (op, input) => window.PlannerBlood.ask("study_tool", op, input);
  const { ask, draw, create } = window.PlannerView;
  const page = (part, data) => ask("study", { part, ...data });
  const msg = (key, data) => page("message", { key, ...data });
  // `root` is the L-2 T-2 study folder (older data has only it); `roots` has the other terms.
  const normalize = raw => studyTool("progress", { raw });
  // Saved entries of topics that are still in the study routes, by "term/course/section".
  const routes = () => studyTerms().flatMap(term => catalog(term).flatMap(course =>
    course.topics.map(topic => term + "/" + course.code + "/" + topic.section)));

  let state;
  try { state = normalize(JSON.parse(BSDStore.getItem(storageKey))); }
  catch { state = normalize(); }

  // ── Tutor session persistence (bsd_study_sessions_v1) ──
  const SESSIONS_KEY = "bsd_study_sessions_v1";

  function loadSessions() {
    try { return studyTool("sessions", { raw: JSON.parse(BSDStore.getItem(SESSIONS_KEY)), routes: routes() }); }
    catch { return {}; }
  }

  let sessions = loadSessions();

  function saveSession(code, section, mode, messages) {
    if (!findTopic(code, section)) return false;
    const key = progressKey(code, section);
    const plan = studyTool("save", { raw: { mode, messages }, key, keys: Object.keys(sessions) });
    if (!plan) return false;
    const refreshCards = !hasSession(code, section);
    const next = Object.fromEntries(plan.keep.map(name => [name, sessions[name]]));
    next[key] = plan.record;
    try {
      BSDStore.setItem(SESSIONS_KEY, JSON.stringify(next));
      sessions = next;
      if (refreshCards) render();
      return true;
    } catch {
      setStatus(msg("saveSessionError"));
      return false;
    }
  }

  function getSession(code, section) {
    const key = progressKey(code, section);
    const record = sessions[key];
    if (!record) return null;
    return { mode: record.mode, messages: record.messages.map(m => ({ role: m.role, content: m.content })) };
  }

  function hasSession(code, section) {
    return !!sessions[progressKey(code, section)];
  }

  // ── Session notes (bsd_study_notes_v1): claims the learner established + open confusions ──
  const NOTES_KEY = "bsd_study_notes_v1";
  const normalizeNotes = raw => studyTool("notes", { raw, routes: routes() });

  let notes;
  try { notes = normalizeNotes(JSON.parse(BSDStore.getItem(NOTES_KEY))); }
  catch { notes = {}; }

  function putNotes(next) {
    const clean = normalizeNotes(next);
    try {
      BSDStore.setItem(NOTES_KEY, JSON.stringify(clean));
      notes = clean;
      return true;
    } catch {
      setStatus(msg("saveNotesError"));
      return false;
    }
  }

  function getNotes(code, section) {
    const entry = notes[progressKey(code, section)];
    return entry ? structuredClone(entry) : { claims: [], confusions: [], updated: "" };
  }

  // Adds reviewed claims to the section's notes after the old ones (duplicates dropped, oldest
  // trimmed at the cap). Confusions are replaced: the latest session says what is still unclear.
  function addNotes(code, section, claims, confusions) {
    if (!findTopic(code, section)) return false;
    const key = progressKey(code, section);
    const note = studyTool("note", { old: notes[key], claims, confusions, now: new Date().toISOString() });
    return putNotes({ ...notes, [key]: note });
  }

  function clearNotes(code, section) {
    const next = { ...notes };
    delete next[progressKey(code, section)];
    return putNotes(next);
  }

  // Prerequisites from the catalog's `needs`: "1.1" (same course) or "EEE 209/3.1".
  function prereqs(code, section) {
    const found = findTopic(code, section);
    return studyTool("prereqs", { code, needs: found?.topic.needs || [] })
      .filter(ref => findTopic(ref.code, ref.section));
  }

  // This section's notes (newest claims first, then open confusions), then claims saved for its
  // prerequisites, cut at 1500 chars.
  function knownText(code, section) {
    return studyTool("known", {
      note: notes[progressKey(code, section)],
      earlier: prereqs(code, section).map(ref => ({ name: ref.code + " " + ref.section, note: notes[progressKey(ref.code, ref.section)] })),
    });
  }

  function put(next) {
    try {
      BSDStore.setItem(storageKey, JSON.stringify(next));
      state = next;
      return true;
    } catch {
      setStatus(msg("saveProgressError"));
      return false;
    }
  }

  function statusOf(code, section) { return state.progress[progressKey(code, section)] || ""; }

  function setProgress(code, section, status) {
    if (!findTopic(code, section) || (status && typeof status !== "string")) return false;
    const next = studyTool("setProgress", { raw: state, key: progressKey(code, section), value: status });
    return next ? put(next) : false;
  }

  function rootFor(term) {
    return studyTool("folder", { term: term || currentTerm(), base: state.root, roots: state.roots });
  }

  function setRoot(root, term) {
    return put(studyTool("setFolder", { raw: state, key: term || currentTerm(), value: root }));
  }

  function counts() {
    const statuses = catalog().flatMap(c => c.topics.map(t => statusOf(c.code, t.section)));
    return studyTool("counts", { statuses });
  }

  // Both builds can import individual handbook PDFs by course code.
  function mountHandbooks() {
    const field = document.querySelector(".study-root");
    const save = byId("study-root-save");
    if (!field || !save || !window.PlannerHandbookFiles) return;
    // The website ships every handbook (handbooks/), so it needs no folder field or upload button.
    if (window.PLANNER_WEB) { field.hidden = true; save.hidden = true; return; }
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".pdf,application/pdf"; input.multiple = true; input.hidden = true;
    const add = create(page("handbookButton", {}));
    add.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const files = [...input.files];
      input.value = "";
      if (!files.length) return;
      try {
        const saved = await window.PlannerHandbookFiles.add(files);
        handbookCache = { key: "", data: null };
        sectionPages.clear();
        const all = await window.PlannerHandbookFiles.list();
        setStatus(saved.length ? msg("added", { saved, all }) : msg("badName"));
      } catch (error) { setStatus(String(error?.message || error)); }
    });
    save.after(add, input);
  }

  // ── Handbook text (PDF.js, loaded on demand) ──
  const sectionPages = new Map();

  // An imported or configured handbook takes precedence over the full bundled copy.
  let handbookCache = { key: "", data: null };
  async function handbookData(code) {
    const root = window.PLANNER_WEB ? "" : rootFor(termOf(code));
    const key = root + "|" + code;
    if (handbookCache.key !== key) {
      let bytes = null;
      try {
        bytes = await window.PlannerHandbookFiles?.read(code);
      } catch { /* a configured folder or bundled handbook may still be available */ }
      if (!bytes && invoke && root) {
        try { bytes = await invoke("study_handbook", { root, course: code }); } catch { /* missing folder handbook */ }
      }
      const bundled = window.BUET_HANDBOOKS?.[termOf(code)]?.[code]?.file;
      if (!bytes && bundled && !window.PLANNER_WEB) {
        try {
          const response = await fetch(bundled);
          if (response.ok) bytes = await response.arrayBuffer();
        } catch { /* handbook is unavailable */ }
      }
      handbookCache = { key, data: bytes ? new Uint8Array(bytes) : null };
    }
    // PDF.js takes ownership of the buffer it is given, so hand it a copy.
    return handbookCache.data ? handbookCache.data.slice() : null;
  }

  async function excerptFor(code, topic) {
    if (topic.noText) return { text: "", note: msg("excerptNoText") };
    const data = await handbookData(code);
    if (!data) return { text: "", note: msg(window.PLANNER_WEB ? "excerptNoPdfWeb" : "excerptNoPdfDesktop") };
    const asset = path => new URL("vendor/pdfjs/" + path, location.href).href;
    const pdfjs = await import(asset("pdf.min.mjs"));
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = asset("pdf.worker.min.mjs");
    const task = pdfjs.getDocument({
      data,
      cMapUrl: asset("cmaps/"), standardFontDataUrl: asset("standard_fonts/"),
      wasmUrl: asset("wasm/"), iccUrl: asset("iccs/"), isEvalSupported: false,
    });
    const pdf = await task.promise;
    try {
      const pageText = async n => (await (await pdf.getPage(n)).getTextContent()).items.map(i => i.str || "").join(" ").replace(/\s+/g, " ").trim();
      for (let n = 1; n <= pdf.numPages; n++) {
        const text = await pageText(n);
        const at = headingPlace(text, topic);
        if (at < 0) continue;
        sectionPages.set(code + "/" + topic.section, n);
        let body = text.slice(at);
        if (n < pdf.numPages) body += " " + await pageText(n + 1);
        return { text: body.slice(0, 6000), page: n };
      }
      return { text: "", note: msg("excerptMissing") };
    } finally {
      void task.destroy();
    }
  }

  // "2.2 Synchronous motors": section number then the heading's first word (`heading`, or the
  // title's first word), so worked problems numbered like sections ("2.2 Chapman, Problem 4-1")
  // do not match. `at` is the number the handbook prints when it differs from the topic's own, which
  // stays because saved progress uses it.
  function headingPlace(text, topic) {
    const word = topic.heading || (topic.title.match(/^[A-Za-z0-9-]+/) || [""])[0];
    return window.PlannerBlood.ask("pages_tool", "heading", { text, number: topic.at || topic.section, word });
  }

  const readingFor = (files, number) => studyTool("reading", { files: files || [], number });

  // Opens the course handbook in the reader, at the topic's section when one is given.
  async function openHandbook(course, topic, record = true) {
    if (!window.PlannerHandbookReader) return false;
    setStatus(msg("opening", { code: course.code }));
    try {
      const data = await handbookData(course.code);
      if (!data) {
        setStatus(msg(window.PLANNER_WEB ? "noHandbookWeb" : "noHandbookDesktop", { code: course.code }));
        return false;
      }
      const known = topic ? sectionPages.get(course.code + "/" + topic.section) : 0;
      const opened = await window.PlannerHandbookReader.open({
        title: msg("handbookTitle", { code: course.code, title: course.title, section: topic?.section || "", topicTitle: topic?.title || "" }),
        fileName: course.code.replace(/\s+/g, "") + ".pdf",
        data,
        page: known,
        findPage: topic && !known ? pdf => findSectionPage(pdf, course.code, topic) : null,
      });
      setStatus("");
      if (!opened) return false;
      if (record) window.PlannerDashboard?.recordFile({
        sem: termOf(course.code), id: "handbook:" + course.code,
        title: msg("handbookTitle", { code: course.code, title: course.title }),
        open: () => openHandbook(course, topic, false),
      });
      return true;
    } catch (error) {
      setStatus(msg("openFailed", { error: String(error?.message || error) }));
      return false;
    }
  }

  async function findSectionPage(pdf, code, topic) {
    for (let n = 1; n <= pdf.numPages; n++) {
      const text = (await (await pdf.getPage(n)).getTextContent()).items.map(i => i.str || "").join(" ").replace(/\s+/g, " ").trim();
      if (headingPlace(text, topic) < 0) continue;
      sectionPages.set(code + "/" + topic.section, n);
      return n;
    }
    return 0;
  }

  // ── Rendering ──
  const byId = id => document.getElementById(id);
  const noop = () => {};
  let selected = "";
  let picked = ""; // the section on the stage; empty follows nextTopic
  let mapOpen = false;

  function setStatus(message) {
    const el = byId("study-status");
    if (el) el.textContent = message || "";
  }

  function renderCounts() {
    const box = byId("study-counts");
    if (!box) return;
    box.textContent = page("counts", { counts: counts() });
  }

  // Earlier sections of the same course that a section builds on.
  const needsHere = (course, section) => prereqs(course.code, section).filter(ref => ref.code === course.code).map(ref => ref.section);

  // What to study next in a course: an unmarked topic with a lesson under way, then the first
  // unmarked topic whose prerequisites in this course are done, then any unmarked one, then revision.
  function nextTopic(course) {
    const topics = course.topics.map(({ section }) => ({
      section, status: statusOf(course.code, section), needs: needsHere(course, section),
      lesson: window.Learn?.latestForSection?.(course.code, section)?.updated,
    }));
    return course.topics[studyTool("next", { topics })] || null;
  }

  const termLabel = term => window.BUET_CATALOG?.SEMESTERS?.[term]?.label || term.replace(/^L(\d)T(\d)$/, "L-$1 T-$2");

  function topicRows(course) {
    return course.topics.map(t => ({
      section: t.section,
      title: t.title,
      status: statusOf(course.code, t.section),
      saved: getNotes(course.code, t.section).claims.length,
      needs: needsHere(course, t.section),
      outside: prereqs(course.code, t.section).filter(r => r.code !== course.code).map(r => r.code + " " + r.section),
    }));
  }

  function handleAction(course, topic, [action, arg], event) {
    if (action === "mapKey") {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      showTopic(arg, true);
      return;
    }
    if (action === "topic") {
      showTopic(arg, !!event?.target?.closest?.(".study-map-node"));
      return;
    }
    if (!course || !topic) return;
    const semCode = termOf(course.code);
    if (action === "resume") window.Learn.resumeSection(course.code, topic.section);
    else if (action === "read") void openHandbook(course, topic);
    else if (action === "teach") window.Learn?.startForSection(course, topic, "teach");
    else if (action === "past") window.TermFinals?.open?.({ sem: semCode, course: course.code, section: topic.section, back: { sem: semCode, course: course.code, section: topic.section, title: topic.title } });
    else if (action === "ask") window.AssistantAsk?.({ about: course.code + " " + topic.section + " " + topic.title });
    else if (action === "clearNotes") {
      if (confirm(msg("clearNotesConfirm", { code: course.code, section: topic.section })) && clearNotes(course.code, topic.section)) render();
    } else if (action === "mark") {
      // Stay on this topic after marking it; the next one is offered below.
      if (setProgress(course.code, topic.section, arg)) { picked = topic.section; render(); }
    }
  }

  function render() {
    const select = byId("study-course");
    const list = byId("study-topics");
    if (!select || !list) return;
    const term = currentTerm();
    const termSelect = byId("study-term");
    const terms = TERMS.filter(t => canShow(t) || t === term).map(t => ({ value: t, label: termLabel(t) }));
    const courses = catalog(term);
    if (!selected || !courses.some(c => c.code === selected)) { selected = courses[0]?.code || ""; picked = ""; }
    const root = byId("study-root");
    if (root && document.activeElement !== root) root.value = rootFor(term);
    const course = courses.find(c => c.code === selected) || null;
    // Rebuilding must not drop keyboard focus.
    const focus = byId("view-study").contains(document.activeElement) && document.activeElement.dataset.key;
    const next = course ? nextTopic(course) : null;
    const topic = course ? (course.topics.find(t => t.section === picked) || next || course.topics[0]) : null;
    const semCode = course ? termOf(course.code) : term;
    const qCount = course && topic ? (window.TermFinals?.countFor?.(semCode, course.code, topic.section) || 0) : 0;
    const courseQCount = course ? (qCount || window.TermFinals?.countFor?.(semCode, course.code) || 0) : 0;
    const view = page("page", {
      terms,
      termLabel: termLabel(term),
      courses: courses.map(({ code, title }) => ({ code, title })),
      course: course ? { code: course.code, title: course.title } : null,
      counts: counts(),
      mapOpen,
      topic: topic ? {
        section: topic.section,
        title: topic.title,
        goal: topic.goal,
        status: statusOf(course.code, topic.section),
        hasLesson: !!window.Learn?.latestForSection(course.code, topic.section),
      } : null,
      next: next ? { section: next.section, title: next.title } : null,
      notes: course && topic ? getNotes(course.code, topic.section) : null,
      qCount,
      courseQCount,
      topics: course ? topicRows(course) : [],
    });
    if (termSelect) {
      draw(termSelect, view.termOptions, noop);
      termSelect.value = term;
    }
    draw(select, view.courseOptions, noop);
    select.dataset.courses = courses.map(c => c.code).join();
    select.value = selected;
    for (const id of ["study-open-handbook", "study-map-toggle"]) byId(id).hidden = view.hideCourseControls;
    select.closest("label").hidden = view.hideCourseControls;
    byId("study-route-heading").textContent = view.routeHeading;
    byId("study-counts").textContent = view.counts;
    const run = (action, event) => handleAction(course, topic, action, event);
    draw(byId("study-strip"), view.strip, noop);
    draw(list, view.topics, run);
    draw(byId("study-stage"), view.stage, run);
    const mapBox = byId("study-map");
    if (mapBox) {
      mapBox.hidden = view.hideMap;
      draw(mapBox, view.map, run);
    }
    if (focus) byId("view-study").querySelector('[data-key="' + focus + '"]')?.focus({ preventScroll: true });
  }

  function showTopic(section, scroll) {
    picked = section;
    render();
    const stage = byId("study-stage");
    stage.classList.remove("is-turning");
    void stage.offsetWidth; // restart the entrance
    stage.classList.add("is-turning");
    if (scroll || stage.getBoundingClientRect().top < 0 || innerWidth <= 900) {
      stage.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }

  // ── Knowledge map: one column per chapter, sections as nodes coloured by status, arrows from
  // each prerequisite. Prerequisites in other courses are listed under the node. ──
  function mapLayout(course) {
    const layout = studyTool("map", { topics: course.topics.map(({ section }) => ({ section, needs: needsHere(course, section) })) });
    const nodes = layout.nodes.map((place, i) => ({ topic: course.topics[i], ...place }));
    return { ...layout, nodes, edges: layout.edges.map(({ from, to, d }) => ({ from: nodes[from], to: nodes[to], d })) };
  }

  function renderMap(course) {
    const box = byId("study-map");
    if (!box) return;
    const view = page("map", { mapOpen, course: course ? { code: course.code } : null, topics: course ? topicRows(course) : [] });
    box.hidden = view.hideMap;
    if (!view.hideMap) draw(box, view.map, (action, event) => handleAction(course, null, action, event));
  }

  // Lines the learner kept unchanged keep the tutor's "derived from" links; edited lines lose them.
  const reviewedClaims = (drafted, texts) => studyTool("reviewed", { drafted, texts });

  function init() {
    if (!byId("view-study")) return;
    byId("study-course").addEventListener("change", event => { selected = event.target.value; picked = ""; setStatus(""); render(); });
    byId("study-term")?.addEventListener("change", event => {
      if (!canShow(event.target.value)) return;
      sem = event.target.value;
      selected = picked = "";
      setStatus("");
      render();
    });
    mountHandbooks();
    byId("study-root-save").addEventListener("click", () => {
      if (setRoot(byId("study-root").value)) { handbookCache = { key: "", data: null }; setStatus(msg("folderSaved", { termLabel: termLabel(currentTerm()) })); render(); }
    });
    window.StudyDraw?.mount(byId("study-draw"));
    byId("study-open-handbook")?.addEventListener("click", () => {
      const course = catalog().find(c => c.code === selected);
      if (course) void openHandbook(course);
    });
    byId("study-map-toggle").addEventListener("click", () => {
      mapOpen = !mapOpen;
      const toggle = page("mapToggle", { mapOpen });
      byId("study-map-toggle").textContent = toggle.text;
      byId("study-map-toggle").setAttribute("aria-expanded", toggle.expanded);
      renderMap(catalog().find(c => c.code === selected));
    });
    document.addEventListener("planner:view", event => {
      if (event.detail !== "study") return;
      render();
    });
    document.addEventListener("planner:backup-restored", () => render());
  }

  window.Study = {
    statusOf, setProgress, setRoot, rootFor, counts,
    terms: studyTerms, term: currentTerm, termOf, headingPlace, readingFor,
    setTerm: term => { if (!canShow(term)) return false; sem = term; selected = picked = ""; render(); return true; },
    selectCourse(term, code) {
      const codes = window.CGPA?.codesOf(code) || [code];
      const course = catalog(term).find(c => codes.includes(c.code));
      if (!course) return false;
      sem = term;
      selected = course.code;
      picked = "";
      render();
      return true;
    },
    openTopic(term, code, section) {
      const targetTerm = term || termOf(code);
      const codes = window.CGPA?.codesOf(code) || [code];
      const course = catalog(targetTerm).find(c => codes.includes(c.code));
      if (!course) return false;
      sem = targetTerm;
      selected = course.code;
      picked = section && course.topics.some(t => t.section === section) ? section : "";
      window.Learn?.showTab?.("sections");
      render();
      return true;
    },
    topicTitle: (code, section) => { const found = findTopic(code, section); return found ? code + " " + section + " " + found.topic.title : ""; },
    nextTopic,
    openHandbook: code => { const course = catalog(termOf(code)).find(c => c.code === code); return course ? openHandbook(course) : Promise.resolve(false); },
    getSession, saveSession, getNotes, addNotes, clearNotes, knownText, reviewedClaims, prereqs, mapLayout,
    root: () => rootFor(),
    excerptFor: (code, section) => { const found = findTopic(code, section); return found ? excerptFor(code, found.topic) : Promise.resolve({ text: "" }); },
    render: () => render(),
    getBackup: () => ({ ...structuredClone(state), notes: structuredClone(notes) }),
    // Older backups have no notes: keep the current ones.
    restoreBackup: raw => put(normalize(raw)) && (!isRecord(raw) || raw.notes === undefined || putNotes(raw.notes)),
  };
  init();
})();
