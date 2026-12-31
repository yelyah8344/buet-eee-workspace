/* Course flashcard decks, SM-2 daily review, topic mastery, and printable formula sheet. */
(function () {
  "use strict";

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
  const el = (tag, content = "", className = "") =>
    Object.assign(document.createElement(tag), { textContent: content, className });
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
      throw new Error("Could not save revision cards to storage.");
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
    if (!isRecord(filter)) throw new Error("Deck filter must be an object.");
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
    if (deckId && !findDeck(deckId)) throw new Error("Selected deck was not found.");
    const list = deckId ? state.cards.filter(card => card.deckId === deckId) : state.cards;
    return pick(list, cardsTool("cards", { cards: list, filter }));
  }

  const parseBulkLines = text => cardsTool("typed", { text });

  function bulkImport(deckId, rawText, options = {}) {
    if (!findDeck(deckId)) throw new Error("Selected deck was not found.");
    if (!isRecord(options)) throw new Error("Import options must be an object.");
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
    if (!existing) throw new Error("Flashcard was not found.");
    const next = sm2Next(existing.sm2, rating, now);
    const updated = { ...existing, sm2: next, updated: nowIso(now) };
    persist({
      ...state,
      cards: state.cards.map(card => (card.id === cardId ? updated : card)),
    });
    return { card: structuredClone(updated), next: structuredClone(next) };
  }

  function dailyQueue(deckId = "", now = Date.now(), newLimit = 20) {
    if (deckId && !findDeck(deckId)) throw new Error("Selected deck was not found.");
    const pool = deckId ? state.cards.filter(card => card.deckId === deckId) : state.cards;
    return pick(pool, cardsTool("queue", { reviews: pool.map(card => card.sm2), now, newLimit }));
  }

  function deckMastery(deckId, now = Date.now()) {
    if (!findDeck(deckId)) throw new Error("Selected deck was not found.");
    const cards = state.cards.filter(card => card.deckId === deckId).map(({ topic, sm2 }) => ({ topic, sm2 }));
    const result = cardsTool("progress", { cards, now });
    result.topics.sort((a, b) => a.topic.localeCompare(b.topic));
    return { deckId, ...result };
  }

  function formulaSheet(filter = {}) {
    if (!isRecord(filter)) throw new Error("Formula sheet filter must be an object.");
    const decks = listDecks({ sem: filter.sem, course: filter.course });
    if (filter.deckId && !findDeck(filter.deckId)) throw new Error("Selected deck was not found.");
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

  function typeset(node) {
    if (typeof window.renderMathInElement !== "function" || !node || node.dataset.typeset) return;
    node.dataset.typeset = "1";
    try {
      window.renderMathInElement(node, { delimiters: MATH_DELIMITERS, throwOnError: false });
    } catch {
      // Keep raw text when math delimiters are malformed.
    }
  }

  function feedback(message) {
    const node = $("rev-feedback");
    if (node) node.textContent = message;
  }

  function button(label, listener, className = "planner-button") {
    const node = el("button", label, className);
    node.type = "button";
    node.addEventListener("click", listener);
    return node;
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
    const nodes = [];
    if (blankLabel !== null) nodes.push(new Option(blankLabel, ""));
    for (const [value, label] of entries) nodes.push(new Option(label, value));
    select.replaceChildren(...nodes);
    if (entries.some(([value]) => value === previous)) select.value = previous;
    else if (blankLabel !== null) select.value = "";
    else if (entries.length) select.value = entries[0][0];
  }

  function formatInterval(days) {
    if (days <= 0) return "10 min";
    if (days === 1) return "1 day";
    return days + " days";
  }

  function syncCourseSelect(semId, courseId, blankLabel) {
    const sem = val(semId);
    const courses = coursesForSem(sem).map(c => [c.code, c.code + " - " + c.name]);
    fillSelect($(courseId), courses, blankLabel);
  }

  function setMode(nextMode) {
    mode = nextMode;
    const workspace = $("rev-workspace");
    const formulas = $("rev-formula-view");
    if (workspace) workspace.hidden = mode !== "workspace";
    if (formulas) formulas.hidden = mode !== "formulas";
    for (const node of document.querySelectorAll("[data-rev-tab]")) {
      node.setAttribute("aria-pressed", String(node.dataset.revTab === mode));
    }
    feedback("");
    if (mode === "formulas") renderFormulaSheet();
    else renderWorkspace();
  }

  function renderDeckList() {
    const list = $("rev-deck-list");
    if (!list) return;
    const sem = val("rev-filter-sem");
    const course = val("rev-filter-course");
    const decks = listDecks({ sem, course });
    if (selectedDeckId && !findDeck(selectedDeckId)) selectedDeckId = "";

    const rows = decks.map(deck => {
      const stats = deckMastery(deck.id);
      const li = el("li", "", "card rev-deck-row");
      if (deck.id === selectedDeckId) li.setAttribute("aria-current", "true");

      const head = el("div", "", "course-assess-head");
      const titleBox = el("div");
      const openBtn = button(deck.name, () => {
        selectedDeckId = deck.id;
        editingCardId = "";
        resetCardForm();
        renderWorkspace();
      }, "dashboard-link");
      if (deck.id === selectedDeckId) openBtn.setAttribute("aria-current", "true");
      titleBox.append(
        openBtn,
        el("div", semLabel(deck.sem) + " · " + deck.course, "course-assess-sub")
      );

      const badges = el("div", "", "course-assess-badges");
      badges.append(
        el("span", stats.total + (stats.total === 1 ? " card" : " cards"), "badge badge-assignment"),
        el("span", stats.due + " due", "badge badge-ct"),
        el("span", stats.masteryPct + "% mastered", "study-pill" + (stats.masteryPct >= 80 && stats.total ? " is-ready" : ""))
      );
      head.append(titleBox, badges);

      const actions = el("div", "", "planner-actions");
      actions.append(
        button("Edit", () => startDeckEdit(deck)),
        button("Delete", () => {
          const count = state.cards.filter(card => card.deckId === deck.id).length;
          if (!confirm('Delete deck "' + deck.name + '" and its ' + count + " cards?")) return;
          try {
            deleteDeck(deck.id);
            if (selectedDeckId === deck.id) selectedDeckId = "";
            if (editingDeckId === deck.id) resetDeckForm();
            if (reviewSession?.deckId === deck.id) reviewSession = null;
            renderWorkspace();
            feedback("Deck deleted.");
          } catch (error) {
            feedback(error.message);
          }
        })
      );

      li.append(head, actions);
      return li;
    });

    if (!rows.length) {
      rows.push(el("li", state.decks.length ? "No decks match this filter." : "Make a deck for a course, then add a card for each thing you want to remember.", "cgpa-hint"));
      if (!state.decks.length && $("rev-deck-add")) $("rev-deck-add").open = true;
    }
    list.replaceChildren(...rows);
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
    if ($("rev-deck-submit")) $("rev-deck-submit").textContent = "Save deck";
    if ($("rev-deck-cancel")) $("rev-deck-cancel").hidden = false;
    if ($("rev-deck-add")) $("rev-deck-add").open = true;
    $("rev-deck-name")?.focus();
  }

  function resetDeckForm() {
    editingDeckId = "";
    if ($("rev-deck-name")) $("rev-deck-name").value = "";
    if ($("rev-deck-submit")) $("rev-deck-submit").textContent = "Create deck";
    if ($("rev-deck-cancel")) $("rev-deck-cancel").hidden = true;
  }

  function startCardEdit(card) {
    editingCardId = card.id;
    if ($("rev-card-topic")) $("rev-card-topic").value = card.topic || "General";
    if ($("rev-card-tags")) $("rev-card-tags").value = card.tags.filter(t => t !== "formula").join(", ");
    if ($("rev-card-formula")) $("rev-card-formula").checked = card.tags.includes("formula");
    if ($("rev-card-front")) $("rev-card-front").value = card.front;
    if ($("rev-card-back")) $("rev-card-back").value = card.back;
    if ($("rev-card-submit")) $("rev-card-submit").textContent = "Save card";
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
    if ($("rev-card-submit")) $("rev-card-submit").textContent = "Add card";
    if ($("rev-card-cancel")) $("rev-card-cancel").hidden = true;
  }

  const TURN_MS = 460;
  const calm = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  // The card is a 3D slab only while it turns. At rest it is flat, so the maths stays sharp.
  function buildCard(card, startBack) {
    const node = el("div", "", "rev-card is-flat");
    const faces = [["rev-front", card.front, "tf-q"], ["rev-back", card.back, "tf-a"]].map(([side, content, className]) => {
      const face = el("div", "", "rev-face " + side);
      const body = el("div", content, className);
      typeset(body);
      face.append(el("p", card.topic || "General", "tf-exam"), body);
      if (card.tags.length) face.append(el("p", "Tags: " + card.tags.join(", "), "rev-tags"));
      return face;
    });
    node.append(...faces);
    let timer = null;
    function show(back) {
      node.classList.toggle("is-back", back);
      faces[0].inert = back;
      faces[1].inert = !back;
      for (const [i, face] of faces.entries()) face.setAttribute("aria-hidden", String(back === (i === 0)));
    }
    show(startBack);
    function turn(back) {
      clearTimeout(timer);
      if (!calm()) {
        if (node.classList.contains("is-flat")) {
          node.style.transition = "none";
          node.classList.remove("is-flat");
          void node.offsetWidth;
          node.style.transition = "";
        }
        timer = setTimeout(() => node.classList.add("is-flat"), TURN_MS + 40);
      }
      show(back);
    }
    return { node, turn };
  }

  function renderReviewFact() {
    const fact = $("rev-fact");
    if (!fact) return;
    if (reviewSession) {
      const left = reviewSession.queue.length - reviewSession.index;
      fact.textContent = left > 0 ? left + (left === 1 ? " card left" : " cards left") : "Done for now";
      return;
    }
    const limit = Number(val("rev-new-limit"));
    const ready = dailyQueue("", Date.now(), Number.isInteger(limit) && limit >= 0 && limit <= MAX_NEW_LIMIT ? limit : 20).length;
    fact.textContent = ready ? ready + (ready === 1 ? " card ready" : " cards ready") + " to review"
      : state.cards.length ? "Nothing due right now" : "No revision cards yet";
  }

  function renderReviewStage(leaving = null) {
    renderReviewFact();
    if ($("rev-how")) $("rev-how").hidden = Boolean(reviewSession);
    const stage = $("rev-review-stage");
    const setup = $("rev-review-setup");
    if (!stage || !setup) return;
    if (!reviewSession) {
      stage.hidden = true;
      stage.replaceChildren();
      setup.hidden = false;
      return;
    }
    setup.hidden = true;
    stage.hidden = false;

    if (!Array.isArray(reviewSession.queue) || reviewSession.index < 0 || reviewSession.index >= reviewSession.queue.length) {
      const doneBox = el("div", "", "tf-item");
      doneBox.append(
        el("h4", "Daily review complete"),
        el("p", "Reviewed " + reviewSession.reviewed + " " + (reviewSession.reviewed === 1 ? "card" : "cards") + " in this session.", "cgpa-hint"),
        button("Done", () => {
          reviewSession = null;
          renderWorkspace();
        })
      );
      stage.replaceChildren(doneBox);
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

    const header = el("div", "", "exam-attempt-header");
    header.append(
      el("p", "Card " + (reviewSession.index + 1) + " of " + reviewSession.queue.length +
        (deck ? " · " + deck.course + " - " + deck.name : "")),
      button("End review", () => {
        reviewSession = null;
        renderWorkspace();
      })
    );

    const { node, turn } = buildCard(card, reviewSession.revealed);
    const stack = el("div", "", "rev-stack");
    // One slab for each card still underneath, up to five.
    for (let i = Math.min(5, reviewSession.queue.length - reviewSession.index - 1); i > 0; i--) {
      const under = el("span", "", "rev-under");
      under.style.setProperty("--n", i);
      stack.append(under);
    }
    stack.append(node);
    if (leaving && !calm()) {
      node.classList.add("is-arriving");
      leaving.node.className = "rev-card is-flat is-leaving" + (leaving.back ? " is-back" : "") + (leaving.again ? " is-again" : "");
      leaving.node.inert = true;
      leaving.node.setAttribute("aria-hidden", "true");
      stack.append(leaving.node);
      setTimeout(() => leaving.node.remove(), 340);
    }

    const revealBtn = button("Show answer", () => flip());
    revealBtn.classList.add("tf-reveal");
    const ratings = el("div", "", "planner-actions rev-ratings");
    ratings.setAttribute("role", "group");
    ratings.setAttribute("aria-label", "How well did you know it?");
    function flip(back = !reviewSession.revealed) {
      reviewSession.revealed = back;
      turn(back);
      sync();
    }
    function sync() {
      revealBtn.textContent = reviewSession.revealed ? "Show question" : "Show answer";
      ratings.classList.toggle("is-on", reviewSession.revealed);
      ratings.inert = !reviewSession.revealed;
    }
    // A press anywhere on the card turns it, unless the reader is selecting text.
    node.addEventListener("click", () => { if (!String(window.getSelection?.() || "")) flip(); });
    sync();
    const labels = [
      [1, "Again"],
      [2, "Hard"],
      [3, "Good"],
      [4, "Easy"],
    ];
    for (const [rating, label] of labels) {
      const preview = sm2Next(card.sm2, rating, now);
      const btn = button("", () => {
        try {
          reviewCard(card.id, rating, now);
          reviewSession.reviewed += 1;
          if (rating === 1) {
            reviewSession.queue.push(structuredClone(findCard(card.id)));
          }
          reviewSession.index += 1;
          reviewSession.revealed = false;
          renderReviewStage({ node, back: true, again: rating === 1 });
          stage.querySelector("button.tf-reveal, .tf-item button")?.focus({ preventScroll: true });
          renderDeckList();
          renderDeckDetail();
        } catch (error) {
          feedback(error.message);
        }
      });
      btn.append(el("strong", label), " ", el("small", formatInterval(preview.interval)));
      ratings.append(btn);
    }
    const controls = el("div", "", "rev-controls");
    controls.append(revealBtn, ratings);
    stage.replaceChildren(header, stack, controls);
  }

  function renderDeckDetail() {
    const empty = $("rev-deck-empty");
    const detail = $("rev-deck-detail");
    if (!empty || !detail) return;
    const deck = selectedDeckId ? findDeck(selectedDeckId) : null;
    empty.hidden = Boolean(deck);
    detail.hidden = !deck;
    if (!deck) return;

    const mastery = deckMastery(deck.id);
    if ($("rev-detail-title")) $("rev-detail-title").textContent = deck.name;
    if ($("rev-detail-meta")) {
      $("rev-detail-meta").textContent =
        semLabel(deck.sem) + " · " + deck.course + " · " +
        mastery.total + " cards · " + mastery.due + " due · " +
        mastery.mastered + " mastered (" + mastery.masteryPct + "%)" +
        (mastery.avgEase !== null ? " · Avg ease " + mastery.avgEase.toFixed(2) : "");
    }

    const masteryList = $("rev-mastery-list");
    if (masteryList) {
      if (!mastery.topics.length) {
        masteryList.replaceChildren(el("li", "Add flashcards to track topic mastery.", "cgpa-hint"));
      } else {
        masteryList.replaceChildren(...mastery.topics.map(topic => {
          const li = el("li", "", "dashboard-course");
          const copy = el("div", "", "dashboard-course-copy");
          copy.append(
            el("strong", topic.topic),
            el("small", topic.mastered + " / " + topic.total + " mastered (" + topic.masteryPct + "%) · " + topic.due + " due")
          );
          const bar = el("progress");
          bar.max = 100;
          bar.value = topic.masteryPct;
          bar.setAttribute("aria-label", topic.topic + " mastery");
          li.append(copy, bar);
          return li;
        }));
      }
    }

    const query = val("rev-card-search");
    const cards = listCards(deck.id, { query });
    const cardsList = $("rev-cards-list");
    if (cardsList) {
      if (!cards.length) {
        cardsList.replaceChildren(el("li", query.trim() ? "No cards match this search." : "No cards in this deck yet.", "cgpa-hint"));
      } else {
        cardsList.replaceChildren(...cards.map((card, index) => {
          const li = el("li", "", "tf-item");
          const sm2Label = card.sm2
            ? "Interval: " + formatInterval(card.sm2.interval) + " · Ease: " + card.sm2.ease.toFixed(2) + " · Reps: " + card.sm2.reps
            : "New";
          const headText = "Card " + (index + 1) + " · " + (card.topic || "General") +
            (card.tags.length ? " · [" + card.tags.join(", ") + "]" : "") + " · " + sm2Label;
          const front = el("div", card.front, "tf-q");
          const back = el("div", card.back, "tf-a");
          typeset(front);
          typeset(back);
          const actions = el("div", "", "planner-actions tf-question-actions");
          actions.append(
            button("Edit", () => startCardEdit(card)),
            button("Delete", () => {
              if (!confirm("Delete this flashcard?")) return;
              try {
                deleteCard(card.id);
                if (editingCardId === card.id) resetCardForm();
                renderWorkspace();
                feedback("Flashcard deleted.");
              } catch (error) {
                feedback(error.message);
              }
            })
          );
          li.append(el("p", headText, "tf-exam"), front, back, actions);
          return li;
        }));
      }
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

    const title = el("h3", "Formula sheet");
    const summaryParts = [sheet.total + (sheet.total === 1 ? " formula" : " formulas")];
    if (sem) summaryParts.push(semLabel(sem));
    if (course) summaryParts.push(course);
    const meta = el("p", summaryParts.join(" · "), "cgpa-hint");

    if (!sheet.groups.length) {
      container.replaceChildren(
        title,
        meta,
        el("p", 'No cards tagged "formula" match these filters. Tick "Tag as formula" when adding or importing cards.', "cgpa-hint")
      );
      return;
    }

    const groupNodes = sheet.groups.map(group => {
      const section = el("section", "", "rev-formula-group");
      section.append(el("h4", group.course + " - " + group.deckName + " (" + semLabel(group.sem) + ")"));
      const grid = el("ol", "", "tf-list rev-formula-grid");
      for (const card of group.cards) {
        const li = el("li", "", "tf-item");
        const front = el("div", card.front, "tf-q");
        const back = el("div", card.back, "tf-a");
        typeset(front);
        typeset(back);
        li.append(el("p", card.topic || "General", "tf-exam"), front, back);
        grid.append(li);
      }
      section.append(grid);
      return section;
    });

    container.replaceChildren(title, meta, ...groupNodes);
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
          feedback("Deck updated.");
        } else {
          const created = createDeck(payload);
          selectedDeckId = created.id;
          resetDeckForm();
          if ($("rev-deck-add")) $("rev-deck-add").open = false;
          if ($("rev-card-add")) $("rev-card-add").open = true;
          feedback("Deck created.");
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
        if (!selectedDeckId) throw new Error("Select or create a deck first.");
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
          feedback("Flashcard updated.");
        } else {
          addCard(payload);
          resetCardForm();
          feedback("Flashcard added.");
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
        if (!selectedDeckId) throw new Error("Select or create a deck first.");
        const result = bulkImport(selectedDeckId, val("rev-bulk-text"), {
          topic: val("rev-bulk-topic"),
          isFormula: Boolean($("rev-bulk-formula")?.checked),
        });
        if ($("rev-bulk-text")) $("rev-bulk-text").value = "";
        renderWorkspace();
        feedback("Imported " + result.added + (result.added === 1 ? " card" : " cards") +
          (result.skipped ? " (" + result.skipped + " duplicate skipped)." : "."));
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
        if (scope === "deck" && !deckId) throw new Error("Select a deck first or switch scope to All decks.");
        const limitRaw = val("rev-new-limit").trim();
        const limit = Number(limitRaw);
        if (!limitRaw || !Number.isInteger(limit)) {
          throw new Error("Daily new card limit must be an integer from 0 to " + MAX_NEW_LIMIT + ".");
        }
        const queue = dailyQueue(deckId, Date.now(), limit);
        if (!queue.length) {
          feedback("No due or new cards are available in this queue right now.");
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
