(function () {
  "use strict";

  // Study tab: handbook-section routes (study-catalog.js), per-section progress and
  // the user's reading lists. The tutor is in learn.js.
  // Shapes: context/data-model.md.
  const storageKey = "bsd_study_v1";
  const TERMS = ["L1T1", "L1T2", "L2T1", "L2T2", "L3T1", "L3T2", "L4T1", "L4T2"];
  const STATUS = { ready: "Done", review: "Revise again" };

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
      setStatus("Could not save the tutor session.");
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
      setStatus("Could not save study notes.");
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
      setStatus("Could not save study progress.");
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
    const input = el("input");
    input.type = "file"; input.accept = ".pdf,application/pdf"; input.multiple = true; input.hidden = true;
    const add = button("Add handbook PDFs", () => input.click());
    add.id = "study-handbooks";
    add.title = "Pick handbook PDFs named by course, like EEE205.pdf. They stay on this device.";
    input.addEventListener("change", async () => {
      const files = [...input.files];
      input.value = "";
      if (!files.length) return;
      try {
        const saved = await window.PlannerHandbookFiles.add(files);
        handbookCache = { key: "", data: null };
        sectionPages.clear();
        const all = await window.PlannerHandbookFiles.list();
        setStatus(saved.length
          ? "Added " + saved.join(", ") + ". Handbooks on this device: " + all.join(", ") + "."
          : "Name each file by its course code, like EEE205.pdf, then add it again.");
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
    if (topic.noText) return { text: "", note: "This section is mostly page images and tables, so the tutor gets no handbook text. Describe the figure or table you are working from." };
    const data = await handbookData(code);
    if (!data) return { text: "", note: window.PLANNER_WEB
      ? "This course has no handbook on the site yet, so the tutor teaches without it."
      : "Add the course PDF with Add handbook PDFs or set this term's study folder so the tutor can read it." };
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
      return { text: "", note: "The section heading was not found in the handbook text." };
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
    setStatus("Opening the " + course.code + " handbook…");
    try {
      const data = await handbookData(course.code);
      if (!data) {
        setStatus(window.PLANNER_WEB
          ? "This course has no handbook on the site yet."
          : "No handbook found for " + course.code + ". Add the course PDF with Add handbook PDFs or set this term's study folder.");
        return false;
      }
      const known = topic ? sectionPages.get(course.code + "/" + topic.section) : 0;
      const opened = await window.PlannerHandbookReader.open({
        title: course.code + " · " + course.title + (topic ? " · " + topic.section + " " + topic.title : ""),
        fileName: course.code.replace(/\s+/g, "") + ".pdf",
        data,
        page: known,
        findPage: topic && !known ? pdf => findSectionPage(pdf, course.code, topic) : null,
      });
      setStatus("");
      if (!opened) return false;
      if (record) window.PlannerDashboard?.recordFile({
        sem: termOf(course.code), id: "handbook:" + course.code,
        title: course.code + " · " + course.title,
        open: () => openHandbook(course, topic, false),
      });
      return true;
    } catch (error) {
      setStatus("Could not open the handbook: " + String(error?.message || error));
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
  let selected = "";
  let picked = ""; // the section on the stage; empty follows nextTopic
  let session = null;

  function setStatus(message) {
    const el = byId("study-status");
    if (el) el.textContent = message || "";
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, onClick, className) {
    const b = el("button", className || "planner-button", label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  function renderCounts() {
    const box = byId("study-counts");
    if (!box) return;
    const c = counts();
    box.textContent = "Whole term: " + c.ready + " of " + c.total + " topics done, " + c.review + " to revise again, " + c.open + " not started.";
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

  function render() {
    const select = byId("study-course");
    const list = byId("study-topics");
    if (!select || !list) return;
    const term = currentTerm();
    const termSelect = byId("study-term");
    if (termSelect) {
      const terms = TERMS.filter(t => canShow(t) || t === term);
      if ([...termSelect.options].map(o => o.value).join() !== terms.join()) {
        termSelect.replaceChildren(...terms.map(t => new Option(termLabel(t), t)));
      }
      termSelect.value = term;
    }
    const courses = catalog(term);
    if (!selected || !courses.some(c => c.code === selected)) { selected = courses[0]?.code || ""; picked = ""; }
    const wanted = courses.map(c => c.code).join();
    if (select.dataset.courses !== wanted) {
      select.replaceChildren(...courses.map(c => new Option(c.code + " · " + c.title, c.code)));
      select.dataset.courses = wanted;
    }
    select.value = selected;
    const root = byId("study-root");
    if (root && document.activeElement !== root) root.value = rootFor(term);
    renderCounts();
    const course = courses.find(c => c.code === selected);
    for (const id of ["study-open-handbook", "study-map-toggle"]) byId(id).hidden = !course;
    select.closest("label").hidden = !course;
    if (!course) {
      byId("study-stage").replaceChildren(
        el("h3", "page-fact", "No topics for " + termLabel(term) + " yet"),
        el("p", "page-note", "Handbooks, topics and past questions are not ready for this term. Lessons on anything you type still work, and so do Notes and your files. To study another term, pick it above."));
      for (const id of ["study-route-heading", "study-counts"]) byId(id).textContent = "";
      byId("study-strip").replaceChildren();
      list.replaceChildren();
      byId("study-map").hidden = true;
      return;
    }
    // Rebuilding must not drop keyboard focus.
    const focus = byId("view-study").contains(document.activeElement) && document.activeElement.dataset.key;
    const next = nextTopic(course);
    const topic = course.topics.find(t => t.section === picked) || next || course.topics[0];
    byId("study-stage").replaceChildren(topicCard(course, topic, next));
    renderRoute(course, topic);
    renderMap(course);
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

  function renderRoute(course, current) {
    const status = t => statusOf(course.code, t.section);
    const done = course.topics.filter(t => status(t) === "ready").length;
    byId("study-route-heading").textContent = done + " of " + course.topics.length + " done in " + course.code;
    const bars = [...byId("study-strip").children];
    // Bars are reused so a changed status fills instead of jumping.
    if (bars.length !== course.topics.length) byId("study-strip").replaceChildren(...course.topics.map(() => el("i")));
    [...byId("study-strip").children].forEach((bar, i) => {
      bar.className = "is-" + (status(course.topics[i]) || "open") + (course.topics[i] === current ? " is-current" : "");
    });
    byId("study-topics").replaceChildren(...course.topics.map(t => {
      const li = el("li"), pick = button("", () => showTopic(t.section), "study-pick-topic is-" + (status(t) || "open"));
      li.dataset.section = t.section;
      pick.dataset.key = "topic-" + t.section;
      if (t === current) pick.setAttribute("aria-current", "true");
      pick.append(el("span", "study-num", t.section), el("span", "study-name", t.title), el("span", "study-state", STATUS[status(t)] || ""));
      li.append(pick);
      return li;
    }));
  }

  function topicCard(course, topic, next) {
    const status = statusOf(course.code, topic.section);
    const lesson = window.Learn?.latestForSection(course.code, topic.section);
    const li = el("div", "study-topic" + (status ? " is-" + status : ""));
    const lead = topic !== next ? "" : status === "review" ? "Revise: " : lesson ? "Carry on: " : "Next: ";
    li.append(el("h3", "page-fact", lead + topic.title));
    li.append(el("p", "study-goal", topic.section + ". " + topic.goal));

    const saved = getNotes(course.code, topic.section);
    if (saved.claims.length || saved.confusions.length) {
      const box = el("details", "study-notes");
      box.append(el("summary", "", "Your notes (" + saved.claims.length + ")"));
      if (saved.claims.length) {
        const list = el("ul");
        list.append(...saved.claims.map(c => el("li", "", c.text)));
        box.append(list);
      }
      if (saved.confusions.length) {
        box.append(el("p", "study-label", "Still unclear"));
        const list = el("ul", "study-confusions");
        list.append(...saved.confusions.map(c => el("li", "", c)));
        box.append(list);
      }
      box.append(button("Clear notes", () => {
        if (confirm("Delete the saved notes for " + course.code + " " + topic.section + "?") && clearNotes(course.code, topic.section)) render();
      }));
      li.append(box);
    }

    const actionItem = (label, hintText, onClick, className, wrapClass) => {
      const wrap = el("div", "study-action" + (wrapClass ? " " + wrapClass : ""));
      wrap.append(button(label, onClick, className), el("span", "cgpa-hint study-action-hint", hintText));
      return wrap;
    };
    const semCode = termOf(course.code);
    const qCount = window.TermFinals?.countFor?.(semCode, course.code, topic.section) || 0;
    const courseQCount = qCount ? qCount : (window.TermFinals?.countFor?.(semCode, course.code) || 0);
    const pastLabel = qCount ? "Past questions" : "All " + course.code + " questions";
    const pastHint = qCount
      ? qCount + (qCount === 1 ? " real question. No AI needed." : " real questions. No AI needed.")
      : courseQCount
        ? courseQCount + (courseQCount === 1 ? " real question. No AI needed." : " real questions. No AI needed.")
        : "Real past questions. No AI needed.";
    const actions = el("div", "planner-actions study-actions");
    if (lesson) {
      actions.append(actionItem("Resume", "Continue your saved lesson.", () => window.Learn.resumeSection(course.code, topic.section), "planner-button page-main", "study-action-resume"));
    }
    actions.append(
      actionItem("Read", "Handbook pages. No AI needed.", () => void openHandbook(course, topic), "planner-button"),
      actionItem("Teach me", "A lesson with the AI tutor.", () => window.Learn?.startForSection(course, topic, "teach"), "planner-button" + (lesson ? "" : " page-main")),
      actionItem(pastLabel, pastHint, () => window.TermFinals?.open?.({ sem: semCode, course: course.code, section: topic.section, back: { sem: semCode, course: course.code, section: topic.section, title: topic.title } }), "planner-button"),
      actionItem("Ask", "Ask anything about this topic.", () => window.AssistantAsk?.({ about: course.code + " " + topic.section + " " + topic.title }), "planner-button"),
    );
    li.append(actions);

    const mark = el("div", "study-marks");
    mark.setAttribute("role", "group");
    mark.setAttribute("aria-label", "Status of " + course.code + " " + topic.section);
    mark.append(...[["", "Not started"], ...Object.entries(STATUS)].map(([value, label]) => {
      // Stay on this topic after marking it; the next one is offered below.
      const b = button(label, () => { if (setProgress(course.code, topic.section, value)) { picked = topic.section; render(); } }, "study-set");
      b.dataset.key = "mark-" + value;
      b.setAttribute("aria-pressed", String(value === status));
      return b;
    }));
    li.append(mark);
    if (next && next !== topic) li.append(button("Next: " + next.section + " " + next.title, () => showTopic(next.section), "study-onward"));
    if (!next) li.append(el("p", "page-note", "Every topic in " + course.code + " is done."));
    return li;
  }

  // ── Knowledge map: one column per chapter, sections as nodes coloured by status, arrows from
  // each prerequisite. Prerequisites in other courses are listed under the node. ──
  const NODE_W = 150, NODE_H = 46; // as in blood/study.blood
  let mapOpen = false;

  function mapLayout(course) {
    const layout = studyTool("map", { topics: course.topics.map(({ section }) => ({ section, needs: needsHere(course, section) })) });
    const nodes = layout.nodes.map((place, i) => ({ topic: course.topics[i], ...place }));
    return { ...layout, nodes, edges: layout.edges.map(({ from, to, d }) => ({ from: nodes[from], to: nodes[to], d })) };
  }

  function svg(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderMap(course) {
    const box = byId("study-map");
    if (!box) return;
    box.hidden = !mapOpen;
    if (!mapOpen || !course) return;
    const { nodes, edges, width, height } = mapLayout(course);
    const root = svg("svg", { viewBox: "0 0 " + width + " " + height, width, height, role: "img", "aria-label": course.code + " section map" });
    const defs = svg("defs");
    const marker = svg("marker", { id: "study-arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" });
    marker.append(svg("path", { d: "M0 0L10 5L0 10z", class: "study-map-arrowhead" }));
    defs.append(marker);
    root.append(defs);
    for (const { from, to, d } of edges) {
      root.append(svg("path", { d, class: "study-map-edge", "marker-end": "url(#study-arrow)" }));
    }
    for (const node of nodes) {
      const t = node.topic;
      const status = statusOf(course.code, t.section) || "open";
      const saved = getNotes(course.code, t.section).claims.length;
      const g = svg("g", { class: "study-map-node is-" + status, tabindex: 0, role: "button",
        "aria-label": course.code + " " + t.section + " " + t.title + ", " + (STATUS[status] || "Not started") + (saved ? ", " + saved + " notes" : "") });
      g.append(svg("title", {}, t.section + " " + t.title));
      g.append(svg("rect", { x: node.x, y: node.y, width: NODE_W, height: NODE_H, rx: 9 }));
      const label = t.title.length > 22 ? t.title.slice(0, 21) + "…" : t.title;
      g.append(svg("text", { x: node.x + 9, y: node.y + 18, class: "study-map-num" }, t.section + (saved ? "  · " + saved + " notes" : "")));
      g.append(svg("text", { x: node.x + 9, y: node.y + 35 }, label));
      const outside = prereqs(course.code, t.section).filter(r => r.code !== course.code);
      if (outside.length) g.append(svg("text", { x: node.x + 2, y: node.y + NODE_H + 12, class: "study-map-ext" }, "needs " + outside.map(r => r.code + " " + r.section).join(", ")));
      const open = () => showTopic(t.section, true);
      g.addEventListener("click", open);
      g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      root.append(g);
    }
    const legend = el("p", "cgpa-hint study-map-legend", "Arrows point from a prerequisite to the section that builds on it. Press a section to open it below.");
    box.replaceChildren(root, legend);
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
      if (setRoot(byId("study-root").value)) { handbookCache = { key: "", data: null }; setStatus("Folder saved for " + termLabel(currentTerm()) + "."); render(); }
    });
    window.StudyDraw?.mount(byId("study-draw"));
    byId("study-open-handbook")?.addEventListener("click", () => {
      const course = catalog().find(c => c.code === selected);
      if (course) void openHandbook(course);
    });
    byId("study-map-toggle").addEventListener("click", () => {
      mapOpen = !mapOpen;
      byId("study-map-toggle").textContent = mapOpen ? "Hide map" : "Show map";
      byId("study-map-toggle").setAttribute("aria-expanded", String(mapOpen));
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
