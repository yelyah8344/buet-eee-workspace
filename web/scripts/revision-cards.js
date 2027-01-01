/* Course flashcard decks, SM-2 daily review, topic mastery, and printable formula sheet. */
(function () {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });

  const KEY = "bsd_revision_cards_v1";
  const MAX_NEW_LIMIT = 200;


  const DEFAULT_SEMS = ["L1T1", "L1T2", "L2T1", "L2T2", "L3T1", "L3T2", "L4T1", "L4T2"];
  const MATH_DELIMITERS = [
    { left: "\\[", right: "\\]", display: true },
    { left: "\\(", right: "\\)", display: false },
    { left: "$$", right: "$$", display: true },
    { left: "$", right: "$", display: false },
  ];

  const $ = id => document.getElementById(id);
  const val = id => {
    const value = $(id)?.value;
    return typeof value === "string" ? value : "";
  };
  const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const nowIso = (ms = Date.now()) => new Date(ms).toISOString();

  let idSequence = 0;
  function makeId(prefix) {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    idSequence += 1;
    return prefix + "-" + Date.now().toString(36) + "-" + idSequence.toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  // Checks, imports, spacing and progress are in Blood (blood/flashcards.blood).
  const cardsTool = (op, input) => window.PlannerBlood.ask("cards_tool", op, input);
  const { ask, draw, replace } = window.PlannerView;
  const page = (part, data) => ask("revisionCards", { part, ...data });
  const msg = (key, data) => page("message", { key, ...data });
  const noop = () => {};
  const normalize = raw => cardsTool("clean", { raw });
  const places = () => state.cards.map(card => card.deckId);
  const pick = (list, found) => found.map(i => structuredClone(list[i]));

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

  const findDeck = id => state.decks.find(deck => deck.id === id);
  const findCard = id => state.cards.find(card => card.id === id);

  function editDeck(action, id, raw) {
    const changed = cardsTool("edit", {
      kind: "deck", action, id, raw, stamp: nowIso(), existing: findDeck(id),
      sem: window.BUET_CATALOG?.active?.(), decks: state.decks.map(d => d.id),
      places: action === "remove" ? places() : undefined,
    });
    const decks = state.decks.slice();
    if (action === "add") decks.unshift(changed);
    else if (action === "remove") decks.splice(decks.indexOf(findDeck(id)), 1);
    else decks[decks.indexOf(findDeck(id))] = changed;
    persist({ decks, cards: action === "remove" ? changed.keep.map(i => state.cards[i]) : state.cards });
    return action === "remove" || structuredClone(changed);
  }
  const createDeck = raw => editDeck("add", makeId("deck"), raw);
  const updateDeck = (id, raw) => editDeck("update", id, raw);
  const deleteDeck = id => editDeck("remove", id);

  function listDecks(filter = {}) {
    if (!isRecord(filter)) throw new Error(say("filterObject"));
    return pick(state.decks, cardsTool("decks", { decks: state.decks, filter }))
      .sort((a, b) => b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name));
  }

  function editCard(action, id, raw) {
    const stamp = nowIso();
    const existing = findCard(id);
    const changed = cardsTool("edit", {
      kind: "card", action, id, raw, stamp, existing,
      decks: action === "add" ? state.decks.map(d => d.id) : undefined,
      places: action === "add" ? places() : undefined,
    });
    const cards = state.cards.slice();
    if (action === "add") cards.push(changed);
    else if (action === "remove") cards.splice(cards.indexOf(existing), 1);
    else cards[cards.indexOf(existing)] = changed;
    const deckId = existing?.deckId || changed.deckId;
    const decks = state.decks.map(d => d.id === deckId ? { ...d, updated: stamp } : d);
    persist({ decks, cards });
    return action === "remove" || structuredClone(changed);
  }
  const addCard = raw => editCard("add", makeId("card"), raw);
  const updateCard = (id, raw) => editCard("update", id, raw);
  const deleteCard = id => editCard("remove", id);

  function listCards(deckId = "", filter = {}) {
    if (deckId && !findDeck(deckId)) throw new Error(say("deckMissing"));
    const list = deckId ? state.cards.filter(card => card.deckId === deckId) : state.cards;
    return pick(list, cardsTool("cards", { cards: list, filter }));
  }

  const parseBulkLines = text => cardsTool("typed", { text });

  function bulkImport(deckId, rawText, options = {}) {
    if (!findDeck(deckId)) throw new Error(say("deckMissing"));
    if (!isRecord(options)) throw new Error(say("importObject"));
    const stamp = nowIso();
    const { cards, skipped } = cardsTool("import", {
      deckId, text: rawText, options, places: places(),
      fronts: state.cards.filter(card => card.deckId === deckId).map(card => card.front),
    });
    const addedCards = cards.map(card => ({ id: makeId("card"), ...card, created: stamp, updated: stamp }));

    if (addedCards.length) {
      const nextDecks = state.decks.map(item => (item.id === deckId ? { ...item, updated: stamp } : item));
      persist({ decks: nextDecks, cards: [...state.cards, ...addedCards] });
    }
    return {
      added: addedCards.length,
      skipped,
      cards: structuredClone(addedCards),
    };
  }

  const sm2Next = (sm2, rating, now = Date.now()) => cardsTool("next", { sm2, rating, now });

  function reviewCard(cardId, rating, now = Date.now()) {
    const existing = findCard(cardId);
    if (!existing) throw new Error(say("cardMissing"));
    const next = sm2Next(existing.sm2, rating, now);
    const updated = { ...existing, sm2: next, updated: nowIso(now) };
    persist({
      ...state,
      cards: state.cards.map(card => (card.id === cardId ? updated : card)),
    });
    return { card: structuredClone(updated), next: structuredClone(next) };
  }

  function dailyQueue(deckId = "", now = Date.now(), newLimit = 20) {
    if (deckId && !findDeck(deckId)) throw new Error(say("deckMissing"));
    const pool = deckId ? state.cards.filter(card => card.deckId === deckId) : state.cards;
    return pick(pool, cardsTool("queue", { reviews: pool.map(card => card.sm2), now, newLimit }));
  }

  function deckMastery(deckId, now = Date.now()) {
    if (!findDeck(deckId)) throw new Error(say("deckMissing"));
    const cards = state.cards.filter(card => card.deckId === deckId).map(({ topic, sm2 }) => ({ topic, sm2 }));
    const result = cardsTool("progress", { cards, now });
    result.topics.sort((a, b) => a.topic.localeCompare(b.topic));
    return { deckId, ...result };
  }

  function formulaSheet(filter = {}) {
    if (!isRecord(filter)) throw new Error(say("sheetObject"));
    const decks = listDecks({ sem: filter.sem, course: filter.course });
    if (filter.deckId && !findDeck(filter.deckId)) throw new Error(say("deckMissing"));
    const formulas = listCards("", { tag: "formula" });
    const { total, groups } = cardsTool("formula", { decks, cards: formulas, deckId: filter.deckId });
    groups.sort((a, b) =>
      a.sem.localeCompare(b.sem) || a.course.localeCompare(b.course) || a.deckName.localeCompare(b.deckName));
    for (const group of groups) {
      group.cards.sort((a, b) => a.topic.localeCompare(b.topic) || a.front.localeCompare(b.front));
    }
    return { total, groups };
  }

  function restoreBackup(raw) {
    if (!isRecord(raw) || !Array.isArray(raw.decks) || !Array.isArray(raw.cards)) return false;
    persist(normalize(raw));
    return true;
  }

  // ── UI ──
  let mode = "workspace";
  let selectedDeckId = "";
  let editingDeckId = "";
  let editingCardId = "";
  let reviewSession = null;
  let flipTimer = null;

  function typeset(node) {
    if (typeof window.renderMathInElement !== "function" || !node || node.dataset.typeset) return;
    node.dataset.typeset = "1";
    try {
      window.renderMathInElement(node, { delimiters: MATH_DELIMITERS, throwOnError: false });
    } catch {
      // Keep raw text when math delimiters are malformed.
    }
  }

  function typesetAll(root) {
    if (!root?.querySelectorAll) return;
    for (const node of root.querySelectorAll(".tf-q")) typeset(node);
    for (const node of root.querySelectorAll(".tf-a")) typeset(node);
  }

  function feedback(message) {
    const node = $("rev-feedback");
    if (node) node.textContent = message;
  }

  function semList() {
    const order = window.BUET_CATALOG?.SEM_ORDER;
    return Array.isArray(order) && order.length ? order : DEFAULT_SEMS;
  }

  function semLabel(sem) {
    return window.BUET_CATALOG?.SEMESTERS?.[sem]?.label || sem.replace(/^L(\d)T(\d)$/, "L-$1 T-$2");
  }

  function coursesForSem(sem) {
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
    const previous = select.value;
    const view = page("options", { blank: blankLabel, entries: entries.map(([value, label]) => ({ value, label })) });
    draw(select, view.options, noop);
    if (entries.some(([value]) => value === previous)) select.value = previous;
    else if (blankLabel !== null) select.value = "";
    else if (entries.length) select.value = entries[0][0];
  }

  function syncCourseSelect(semId, courseId, blankLabel) {
    const sem = val(semId);
    const courses = coursesForSem(sem).map(c => [c.code, c.code + " - " + c.name]);
    fillSelect($(courseId), courses, blankLabel);
  }

  function setMode(nextMode) {
    mode = nextMode;
    const tabs = [...document.querySelectorAll("[data-rev-tab]")];
    const view = page("mode", { mode, tabs: tabs.map(n => n.dataset.revTab) });
    if ($("rev-workspace")) $("rev-workspace").hidden = view.hideWorkspace;
    if ($("rev-formula-view")) $("rev-formula-view").hidden = view.hideFormulas;
    tabs.forEach((node, i) => node.setAttribute("aria-pressed", view.tabs[i]));
    feedback("");
    if (mode === "formulas") renderFormulaSheet();
    else renderWorkspace();
  }

  function renderDeckList() {
    const list = $("rev-deck-list");
    if (!list) return;
    const decks = listDecks({ sem: val("rev-filter-sem"), course: val("rev-filter-course") });
    if (selectedDeckId && !findDeck(selectedDeckId)) selectedDeckId = "";
    const view = page("decks", {
      hasAny: state.decks.length > 0,
      selectedDeckId,
      decks: decks.map(deck => {
        const stats = deckMastery(deck.id);
        return { id: deck.id, name: deck.name, semLabel: semLabel(deck.sem), course: deck.course,
          total: stats.total, due: stats.due, masteryPct: stats.masteryPct };
      }),
    });
    if (view.openAdd && $("rev-deck-add")) $("rev-deck-add").open = true;
    draw(list, view.list, ([action, id]) => {
      const deck = findDeck(id);
      if (!deck) return;
      if (action === "open") {
        selectedDeckId = deck.id;
        editingCardId = "";
        resetCardForm();
        renderWorkspace();
      } else if (action === "edit") {
        startDeckEdit(deck);
      } else if (action === "delete") {
        const count = state.cards.filter(card => card.deckId === deck.id).length;
        if (!confirm(msg("deleteDeckConfirm", { name: deck.name, count }))) return;
        try {
          deleteDeck(deck.id);
          if (selectedDeckId === deck.id) selectedDeckId = "";
          if (editingDeckId === deck.id) resetDeckForm();
          if (reviewSession?.deckId === deck.id) reviewSession = null;
          renderWorkspace();
          feedback(msg("deckDeleted"));
        } catch (error) {
          feedback(error.message);
        }
      }
    });
  }

  function startDeckEdit(deck) {
    editingDeckId = deck.id;
    const semSel = $("rev-deck-sem");
    const courseSel = $("rev-deck-course");
    if (semSel) semSel.value = deck.sem;
    syncCourseSelect("rev-deck-sem", "rev-deck-course", null);
    if (courseSel) {
      if (![...courseSel.options].some(opt => opt.value === deck.course)) {
        courseSel.add(new Option(deck.course, deck.course));
      }
      courseSel.value = deck.course;
    }
    if ($("rev-deck-name")) $("rev-deck-name").value = deck.name;
    if ($("rev-deck-submit")) $("rev-deck-submit").textContent = msg("deckSubmit", { editing: true });
    if ($("rev-deck-cancel")) $("rev-deck-cancel").hidden = false;
    if ($("rev-deck-add")) $("rev-deck-add").open = true;
    $("rev-deck-name")?.focus();
  }

  function resetDeckForm() {
    editingDeckId = "";
    if ($("rev-deck-name")) $("rev-deck-name").value = "";
    if ($("rev-deck-submit")) $("rev-deck-submit").textContent = msg("deckSubmit", { editing: false });
    if ($("rev-deck-cancel")) $("rev-deck-cancel").hidden = true;
  }

  function startCardEdit(card) {
    editingCardId = card.id;
    if ($("rev-card-topic")) $("rev-card-topic").value = card.topic || "General";
    if ($("rev-card-tags")) $("rev-card-tags").value = card.tags.filter(t => t !== "formula").join(", ");
    if ($("rev-card-formula")) $("rev-card-formula").checked = card.tags.includes("formula");
    if ($("rev-card-front")) $("rev-card-front").value = card.front;
    if ($("rev-card-back")) $("rev-card-back").value = card.back;
    if ($("rev-card-submit")) $("rev-card-submit").textContent = msg("cardSubmit", { editing: true });
    if ($("rev-card-cancel")) $("rev-card-cancel").hidden = false;
    if ($("rev-card-add")) $("rev-card-add").open = true;
    $("rev-card-front")?.focus();
  }

  function resetCardForm() {
    editingCardId = "";
    if ($("rev-card-topic")) $("rev-card-topic").value = "General";
    if ($("rev-card-tags")) $("rev-card-tags").value = "";
    if ($("rev-card-formula")) $("rev-card-formula").checked = false;
    if ($("rev-card-front")) $("rev-card-front").value = "";
    if ($("rev-card-back")) $("rev-card-back").value = "";
    if ($("rev-card-submit")) $("rev-card-submit").textContent = msg("cardSubmit", { editing: false });
    if ($("rev-card-cancel")) $("rev-card-cancel").hidden = true;
  }

  const TURN_MS = 460;
  const calm = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  function reviewFactInput() {
    if (reviewSession) return { active: true, left: reviewSession.queue.length - reviewSession.index };
    const limit = Number(val("rev-new-limit"));
    const ready = dailyQueue("", Date.now(), Number.isInteger(limit) && limit >= 0 && limit <= MAX_NEW_LIMIT ? limit : 20).length;
    return { active: false, ready, hasCards: state.cards.length > 0 };
  }

  function renderReviewFact() {
    const fact = $("rev-fact");
    if (fact) fact.textContent = page("reviewFact", reviewFactInput());
  }

  function flipCard(stage) {
    const node = stage.querySelector(".rev-card");
    const revealBtn = stage.querySelector(".tf-reveal");
    const ratings = stage.querySelector(".rev-ratings");
    if (!node || !reviewSession) return;
    const back = !reviewSession.revealed;
    reviewSession.revealed = back;
    clearTimeout(flipTimer);
    if (!calm()) {
      if (node.classList.contains("is-flat")) {
        node.style.transition = "none";
        node.classList.remove("is-flat");
        void node.offsetWidth;
        node.style.transition = "";
      }
      flipTimer = setTimeout(() => node.classList.add("is-flat"), TURN_MS + 40);
    }
    node.classList.toggle("is-back", back);
    const faces = [...node.children];
    if (faces[0]) { faces[0].inert = back; faces[0].setAttribute("aria-hidden", String(back)); }
    if (faces[1]) { faces[1].inert = !back; faces[1].setAttribute("aria-hidden", String(!back)); }
    if (revealBtn) revealBtn.textContent = msg("revealLabel", { revealed: back });
    if (ratings) {
      ratings.classList.toggle("is-on", back);
      ratings.inert = !back;
    }
  }

  function renderReviewStage(leaving = null) {
    const stage = $("rev-review-stage");
    const setup = $("rev-review-setup");
    const fact = $("rev-fact");
    const factData = reviewFactInput();
    if (!stage || !setup) {
      if (fact) fact.textContent = page("reviewFact", factData);
      return;
    }
    clearTimeout(flipTimer);
    if (!reviewSession) {
      const view = page("review", factData);
      if (fact) fact.textContent = view.fact;
      if ($("rev-how")) $("rev-how").hidden = view.hideHow;
      stage.hidden = view.hideStage;
      stage.replaceChildren();
      setup.hidden = view.hideSetup;
      return;
    }
    if (!Array.isArray(reviewSession.queue) || reviewSession.index < 0 || reviewSession.index >= reviewSession.queue.length) {
      const view = page("review", { ...factData, complete: true, reviewed: reviewSession.reviewed });
      if (fact) fact.textContent = view.fact;
      if ($("rev-how")) $("rev-how").hidden = view.hideHow;
      setup.hidden = view.hideSetup;
      stage.hidden = view.hideStage;
      stage.replaceChildren();
      draw(stage, view.stage, () => { reviewSession = null; renderWorkspace(); });
      return;
    }
    const item = reviewSession.queue[reviewSession.index];
    const card = findCard(item.id);
    if (!card) {
      reviewSession.index += 1;
      renderReviewStage();
      return;
    }
    const deck = findDeck(card.deckId);
    const now = Date.now();
    const view = page("review", {
      ...factData,
      complete: false,
      index: reviewSession.index,
      total: reviewSession.queue.length,
      deckCourse: deck?.course || "",
      deckName: deck?.name || "",
      revealed: reviewSession.revealed,
      card: { topic: card.topic, front: card.front, back: card.back, tags: card.tags },
      ratings: [1, 2, 3, 4].map(rating => ({ rating, interval: sm2Next(card.sm2, rating, now).interval })),
    });
    if (fact) fact.textContent = view.fact;
    if ($("rev-how")) $("rev-how").hidden = view.hideHow;
    setup.hidden = view.hideSetup;
    stage.hidden = view.hideStage;
    stage.replaceChildren();
    draw(stage, view.stage, ([action, arg], event) => {
      if (action === "end") {
        reviewSession = null;
        renderWorkspace();
        return;
      }
      if (action === "flip") {
        // A press anywhere on the card turns it, unless the reader is selecting text.
        if (event.target?.closest?.(".rev-card") && String(window.getSelection?.() || "")) return;
        flipCard(stage);
        return;
      }
      if (action === "rate") {
        const rating = Number(arg);
        const oldNode = stage.querySelector(".rev-card");
        try {
          reviewCard(card.id, rating, now);
          reviewSession.reviewed += 1;
          if (rating === 1) reviewSession.queue.push(structuredClone(findCard(card.id)));
          reviewSession.index += 1;
          reviewSession.revealed = false;
          renderReviewStage(oldNode ? { node: oldNode, back: true, again: rating === 1 } : null);
          stage.querySelector("button.tf-reveal, .tf-item button")?.focus({ preventScroll: true });
          renderDeckList();
          renderDeckDetail();
        } catch (error) {
          feedback(error.message);
        }
      }
    });
    const node = stage.querySelector(".rev-card");
    const stack = stage.querySelector(".rev-stack");
    typesetAll(node);
    if (leaving && stack && node && !calm()) {
      node.classList.add("is-arriving");
      leaving.node.className = "rev-card is-flat is-leaving" + (leaving.back ? " is-back" : "") + (leaving.again ? " is-again" : "");
      leaving.node.inert = true;
      leaving.node.setAttribute("aria-hidden", "true");
      stack.append(leaving.node);
      setTimeout(() => leaving.node.remove(), 340);
    }
  }

  function renderDeckDetail() {
    const empty = $("rev-deck-empty");
    const detail = $("rev-deck-detail");
    if (!empty || !detail) return;
    const deck = selectedDeckId ? findDeck(selectedDeckId) : null;
    const mastery = deck ? deckMastery(deck.id) : null;
    const query = val("rev-card-search");
    const cards = deck ? listCards(deck.id, { query }) : [];
    const view = page("detail", {
      deck: deck ? {
        name: deck.name, semLabel: semLabel(deck.sem), course: deck.course,
        total: mastery.total, due: mastery.due, mastered: mastery.mastered,
        masteryPct: mastery.masteryPct, avgEase: mastery.avgEase,
      } : null,
      topics: mastery ? mastery.topics : [],
      query,
      cards: cards.map(({ id, topic, tags, front, back, sm2 }) => ({ id, topic, tags, front, back, sm2 })),
    });
    empty.hidden = view.hideEmpty;
    detail.hidden = view.hideDetail;
    if (!deck) return;
    if ($("rev-detail-title")) $("rev-detail-title").textContent = view.title;
    if ($("rev-detail-meta")) $("rev-detail-meta").textContent = view.meta;
    if ($("rev-mastery-list")) draw($("rev-mastery-list"), view.mastery, noop);
    const cardsList = $("rev-cards-list");
    if (cardsList) {
      replace(cardsList, view.cards, ([action, id]) => {
        const card = findCard(id);
        if (!card) return;
        if (action === "editCard") startCardEdit(card);
        else if (action === "deleteCard") {
          if (!confirm(msg("deleteCardConfirm"))) return;
          try {
            deleteCard(card.id);
            if (editingCardId === card.id) resetCardForm();
            renderWorkspace();
            feedback(msg("cardDeleted"));
          } catch (error) {
            feedback(error.message);
          }
        }
      });
      typesetAll(cardsList);
    }
  }

  function renderWorkspace() {
    const scope = $("rev-review-scope");
    if (scope && scope.options?.length) {
      const hasDeck = Boolean(selectedDeckId && findDeck(selectedDeckId));
      const deckOpt = [...scope.options].find(opt => opt.value === "deck");
      if (deckOpt) deckOpt.disabled = !hasDeck;
      if (!hasDeck && scope.value === "deck") scope.value = "all";
    }
    renderDeckList();
    renderReviewStage();
    renderDeckDetail();
  }

  function syncFormulaFilters() {
    syncCourseSelect("rev-formula-sem", "rev-formula-course", "All courses");
    const sem = val("rev-formula-sem");
    const course = val("rev-formula-course");
    const decks = listDecks({ sem, course });
    fillSelect($("rev-formula-deck"), decks.map(d => [d.id, d.course + " - " + d.name]), "All decks");
  }

  function renderFormulaSheet() {
    const container = $("rev-formula-sheet");
    if (!container) return;
    const sem = val("rev-formula-sem");
    const course = val("rev-formula-course");
    const deckId = val("rev-formula-deck");
    let sheet;
    try {
      sheet = formulaSheet({ sem, course, deckId });
    } catch (error) {
      feedback(error.message);
      return;
    }
    const view = page("formulas", {
      total: sheet.total,
      semLabel: sem ? semLabel(sem) : "",
      course,
      groups: sheet.groups.map(group => ({
        course: group.course, deckName: group.deckName, semLabel: semLabel(group.sem),
        cards: group.cards.map(({ topic, front, back }) => ({ topic, front, back })),
      })),
    });
    replace(container, view.sheet, noop);
    typesetAll(container);
  }

  function printFormulaSheet() {
    if (mode !== "formulas") setMode("formulas");
    if (typeof document.body?.classList?.add === "function") {
      document.body.classList.add("rev-print-formulas");
    }
    const cleanup = () => {
      document.body?.classList?.remove("rev-print-formulas");
      window.removeEventListener("afterprint", cleanup);
    };
    if (typeof window.addEventListener === "function") {
      window.addEventListener("afterprint", cleanup);
    }
    if (typeof window.print === "function") {
      window.print();
    }
    setTimeout(cleanup, 1000);
  }

  function init() {
    if (!$("rev-deck-list")) return;

    const terms = semList().map(sem => [sem, semLabel(sem)]);
    const activeSem = window.BUET_CATALOG?.active?.() || "L1T1";
    fillSelect($("rev-filter-sem"), terms, "All terms");
    fillSelect($("rev-deck-sem"), terms, null);
    fillSelect($("rev-formula-sem"), terms, "All terms");
    if ($("rev-deck-sem")) $("rev-deck-sem").value = activeSem;

    syncCourseSelect("rev-filter-sem", "rev-filter-course", "All courses");
    syncCourseSelect("rev-deck-sem", "rev-deck-course", null);
    syncFormulaFilters();

    for (const tab of document.querySelectorAll("[data-rev-tab]")) {
      tab.addEventListener("click", () => setMode(tab.dataset.revTab));
    }

    $("rev-filter-sem")?.addEventListener("change", () => {
      syncCourseSelect("rev-filter-sem", "rev-filter-course", "All courses");
      renderWorkspace();
    });
    $("rev-filter-course")?.addEventListener("change", renderWorkspace);
    $("rev-deck-sem")?.addEventListener("change", () => syncCourseSelect("rev-deck-sem", "rev-deck-course", null));
    $("semester-select")?.addEventListener("change", () => {
      if (!editingDeckId && $("rev-deck-sem")) {
        $("rev-deck-sem").value = window.BUET_CATALOG?.active?.() || activeSem;
        syncCourseSelect("rev-deck-sem", "rev-deck-course", null);
      }
    });

    $("rev-deck-form")?.addEventListener("submit", event => {
      event.preventDefault();
      try {
        const payload = {
          sem: val("rev-deck-sem"),
          course: val("rev-deck-course"),
          name: val("rev-deck-name"),
        };
        if (editingDeckId) {
          const updated = updateDeck(editingDeckId, payload);
          selectedDeckId = updated.id;
          resetDeckForm();
          feedback(msg("deckUpdated"));
        } else {
          const created = createDeck(payload);
          selectedDeckId = created.id;
          resetDeckForm();
          if ($("rev-deck-add")) $("rev-deck-add").open = false;
          if ($("rev-card-add")) $("rev-card-add").open = true;
          feedback(msg("deckCreated"));
        }
        renderWorkspace();
      } catch (error) {
        feedback(error.message);
      }
    });
    $("rev-deck-cancel")?.addEventListener("click", () => { resetDeckForm(); feedback(""); });

    $("rev-card-form")?.addEventListener("submit", event => {
      event.preventDefault();
      try {
        if (!selectedDeckId) throw new Error(msg("deckRequired"));
        const payload = {
          deckId: selectedDeckId,
          topic: val("rev-card-topic"),
          tags: val("rev-card-tags"),
          isFormula: Boolean($("rev-card-formula")?.checked),
          front: val("rev-card-front"),
          back: val("rev-card-back"),
        };
        if (editingCardId) {
          updateCard(editingCardId, payload);
          resetCardForm();
          feedback(msg("cardUpdated"));
        } else {
          addCard(payload);
          resetCardForm();
          feedback(msg("cardAdded"));
        }
        renderWorkspace();
      } catch (error) {
        feedback(error.message);
      }
    });
    $("rev-card-cancel")?.addEventListener("click", () => { resetCardForm(); feedback(""); });

    $("rev-bulk-form")?.addEventListener("submit", event => {
      event.preventDefault();
      try {
        if (!selectedDeckId) throw new Error(msg("deckRequired"));
        const result = bulkImport(selectedDeckId, val("rev-bulk-text"), {
          topic: val("rev-bulk-topic"),
          isFormula: Boolean($("rev-bulk-formula")?.checked),
        });
        if ($("rev-bulk-text")) $("rev-bulk-text").value = "";
        renderWorkspace();
        feedback(msg("imported", { added: result.added, skipped: result.skipped }));
      } catch (error) {
        feedback(error.message);
      }
    });

    $("rev-card-search")?.addEventListener("input", renderDeckDetail);
    $("rev-new-limit")?.addEventListener("input", renderReviewFact);

    $("rev-review-setup")?.addEventListener("submit", event => {
      event.preventDefault();
      try {
        const scope = val("rev-review-scope");
        const deckId = scope === "deck" ? selectedDeckId : "";
        if (scope === "deck" && !deckId) throw new Error(msg("scopeDeckRequired"));
        const limitRaw = val("rev-new-limit").trim();
        const limit = Number(limitRaw);
        if (!limitRaw || !Number.isInteger(limit)) {
          throw new Error(msg("limitInvalid", { max: MAX_NEW_LIMIT }));
        }
        const queue = dailyQueue(deckId, Date.now(), limit);
        if (!queue.length) {
          feedback(msg("noQueue"));
          return;
        }
        reviewSession = { deckId, queue, index: 0, revealed: false, reviewed: 0 };
        feedback("");
        renderReviewStage();
        const stage = $("rev-review-stage");
        stage.querySelector(".tf-reveal")?.focus({ preventScroll: true });
        stage.scrollIntoView({ block: "nearest" });
      } catch (error) {
        feedback(error.message);
      }
    });

    $("rev-formula-sem")?.addEventListener("change", () => { syncFormulaFilters(); renderFormulaSheet(); });
    $("rev-formula-course")?.addEventListener("change", () => {
      const sem = val("rev-formula-sem");
      const course = val("rev-formula-course");
      fillSelect($("rev-formula-deck"), listDecks({ sem, course }).map(d => [d.id, d.course + " - " + d.name]), "All decks");
      renderFormulaSheet();
    });
    $("rev-formula-deck")?.addEventListener("change", renderFormulaSheet);
    $("rev-formula-print")?.addEventListener("click", printFormulaSheet);

    for (const tab of document.querySelectorAll('[data-exam-tab="revision"]')) {
      tab.addEventListener("click", () => {
        if (mode === "formulas") { syncFormulaFilters(); renderFormulaSheet(); }
        else renderWorkspace();
      });
    }

    document.addEventListener("planner:backup-restored", () => {
      try { state = normalize(JSON.parse(BSDStore.getItem(KEY))); }
      catch { state = normalize(); }
      reviewSession = null;
      resetDeckForm();
      resetCardForm();
      syncFormulaFilters();
      if (mode === "formulas") renderFormulaSheet();
      else renderWorkspace();
    });

    renderWorkspace();
  }

  window.RevisionCards = Object.freeze({
    STORAGE_KEY: KEY,
    createDeck,
    updateDeck,
    deleteDeck,
    listDecks,
    addCard,
    updateCard,
    deleteCard,
    listCards,
    parseBulkLines,
    bulkImport,
    sm2Next,
    reviewCard,
    dailyQueue,
    deckMastery,
    formulaSheet,
    getBackup: () => structuredClone(state),
    restoreBackup,
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
