/* Saved sets and self-reviewed mock exams for the bundled term-final archive. */
(function () {
  "use strict";

  const KEY = "bsd_exam_prep_v1";
  const tool = (op, input) => window.PlannerBlood.ask("archive_tool", op, input);
  const [LIMIT_SETS, LIMIT_ITEMS] = tool("limits");
  const edit = (action, rows, data) => tool("practiceEdit", { action, rows, ...data });
  const $ = id => document.getElementById(id);
  const archive = window.TermFinals;
  const picked = new Map();
  let initialized = false, pane = "bank", activeSet = "", attempt = null, clock = null;

  // Checks are in Blood (blood/archive.blood).
  const normalize = raw => window.PlannerBlood.ask("archive_tool", "practice", { raw });
  const cleanRefs = refs => window.PlannerBlood.ask("archive_tool", "links", { refs });

  let state;
  try { state = normalize(JSON.parse(BSDStore.getItem(KEY))); }
  catch { state = normalize(); }

  function persist(next) {
    if (!next.sets || !next.mistakes) return false;
    try {
      BSDStore.setItem(KEY, JSON.stringify(next));
      state = next;
      return true;
    } catch { return false; }
  }

  function saveSet(name, refs) {
    const available = cleanRefs(refs).filter(ref => archive.lookup(ref));
    const sets = edit("set", state.sets, { id: crypto.randomUUID(), name, refs: available });
    return sets && persist({ ...state, sets }) ? sets[0] : null;
  }

  const findMistake = ref => state.mistakes.find(item => archive.refKey(item.ref) === archive.refKey(ref));

  function saveMistake(ref, change = {}) {
    const mistakes = edit("mistake", state.mistakes, { ref, change, available: !!archive.lookup(ref) });
    return !!mistakes && persist({ ...state, mistakes });
  }

  const { ask, draw, create, fill } = window.PlannerView;
  const page = (part, data) => ask("examPrep", { part, ...data });
  const words = (key, data) => page("message", { key, ...data });
  const feedback = key => { $("exam-feedback").textContent = words(key); };
  const durations = new Map(), notes = new Map();
  let revisionPane = "sets";

  function updatePicked(state = page("tabs", { tab: pane, count: picked.size })) {
    $("exam-pick-count").textContent = state.picked;
    $("exam-save-set").hidden = state.hideSave;
  }

  function controls(ref) {
    return page("controls", { picked: picked.has(archive.refKey(ref)), saved: !!findMistake(ref) });
  }

  function mistakeButton(ref) {
    const node = create(controls(ref)[1]);
    node.addEventListener("click", () => {
      if (!saveMistake(ref)) return feedback("mistakeFull");
      fill(node, controls(ref)[1]);
      feedback("saved");
    });
    return node;
  }

  function bankControls(ref) {
    const key = archive.refKey(ref);
    const pick = create(controls(ref)[0]);
    pick.addEventListener("click", () => {
      if (picked.has(key)) picked.delete(key);
      else if (picked.size < LIMIT_ITEMS) picked.set(key, ref);
      else return feedback("limit");
      fill(pick, controls(ref)[0]);
      updatePicked();
      feedback("");
    });
    return [pick, mistakeButton(ref)];
  }

  function setPane(tab, clicked = false) {
    const panels = [...document.querySelectorAll("[data-exam-panel]")];
    const tabs = [...document.querySelectorAll("[data-exam-tab]")];
    const next = page("tabs", { tab, clicked, current: pane, revision: revisionPane, count: picked.size,
      panels: panels.map(n => n.dataset.examPanel), tabs: tabs.map(n => n.dataset.examTab) });
    if (next.turned) $("view-practice").classList.add(next.turned);
    if (next.skip) return;
    pane = next.pane;
    revisionPane = next.revision;
    $("exam-revision").hidden = next.hideRevision;
    if (next.collapse) $("exam-analytics").open = false;
    panels.forEach((node, i) => { node.hidden = next.panels[i]; });
    tabs.forEach((node, i) => {
      if (next.tabs[i] !== null) node.setAttribute("aria-pressed", next.tabs[i]);
    });
    feedback("");
    updatePicked(next);
    if (pane === "bank") archive.renderList();
    if (pane === "ct") window.CtArchive?.renderList?.();
    if (pane === "sets") renderSets();
    if (pane === "mistakes") renderMistakes();
  }

  function openBank() {
    setPane("bank");
    document.querySelector('[data-exam-tab="bank"]').focus();
  }

  function listQuestions(node, rows, prefix, details) {
    node.replaceChildren(...rows.map((row, index) => {
      const question = archive.questionNode(row, { index, idPrefix: prefix, controls: [mistakeButton(row.ref)] });
      if (details) question.append(create(details[index]));
      return question;
    }));
  }

  const remaining = (deadline, now = Date.now()) => tool("remaining", { deadline, now });

  function stopClock() {
    if (clock !== null) clearInterval(clock);
    clock = null;
  }

  function updateTimer() {
    if (!attempt || attempt.finished) return;
    const seconds = remaining(attempt.deadline);
    if (!seconds) { finishMock(true); return; }
    $("exam-countdown").textContent = words("clock", { seconds });
  }

  function finishMock(expired) {
    if (!attempt || attempt.finished) return;
    attempt.finished = true;
    attempt.expired = expired;
    stopClock();
    if (pane === "sets") renderSets();
  }

  function startMock(set, rows, minutes) {
    const deadline = tool("deadline", { minutes, now: Date.now(), available: !!rows.length });
    if (deadline === null) {
      feedback("duration");
      return;
    }
    attempt = { title: set.name, rows, deadline, index: 0, responses: new Map() };
    renderSets();
    clock = setInterval(updateTimer, 250);
  }

  function showAttempt() {
    const target = $("exam-attempt");
    const { rows, index, responses, title, finished, expired } = attempt;
    const mock = page("mock", { title, index, count: rows.length, finished, expired,
      answered: responses.size, answers: Object.fromEntries(responses) });
    target.replaceChildren();
    draw(target, mock.view, ([action, to], event) => {
      if (action === "return") { attempt = null; renderSets(); return; }
      const expired = !remaining(attempt.deadline);
      if (expired || action === "finish") { finishMock(expired); return; }
      if (action === "answer") {
        const value = event.target.value;
        if (value.trim()) responses.set(index, value);
        else responses.delete(index);
        return;
      }
      attempt.index = Number(action === "jump" ? event.target.value : to);
      showAttempt();
    });
    const questions = target.querySelector("ol");
    if (mock.review) listQuestions(questions, rows, "mock-review-", mock.details);
    else {
      questions.append(archive.questionNode(rows[index], { index, reveal: false }));
      updateTimer();
    }
  }

  const semsOf = refs => refs.filter(ref => ref.source !== "ct").map(ref => ref.sem);

  function renderSets() {
    const details = $("exam-set-detail"), list = $("exam-sets-list"), run = $("exam-attempt");
    const data = { running: !!attempt, active: activeSet, minutes: durations.get(activeSet),
      sets: state.sets.map(({ id, name, refs }) => ({ id, name, count: refs.length })) };
    const view = page("sets", data);
    list.hidden = details.hidden = $("exam-sets-fact").hidden = view.hideSets;
    run.hidden = view.hideAttempt;
    if (attempt) return showAttempt();
    $("exam-sets-fact").textContent = view.fact;
    run.replaceChildren();
    draw(list, view.list, ([action, id]) => {
      if (action === "bank") return openBank();
      activeSet = id;
      renderSets();
      list.querySelector("[aria-current]")?.focus();
    });
    const selected = state.sets[view.selected];
    function remove() {
      if (!confirm(words("delete", { name: selected.name }))) return;
      if (!persist({ ...state, sets: edit("drop", state.sets, { id: selected.id }) })) return feedback("deleteFailed");
      durations.delete(selected.id);
      activeSet = "";
      renderSets();
    }
    details.replaceChildren();
    draw(details, view.detail, remove);
    if (!selected || archive.waiting(details.querySelector('[role="status"]'), semsOf(selected.refs))) return;
    const rows = selected.refs.map(archive.lookup).filter(Boolean);
    const loaded = page("sets", { ...data, loaded: true, available: rows.length });
    // The archive owns the loading message and retry button.
    details.lastChild.remove();
    draw(details, loaded.detail, remove);
    if (!loaded.questions) return;
    const form = details.querySelector("form"), minutes = form.querySelector("input");
    minutes.addEventListener("input", () => durations.set(selected.id, minutes.value));
    form.addEventListener("submit", event => { event.preventDefault(); startMock(selected, rows, Number(minutes.value)); });
    listQuestions(details.querySelector("ol"), rows, "set-review-");
  }

  function renderMistakes() {
    const list = $("exam-mistake-list"), filter = $("exam-mistake-filter");
    const describe = item => {
      const row = archive.lookup(item.ref);
      return { course: item.ref.course, reviewed: item.reviewed, exam: row?.question.exam,
        available: !!row, missing: !row && !!archive.missing(semsOf([item.ref])).length };
    };
    const overview = () => page("mistakes", { filter: filter.value, items: state.mistakes.map(describe) });
    const view = overview();
    $("exam-mistake-fact").textContent = view.fact;
    filter.closest("label").hidden = view.hideFilter;
    const entries = view.indices.map(i => state.mistakes[i]);
    const wait = create(view.wait);
    const waiting = archive.waiting(wait, semsOf(entries.map(item => item.ref)));
    const pending = page("waiting", { state: waiting });
    if (pending.only) { list.replaceChildren(wait); return; }
    list.replaceChildren();
    draw(list, view.list, openBank);
    entries.forEach((item, i) => {
      const details = list.children[i].firstElementChild;
      const key = archive.refKey(item.ref);
      const editor = () => {
        const current = findMistake(item.ref) || item;
        return page("note", { item: describe(current), note: notes.get(key) ?? current.note });
      };
      details.addEventListener("toggle", () => {
        if (!details.open || details.children.length > 1) return;
        const row = archive.lookup(item.ref);
        draw(details, editor().view, ([action], event) => {
          if (action === "forget") {
            if (!confirm(words("forget"))) return;
            if (!persist({ ...state, mistakes: edit("forget", state.mistakes, { ref: item.ref }) })) return feedback("forgetFailed");
            notes.delete(key);
            renderMistakes();
            return;
          }
          const change = { note: note.value };
          if (action === "toggle") change.reviewed = !findMistake(item.ref).reviewed;
          if (!saveMistake(item.ref, change)) return feedback("noteFailed");
          notes.delete(key);
          feedback("updated");
          if (action !== "toggle") return;
          if (view.refresh) return renderMistakes();
          $("exam-mistake-fact").textContent = overview().fact;
          const next = editor();
          event.target.textContent = next.toggle;
          details.firstChild.textContent = next.summary;
        });
        if (row) details.querySelector("ol").append(archive.questionNode(row, { index: i, idPrefix: "mistake-answer-" }));
        const note = details.querySelector("textarea");
        note.addEventListener("input", () => notes.set(key, note.value));
      });
    });
    if (pending.prepend) list.prepend(wait);
  }

  function init() {
    if (!$("exam-tabs")) return;
    initialized = true;
    for (const node of document.querySelectorAll("[data-exam-tab]")) node.addEventListener("click", () => {
      setPane(node.dataset.examTab, true);
    });
    $("exam-mistake-filter").addEventListener("change", renderMistakes);
    $("exam-clear-picked").addEventListener("click", () => {
      picked.clear();
      updatePicked();
      archive.renderList();
      window.CtArchive?.renderList?.();
    });
    $("exam-save-set").addEventListener("submit", event => {
      event.preventDefault();
      const title = $("exam-set-name");
      if (state.sets.length >= LIMIT_SETS) { feedback("setsFull"); return; }
      const saved = saveSet(title.value, [...picked.values()]);
      if (!saved) { feedback("setFailed"); return; }
      picked.clear();
      title.value = "";
      activeSet = saved.id;
      updatePicked();
      setPane("sets");
      feedback("setSaved");
    });
    updatePicked();
    document.addEventListener("planner:backup-restored", () => setPane(pane));
    document.addEventListener("planner:term-finals", event => {
      if (attempt) return;
      const has = refs => semsOf(refs).includes(event.detail);
      if (pane === "sets" && has(state.sets.find(set => set.id === activeSet)?.refs || [])) renderSets();
      if (pane === "mistakes" && has(state.mistakes.map(item => item.ref))) renderMistakes();
    });
    // Opening the page again retries a failed load.
    document.addEventListener("planner:view", event => {
      if (event.detail !== "practice" || attempt) return;
      const refs = pane === "sets" ? state.sets.find(set => set.id === activeSet)?.refs
        : pane === "mistakes" ? state.mistakes.map(item => item.ref) : null;
      if (refs && archive.missing(semsOf(refs)).length) setPane(pane);
    });
  }

  window.ExamPrep = Object.freeze({
    bankControls, saveSet, saveMistake, remaining,
    getBackup: () => structuredClone(state),
    restoreBackup(raw) {
      if (!raw || !Array.isArray(raw.sets) || !Array.isArray(raw.mistakes)) return false;
      if (!persist(normalize(raw))) return false;
      if (initialized) { picked.clear(); updatePicked(); }
      return true;
    },
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
