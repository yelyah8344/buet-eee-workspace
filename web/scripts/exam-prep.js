/* Saved sets and self-reviewed mock exams for the bundled term-final archive. */
(function () {
  "use strict";

  const KEY = "bsd_exam_prep_v1";
  const tool = (op, input) => window.PlannerBlood.ask("archive_tool", op, input);
  const [LIMIT_SETS, LIMIT_ITEMS, LIMIT_MISTAKES, MAX_MINUTES] = tool("limits");
  const edit = (action, rows, data) => tool("practiceEdit", { action, rows, ...data });
  const $ = id => document.getElementById(id);
  const archive = window.TermFinals;
  const el = (tag, content = "", className = "") => Object.assign(document.createElement(tag), { textContent: content, className });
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

  function button(label, action) {
    const node = el("button", label, "planner-button");
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function feedback(message) { $("exam-feedback").textContent = message; }

  function setFact(id, message) { if ($(id)) $(id).textContent = message; }
  const count = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");

  function updatePicked() {
    $("exam-pick-count").textContent = String(picked.size) + (picked.size === 1 ? " question selected" : " questions selected");
    $("exam-save-set").hidden = !picked.size || (pane !== "bank" && pane !== "ct");
  }

  function mistakeButton(ref) {
    const node = button("Save to mistakes", () => {
      if (!saveMistake(ref)) {
        feedback("Could not save the question. The mistake notebook can hold up to " + LIMIT_MISTAKES + " entries.");
        return;
      }
      sync();
      feedback("Question saved to the mistake notebook.");
    });
    function sync() {
      node.disabled = !!findMistake(ref);
      node.textContent = node.disabled ? "Saved to mistakes" : "Save to mistakes";
    }
    sync();
    return node;
  }

  function bankControls(ref) {
    const key = archive.refKey(ref);
    const pick = button("Select question", () => {
      if (picked.has(key)) picked.delete(key);
      else if (picked.size < LIMIT_ITEMS) picked.set(key, ref);
      else {
        feedback("A practice set can contain up to " + LIMIT_ITEMS + " questions.");
        return;
      }
      sync();
      updatePicked();
      feedback("");
    });
    function sync() {
      const included = picked.has(key);
      pick.textContent = included ? "Deselect question" : "Select question";
      pick.setAttribute("aria-pressed", String(included));
    }
    sync();
    return [pick, mistakeButton(ref)];
  }

  let revisionPane = "sets";

  function setPane(value) {
    pane = value === "my-revision" ? revisionPane : value;
    const reviewing = ["sets", "mistakes", "revision"].includes(pane);
    if (reviewing) revisionPane = pane;
    $("exam-revision").hidden = !reviewing;
    if (pane !== "bank") $("exam-analytics").open = false;
    for (const node of document.querySelectorAll("[data-exam-panel]")) node.hidden = node.dataset.examPanel !== pane;
    for (const node of document.querySelectorAll("[data-exam-tab]")) {
      const tab = node.dataset.examTab;
      if (tab === "analytics") continue; // Native summary exposes its own expanded state.
      node.setAttribute("aria-pressed", String(tab === "my-revision" ? reviewing : tab === pane));
    }
    feedback("");
    updatePicked();
    if (pane === "bank") archive.renderList();
    if (pane === "ct") window.CtArchive?.renderList?.();
    if (pane === "sets") renderSets();
    if (pane === "mistakes") renderMistakes();
  }

  function listQuestions(node, rows, prefix) {
    node.replaceChildren(...rows.map((row, index) => archive.questionNode(row, {
      index, idPrefix: prefix, controls: [mistakeButton(row.ref)],
    })));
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
    const minutes = Math.floor(seconds / 60);
    $("exam-countdown").textContent = minutes + ":" + String(seconds % 60).padStart(2, "0");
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
      feedback("Enter a duration from 1 to " + MAX_MINUTES + " minutes.");
      return;
    }
    attempt = { title: set.name, rows, deadline, index: 0, responses: new Map() };
    renderSets();
    clock = setInterval(updateTimer, 250);
  }

  function showAttempt() {
    const target = $("exam-attempt");
    const { title, rows, index, responses } = attempt;
    target.hidden = false;
    target.replaceChildren(el("h3", title));
    if (attempt.finished) {
      target.append(el("p", (attempt.expired ? "Time is up." : "Mock finished.") + " " +
        responses.size + " of " + rows.length + " questions answered. Compare your work with the answers where available.", "cgpa-hint"));
      const questions = el("ol", "", "tf-list");
      listQuestions(questions, rows, "mock-review-");
      rows.forEach((row, i) => {
        const answer = responses.get(i);
        const detail = el("details");
        detail.append(el("summary", "Your work"), el("p", answer || "No response entered.", "exam-answer-text"));
        questions.children[i].append(detail);
      });
      target.append(button("Return to saved sets", () => { attempt = null; renderSets(); }), questions);
      return;
    }
    const timer = el("p", "", "exam-countdown");
    timer.id = "exam-countdown";
    timer.setAttribute("role", "timer");
    timer.setAttribute("aria-label", "Time remaining");
    timer.setAttribute("aria-live", "off");
    const header = el("div", "", "exam-attempt-header");
    header.append(el("p", "Question " + (index + 1) + " of " + rows.length), timer);
    const question = el("ol", "", "tf-list");
    question.append(archive.questionNode(rows[index], { index, reveal: false }));
    const label = el("label", "", "exam-work-label");
    const input = el("textarea");
    input.maxLength = 4000;
    input.rows = 5;
    input.value = responses.get(index) || "";
    input.addEventListener("input", () => {
      if (!remaining(attempt.deadline)) { finishMock(true); return; }
      if (input.value.trim()) responses.set(index, input.value);
      else responses.delete(index);
    });
    label.append(el("span", "Your work"), input);
    const actions = el("div", "", "planner-actions");
    const move = (caption, change) => button(caption, () => {
      if (!remaining(attempt.deadline)) { finishMock(true); return; }
      attempt.index += change;
      showAttempt();
    });
    const prev = move("Previous question", -1), next = move("Next question", 1);
    prev.disabled = index === 0;
    next.disabled = index === rows.length - 1;
    const navigator = el("select");
    navigator.setAttribute("aria-label", "Jump to question");
    navigator.replaceChildren(...rows.map((_, i) => new Option(String(i + 1), String(i))));
    navigator.value = String(index);
    navigator.addEventListener("change", () => {
      if (!remaining(attempt.deadline)) { finishMock(true); return; }
      attempt.index = Number(navigator.value);
      showAttempt();
    });
    actions.append(prev, navigator, next, button("Finish mock", () => finishMock(!remaining(attempt.deadline))));
    target.append(header, question, label, actions);
    updateTimer();
  }

  // Terms of the bank questions among these references (CT questions are always here).
  const semsOf = refs => refs.filter(ref => ref.source !== "ct").map(ref => ref.sem);

  function renderSets() {
    const details = $("exam-set-detail"), list = $("exam-sets-list"), run = $("exam-attempt");
    list.hidden = !!attempt;
    details.hidden = !!attempt;
    run.hidden = !attempt;
    $("exam-sets-fact").hidden = !!attempt;
    if (attempt) { showAttempt(); return; }
    setFact("exam-sets-fact", state.sets.length ? count(state.sets.length, "practice set") : "No practice sets yet");
    run.replaceChildren();
    list.replaceChildren(...state.sets.map(set => {
      const row = el("li", "", "exam-set-row");
      const open = button(set.name, () => {
        activeSet = set.id;
        renderSets();
        list.querySelector("[aria-current]")?.focus();
      });
      if (set.id === activeSet) open.setAttribute("aria-current", "true");
      row.append(open, el("span", count(set.refs.length, "question"), "cgpa-hint"));
      return row;
    }));
    if (!state.sets.length) list.append(emptyRow("Select questions in the bank to save a practice set."));
    const selected = state.sets.find(set => set.id === activeSet);
    details.replaceChildren();
    if (!selected) return;
    const header = el("div", "", "exam-attempt-header");
    const remove = button("Delete set", () => {
      if (!confirm('Delete the practice set "' + selected.name + '"?')) return;
      if (!persist({ ...state, sets: edit("drop", state.sets, { id: selected.id }) })) { feedback("Could not remove the set."); return; }
      activeSet = "";
      renderSets();
    });
    header.append(el("h3", selected.name), remove);
    const wait = el("p", "", "cgpa-hint");
    wait.setAttribute("role", "status");
    details.append(header, wait);
    if (archive.waiting(wait, semsOf(selected.refs))) return;
    wait.remove();
    const rows = selected.refs.map(archive.lookup).filter(Boolean);
    if (selected.refs.length > rows.length) {
      details.append(el("p", (selected.refs.length - rows.length) + " questions are unavailable in this edition of the bank.", "cgpa-hint"));
    }
    if (!rows.length) return;
    const form = el("form", "", "planner-actions exam-timer-form");
    const label = el("label"), minutes = el("input");
    minutes.type = "number";
    minutes.min = "1";
    minutes.max = String(MAX_MINUTES);
    minutes.step = "1";
    minutes.value = "30";
    minutes.required = true;
    label.append(el("span", "Mock duration (minutes)"), minutes);
    const start = el("button", "Start timed mock");
    start.type = "submit";
    form.append(label, start);
    form.addEventListener("submit", event => { event.preventDefault(); startMock(selected, rows, Number(minutes.value)); });
    const questions = el("ol", "", "tf-list");
    listQuestions(questions, rows, "set-review-");
    details.append(form, el("p", "Mock responses stay in this app session.", "cgpa-hint"), questions);
  }

  function emptyRow(message) {
    const row = el("li", "", "tp-empty");
    row.append(el("p", message), button("Open the question bank", () => {
      setPane("bank");
      document.querySelector('[data-exam-tab="bank"]').focus();
    }));
    return row;
  }

  function renderMistakes() {
    const list = $("exam-mistake-list");
    const filter = $("exam-mistake-filter").value;
    const revisit = state.mistakes.filter(item => !item.reviewed).length;
    setFact("exam-mistake-fact", !state.mistakes.length ? "No mistakes saved yet"
      : revisit ? count(revisit, "question") + " to revisit" : "Every mistake reviewed");
    $("exam-mistake-filter").closest("label").hidden = !state.mistakes.length;
    const entries = state.mistakes.filter(item => !filter || item.reviewed === (filter === "reviewed"));
    const wait = el("li", "", "cgpa-hint");
    const waiting = archive.waiting(wait, semsOf(entries.map(item => item.ref)));
    if (waiting === "loading") { list.replaceChildren(wait); return; }
    // The notes stay readable when the questions could not load.
    list.replaceChildren(...(waiting ? [wait] : []), ...entries.map((item, i) => {
      const li = el("li", "", "card");
      const row = archive.lookup(item.ref);
      const details = el("details");
      const suffix = item.reviewed ? " · reviewed" : "";
      details.append(el("summary", item.ref.course + " · " + (row?.question.exam || "Archived question") + suffix));
      details.addEventListener("toggle", () => {
        if (!details.open || details.children.length > 1) return;
        if (row) {
          const question = el("ol", "", "tf-list");
          question.append(archive.questionNode(row, { index: i, idPrefix: "mistake-answer-" }));
          details.append(question);
        } else details.append(el("p", archive.missing(semsOf([item.ref])).length ? "This question has not loaded. Your note is below."
          : "This question is unavailable in this edition of the bank."));
        const label = el("label", "", "exam-work-label"), note = el("textarea");
        note.rows = 3;
        note.maxLength = 2000;
        note.value = item.note;
        label.append(el("span", "What to review"), note);
        const actions = el("div", "", "planner-actions");
        const update = change => {
          if (!saveMistake(item.ref, { note: note.value, ...change })) { feedback("Could not save the mistake entry."); return false; }
          feedback("Mistake notebook updated.");
          return true;
        };
        const toggle = button(item.reviewed ? "Mark to revisit" : "Mark reviewed", () => {
          const reviewed = !findMistake(item.ref).reviewed;
          if (!update({ reviewed })) return;
          if (filter) renderMistakes();
          else {
            const left = state.mistakes.filter(entry => !entry.reviewed).length;
            setFact("exam-mistake-fact", left ? count(left, "question") + " to revisit" : "Every mistake reviewed");
            toggle.textContent = reviewed ? "Mark to revisit" : "Mark reviewed";
            details.firstChild.textContent = item.ref.course + " · " + (row?.question.exam || "Archived question") + (reviewed ? " · reviewed" : "");
          }
        });
        actions.append(button("Save review note", () => update({})), toggle, button("Remove mistake", () => {
          if (!confirm("Remove this question and note from the mistake notebook?")) return;
          if (!persist({ ...state, mistakes: edit("forget", state.mistakes, { ref: item.ref }) })) {
            feedback("Could not remove the mistake entry."); return;
          }
          renderMistakes();
        }));
        details.append(label, actions);
      });
      li.append(details);
      return li;
    }));
    if (!state.mistakes.length) list.append(emptyRow("Press Save to mistakes on any question and it waits here with your note."));
    else if (!entries.length) list.append(el("li", "No mistakes in this view.", "cgpa-hint"));
  }

  function init() {
    if (!$("exam-tabs")) return;
    initialized = true;
    for (const node of document.querySelectorAll("[data-exam-tab]")) node.addEventListener("click", () => {
      $("view-practice").classList.add("is-turned"); // lets the panels animate, but not on page entry
      const tab = node.dataset.examTab;
      if (tab === "analytics") {
        if (pane !== "bank") setPane("bank");
        return; // Let the summary toggle the details.
      }
      if (tab === "bank") $("exam-analytics").open = false;
      setPane(tab);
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
      if (state.sets.length >= LIMIT_SETS) { feedback("Remove a saved set before creating another."); return; }
      const saved = saveSet(title.value, [...picked.values()]);
      if (!saved) { feedback("Could not save the set. Check its name and selected questions."); return; }
      picked.clear();
      title.value = "";
      activeSet = saved.id;
      updatePicked();
      setPane("sets");
      feedback("Practice set saved.");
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
