/* Course notebooks. Markdown is rendered by the same escaped renderer used in Study. */
(function () {
  "use strict";

  const KEY = "bsd_notebooks_v1";
  // The page editor stops at the limits that blood/notes.blood enforces.
  const MAX_BODY = 16000, MAX_LINKS = 30, MAX_INK_POINTS = 2500;
  const SKETCH = Object.freeze({ width: 1000, height: 560 });
  let sketchPad, historyPad;
  const $ = id => document.getElementById(id);
  const { ask, create, replace } = window.PlannerView;
  const page = (part, data) => ask("notebooks", { part, ...data });
  const labels = page("labels");
  const now = () => new Date().toISOString();

  // Cleaning, limits and page versions are in blood/notes.blood.
  const notesTool = (op, input) => window.PlannerBlood.ask("notes_tool", op, input);
  const normalize = raw => notesTool("clean", { raw });

  let state;
  try { state = normalize(JSON.parse(BSDStore.getItem(KEY))); }
  catch { state = normalize(); }

  const byId = id => state.notes.find(note => note.id === id);
  const list = (sem = "", course = "", search = "") => {
    const pages = state.notes.map(({ sem, course, title, body }) => ({ sem, course, title, body }));
    return notesTool("list", { pages, sem, course, search }).map(at => state.notes[at])
      .sort((a, b) => b.updated.localeCompare(a.updated) || a.title.localeCompare(b.title));
  };
  const backlinks = id => list().filter(note => note.links.includes(id));

  function put(next) {
    BSDStore.setItem(KEY, JSON.stringify(next));
    state = next;
    document.dispatchEvent(new Event("planner:notebooks-changed"));
  }

  function save(raw) {
    const existing = byId(raw.id);
    const next = notesTool("save", { state, raw, id: existing?.id || crypto.randomUUID(), now: now() });
    if (!next) return existing;
    put(next);
    return state.notes[0];
  }

  function restoreVersion(id, index) {
    const snapshot = byId(id)?.history?.[index];
    if (!Number.isInteger(index) || !snapshot) throw new Error(labels.unavailable);
    return save({ ...snapshot, id });
  }

  function remove(id) {
    put(notesTool("remove", { state, id }));
  }

  let draft = null, dirty = false;
  const feedback = message => { $("notebooks-status").textContent = message; };

  function options(select, choices) {
    const previous = select.value;
    select.replaceChildren(...choices.map(create));
    if (choices.some(([, attrs]) => attrs.value === previous)) select.value = previous;
  }

  function courseOptions(id, sem) {
    const courses = window.BUET_CATALOG?.SEMESTERS[sem]?.courses || [];
    options($(id), page("choices", { courses, editor: id === "notebooks-note-course" }));
  }

  function selectPane(name) {
    const pane = page("pane", { name });
    $("notes-pages").hidden = pane.hidePages;
    $("learn-pane-knowledge").hidden = pane.hideLessons;
    for (const button of document.querySelectorAll("[data-notes-pane]")) {
      const active = pane[button.dataset.notesPane];
      button.classList.toggle(pane.class, active);
      button.setAttribute("aria-pressed", String(active));
    }
    window.LearnKnowledge?.render();
  }

  function openLessons(clearSearch = false) {
    if (clearSearch) {
      $("notebooks-search").value = "";
      renderList();
    }
    selectPane("lessons");
    if (window.PlannerNav) window.PlannerNav.open("notebooks");
    else document.querySelector('[data-academics-link="notebooks"]')?.click();
  }

  function renderList() {
    const sem = $("notebooks-filter-term").value, course = $("notebooks-filter-course").value;
    const search = $("notebooks-search").value;
    const notes = list(sem, course, search).map(({ id, title, course, updated }) => {
      const time = Date.parse(updated);
      const day = Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
      return { id, title, course, day };
    });
    const view = page("list", { notes, id: draft?.id, total: state.notes.length,
      term: window.BUET_CATALOG.SEMESTERS[sem]?.label, course, search });
    $("notes-page-count").textContent = view.count;
    replace($("notebooks-list"), view.view, runLink);
    $("notebooks-fact").textContent = view.fact;
    $("notebooks-empty").textContent = view.empty;
    $("view-notebooks").classList.toggle(view.class, view.blank);
  }

  function changed() {
    dirty = true;
    feedback(labels.dirty);
  }

  function showGraph(output, expression, from, to) {
    const { points, plot } = window.EngineeringTools.graph(expression, from, to);
    const chart = window.PlannerPlots.chart(labels.graph, plot, { xLabel: labels.x, yLabel: labels.y });
    const [label, value] = page("graph", { count: points.length }).map(create);
    const probe = label.querySelector("input");
    function inspect() {
      const [x, y] = points[Number(probe.value)];
      const pair = page("sample", { x: window.PlannerPlots.format(x), missing: y === null,
        y: y === null ? null : window.PlannerPlots.format(y) });
      value.textContent = pair;
      probe.setAttribute("aria-valuetext", pair);
    }
    probe.addEventListener("input", inspect);
    output.append(chart, label, value);
    window.PlannerPlots.draw(chart.querySelector("canvas"));
    inspect();
  }

  function runnablePreview(body) {
    const rendered = window.LearnUI.md(body);
    for (const code of rendered.querySelectorAll("pre > code[data-notebook-block]")) {
      const kind = code.dataset.notebookBlock;
      const container = create(page("runner", { kind }));
      const output = container.lastElementChild;
      const inputs = container.querySelectorAll("input");
      const run = container.querySelector("button");
      run.addEventListener("click", () => {
        output.replaceChildren();
        try {
          const source = code.textContent.trim();
          if (kind === "calc") {
            if (source.length > 200) throw new Error(labels.expression);
            const result = window.EngineeringTools.math(source, "value", inputs[0].value);
            output.textContent = page("result", { value: window.PlannerPlots.format(result) });
          } else if (kind === "plot") {
            showGraph(output, source, inputs[0].value, inputs[1].value);
          } else {
            if (source.length > 6000) throw new Error(labels.netlist);
            const { nodes, branches } = window.EngineeringTools.circuit(source);
            output.append(window.PlannerPlots.table(labels.nodes, labels.nodeHeads, nodes),
              window.PlannerPlots.table(labels.branches, labels.branchHeads, branches));
          }
        } catch (error) { output.textContent = error.message; }
      });
      for (const input of inputs) input.addEventListener("keydown", event => {
        if (event.key === "Enter") { event.preventDefault(); run.click(); }
      });
      code.parentElement.after(container);
    }
    return rendered;
  }

  function preview() {
    const view = page("preview", { body: draft?.body });
    $("notebooks-preview").replaceChildren(...view.view.map(create), ...(view.markdown ? [runnablePreview(draft.body)] : []));
  }

  function previewVersion() {
    const selected = $("notebooks-version-select").value;
    const item = selected ? byId(draft?.id)?.history?.[Number(selected)] : null;
    const view = page("version", { present: !!item, title: item?.title, body: item?.body, course: item?.course,
      term: window.BUET_CATALOG?.SEMESTERS[item?.sem]?.label || item?.sem, ink: !!item?.ink.length });
    $("notebooks-version-restore").disabled = view.disabled;
    $("notebooks-version-ink").hidden = view.hideInk;
    historyPad?.setInk(item?.ink || []);
    $("notebooks-version-preview").replaceChildren(...view.view.map(create), ...(view.markdown ? [window.LearnUI.md(item.body)] : []));
  }

  function renderHistory() {
    const history = (byId(draft.id)?.history || []).map(({ updated, title }) => {
      const time = Date.parse(updated);
      return { title, stamp: Number.isFinite(time) ? new Date(time).toLocaleString() : "" };
    });
    const view = page("history", { history });
    const select = $("notebooks-version-select");
    options(select, view.choices);
    select.value = view.value;
    select.disabled = view.disabled;
    $("notebooks-history-empty").hidden = view.hideEmpty;
    previewVersion();
  }

  function runLink([action, id]) {
    if (action === "open") return open(id);
    if (action === "unlink") {
      draft.links = draft.links.filter(link => link !== id);
      changed();
      renderLinks();
    }
  }

  function renderLinks() {
    const notes = list().map(({ id, title, course, sem, links }) =>
      ({ id, title, course, sem, incoming: !!draft.id && links.includes(draft.id) }));
    const view = page("links", { id: draft.id, links: draft.links, notes });
    replace($("notebooks-links"), view.outgoing, runLink);
    replace($("notebooks-backlinks"), view.incoming, runLink);
    const select = $("notebooks-link-select");
    options(select, view.choices);
    $("notebooks-link-add").disabled = select.disabled = view.disabled;
  }

  async function openSource() {
    const { source } = draft;
    try {
      if (source.type === "pdf") await window.AcademicLibrary.openSource(source.id, source.page);
      else {
        if (!window.LearnStore.getSession(source.id)) throw new Error(labels.lesson);
        if (window.PlannerNav) window.PlannerNav.open("study");
        else document.querySelector('nav [data-view="study"]')?.click();
        window.Learn.showTab("sessions");
        window.Learn.open(source.id);
      }
    } catch (error) { feedback(error.message); }
  }

  const editorState = () => page("editor", { writing: !!draft, id: draft?.id, source: draft?.source, ink: !!draft?.ink?.length });

  function renderEditor(view = editorState()) {
    for (const id of ["notebooks-empty", "notebooks-fact"]) $(id).hidden = view.hideIntro;
    $("notebooks-close").hidden = $("notebooks-editor").hidden = view.hideEditor;
    $("view-notebooks").classList.toggle(view.class, view.hideIntro);
    if (view.hideEditor) return;
    $("notebooks-title").value = draft.title;
    $("notebooks-note-term").value = draft.sem;
    courseOptions("notebooks-note-course", draft.sem);
    $("notebooks-note-course").value = draft.course;
    $("notebooks-body").value = draft.body;
    $("notebooks-delete").hidden = $("notebooks-history").hidden = view.hideSaved;
    sketchPad?.setInk(draft.ink || []);
    showSketchCount((draft.ink || []).reduce((count, stroke) => count + stroke.points.length, 0));
    $("notebooks-source").hidden = view.hideSource;
    replace($("notebooks-source"), view.source, openSource);
    renderLinks();
    renderHistory();
    preview();
  }

  function openDraft(note, unsaved = false) {
    if (dirty && !confirm(labels.discard)) return false;
    draft = { ...note, links: [...(note.links || [])] };
    dirty = unsaved;
    const view = editorState();
    $("notebooks-history").open = view.historyOpen;
    $("notebooks-sketch").open = view.sketch;
    $("notebooks-filter-term").value = draft.sem;
    courseOptions("notebooks-filter-course", draft.sem);
    $("notebooks-filter-course").value = "";
    $("notebooks-search").value = "";
    selectPane("pages");
    if (window.PlannerNav) window.PlannerNav.open("notebooks");
    else document.querySelector('nav [data-view="notebooks"]')?.click();
    renderEditor(view);
    renderList();
    feedback(dirty ? labels.dirty : "");
    $("notebooks-title").focus();
    $("notebooks-title").setSelectionRange(0, 0); // a long title shows from its start
    return true;
  }

  function open(id) {
    if (draft?.id === id) {
      selectPane("pages");
      if (window.PlannerNav) window.PlannerNav.open("notebooks");
      else document.querySelector('nav [data-view="notebooks"]')?.click();
      return true;
    }
    const note = byId(id);
    return note ? openDraft(note) : false;
  }

  function close() {
    if (dirty && !confirm(labels.discard)) return false;
    draft = null;
    dirty = false;
    renderEditor();
    renderList();
    feedback("");
    return true;
  }

  // Lists one course's pages. An unsaved draft the user keeps stays open beside them.
  function show(sem, course) {
    $("notebooks-filter-term").value = sem;
    courseOptions("notebooks-filter-course", sem);
    $("notebooks-filter-course").value = course;
    $("notebooks-search").value = "";
    selectPane("pages");
    if (!draft || !close()) renderList();
  }

  function blank(sem, course = "") {
    const options = window.BUET_CATALOG.SEMESTERS[sem]?.courses || [];
    return { title: "", body: "", sem, course: options.some(item => item.code === course) ? course : "", links: [], source: null, ink: [] };
  }

  function fromLesson(lesson) {
    const course = lesson.section?.course || lesson.folder;
    const catalog = window.BUET_CATALOG, active = catalog.active();
    const term = [active, ...catalog.SEM_ORDER].find(sem =>
      catalog.SEMESTERS[sem]?.courses.some(item => item.code === course)) || active;
    return openDraft({
      ...blank(term, course), title: lesson.title.slice(0, 120),
      source: { type: "lesson", id: lesson.id, label: lesson.title },
    }, true);
  }

  function fromPdf(item, page, note) {
    return openDraft({
      ...blank(item.term, item.course), title: ask("notebooks", { part: "pdfTitle", title: item.title, page }).slice(0, 120),
      body: note, source: { type: "pdf", id: item.id, label: item.title, page },
    }, true);
  }

  function showSketchCount(count) {
    $("notebooks-sketch-status").textContent = page("sketch", { count });
  }

  function init() {
    if (!$("view-notebooks")) return;
    sketchPad = window.StudyDraw?.createPad({ sheet: SKETCH, maxPoints: MAX_INK_POINTS, label: labels.pad });
    historyPad = window.StudyDraw?.createPad({ sheet: SKETCH, readOnly: true, label: labels.historyPad });
    const sketch = $("notebooks-sketch-pad");
    sketchPad?.mount(sketch);
    historyPad?.mount($("notebooks-version-ink"));
    sketch.addEventListener("study-draw:change", event => {
      if (!draft) return;
      draft.ink = sketchPad.getInk();
      showSketchCount(event.detail.points);
      changed();
    });
    const catalog = window.BUET_CATALOG;
    const terms = page("choices", { terms: catalog.SEM_ORDER.map(sem => ({ sem, label: catalog.SEMESTERS[sem].label })) });
    const filter = $("notebooks-filter-term");
    options(filter, terms);
    options($("notebooks-note-term"), terms);
    filter.value = catalog.active();
    function changeFilter() { courseOptions("notebooks-filter-course", filter.value); renderList(); }
    changeFilter();
    window.LearnKnowledge?.render();
    $("semester-select").addEventListener("change", () => { filter.value = catalog.active(); changeFilter(); });
    filter.addEventListener("change", changeFilter);
    $("notebooks-filter-course").addEventListener("change", renderList);
    $("notebooks-search").addEventListener("input", () => {
      renderList();
      window.LearnKnowledge?.render();
    });
    for (const button of document.querySelectorAll("[data-notes-pane]")) {
      button.addEventListener("click", () => selectPane(button.dataset.notesPane));
    }
    $("notebooks-new").addEventListener("click", () => openDraft(blank(filter.value, $("notebooks-filter-course").value)));
    $("notebooks-close").addEventListener("click", () => { if (close()) $("notebooks-new").focus(); });
    $("notebooks-title").addEventListener("input", event => { draft.title = event.target.value; changed(); });
    $("notebooks-note-term").addEventListener("change", event => {
      draft.sem = event.target.value;
      courseOptions("notebooks-note-course", draft.sem);
      draft.course = $("notebooks-note-course").value;
      changed();
    });
    $("notebooks-note-course").addEventListener("change", event => { draft.course = event.target.value; changed(); });
    let previewTimer;
    $("notebooks-body").addEventListener("input", event => {
      draft.body = event.target.value;
      changed();
      clearTimeout(previewTimer);
      previewTimer = setTimeout(preview, 120);
    });
    $("notebooks-link-add").addEventListener("click", () => {
      const target = $("notebooks-link-select").value;
      if (!target || draft.links.includes(target) || draft.links.length >= MAX_LINKS) return;
      draft.links.push(target);
      changed();
      renderLinks();
    });
    for (const button of document.querySelectorAll("[data-notebook-insert]")) {
      button.addEventListener("click", () => {
        const input = $("notebooks-body");
        const snippet = page("insert", { kind: button.dataset.notebookInsert });
        if (input.value.length + snippet.length - (input.selectionEnd - input.selectionStart) > MAX_BODY) return;
        input.setRangeText(snippet, input.selectionStart, input.selectionEnd, "end");
        input.dispatchEvent(new Event("input"));
        input.focus();
      });
    }
    document.addEventListener("planner:unsaved-work", event => { if (draft && dirty) event.detail.unsaved.push(labels.work); });
    // Before the app restarts for an update.
    document.addEventListener("planner:save-work", event => {
      if (!draft || !dirty) return;
      try {
        draft = structuredClone(save({ ...draft, title: draft.title.trim() || labels.untitled }));
        dirty = false;
      } catch { event.detail.unsaved.push(labels.work); }
    });
    $("notebooks-editor").addEventListener("submit", event => {
      event.preventDefault();
      try {
        draft = structuredClone(save(draft));
        dirty = false;
        if (filter.value !== draft.sem) {
          filter.value = draft.sem;
          courseOptions("notebooks-filter-course", draft.sem);
        }
        const courseFilter = $("notebooks-filter-course");
        if (courseFilter.value !== draft.course) courseFilter.value = "";
        renderEditor();
        renderList();
        feedback(labels.saved);
      } catch (error) { feedback(error.message); }
    });
    $("notebooks-version-select").addEventListener("change", previewVersion);
    $("notebooks-version-restore").addEventListener("click", () => {
      const selected = $("notebooks-version-select").value;
      if (!draft?.id || !selected) return;
      if (dirty && !confirm(labels.restore)) return;
      try {
        draft = structuredClone(restoreVersion(draft.id, Number(selected)));
        dirty = false;
        filter.value = draft.sem;
        courseOptions("notebooks-filter-course", draft.sem);
        $("notebooks-filter-course").value = "";
        renderEditor();
        renderList();
        feedback(labels.restored);
      } catch (error) { feedback(error.message); }
    });
    $("notebooks-delete").addEventListener("click", () => {
      if (!confirm(labels.delete)) return;
      try {
        remove(draft.id);
        draft = null;
        dirty = false;
        renderEditor();
        renderList();
        feedback(labels.deleted);
      } catch (error) { feedback(error.message); }
    });
    $("notebooks-export").addEventListener("click", () => {
      if (!draft.title.trim()) { feedback(labels.needTitle); $("notebooks-title").focus(); return; }
      const label = draft.title.trim().replace(/[\\/:*?"<>|\r\n]/g, " ").slice(0, 80).trim() || "Notes page";
      const parts = ["# " + draft.title.trim().replace(/\s+/g, " "), draft.body];
      if (draft.source) parts.push(window.PlannerView.ask("words", { key: "noteSource", label: draft.source.label, page: draft.source.type === "pdf" ? String(draft.source.page) : "" }));
      if (draft.links.length) parts.push("## Related notes\n" + draft.links.map(byId).filter(Boolean).map(note => "- " + note.title).join("\n"));
      window.LearnUI.download(label + ".md", parts.join("\n\n") + "\n");
      feedback(labels.exported);
    });
    document.addEventListener("planner:notebooks-changed", renderList);
    document.addEventListener("planner:backup-restored", () => { renderList(); renderEditor(); });
  }

  window.Notebooks = Object.freeze({
    list, save, remove, backlinks, open, show, selectPane, openLessons, fromLesson, fromPdf, restoreVersion,
    getBackup: () => structuredClone(state),
    restoreBackup(raw) {
      if (!Array.isArray(raw?.notes)) return false;
      put(notesTool("restore", { raw }));
      if (draft?.id && !dirty) draft = structuredClone(byId(draft.id) || null);
      return true;
    },
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
