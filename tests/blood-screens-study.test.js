"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("Study screen draws empty term, topic card, notes, route, map and messages as literal text", () => {
  const study = (part, data) => ask("study", { part, ...data });

  const empty = study("page", {
    terms: [{ value: "L4T2", label: special }],
    termLabel: special,
    courses: [],
    course: null,
  });
  assert.equal(empty.hideCourseControls, true);
  assert.equal(empty.hideMap, true);
  assert.equal(empty.counts, "");
  assert.equal(empty.routeHeading, "");
  assert.deepEqual(empty.termOptions, [["option", { value: "L4T2" }, [special]]]);
  assert.equal(text(empty.stage[0]), "No topics for " + special + " yet");
  assert.deepEqual(empty.strip, []);
  assert.deepEqual(empty.topics, []);
  assert.deepEqual(empty.map, []);

  const longTitle = special + " extra words past twenty-two chars";
  const page = study("page", {
    terms: [{ value: "L2T2", label: "L-2 T-2" }],
    termLabel: "L-2 T-2",
    courses: [{ code: special, title: special }],
    course: { code: special, title: special },
    counts: { ready: 1, review: 2, open: 3, total: 6 },
    mapOpen: true,
    topic: { section: "1.1", title: special, goal: special, status: "review", hasLesson: true },
    next: { section: "1.1", title: special },
    notes: { claims: [{ text: special }], confusions: [special] },
    qCount: 1,
    courseQCount: 5,
    topics: [
      { section: "1.1", title: special, status: "review", saved: 2, needs: [], outside: [special] },
      { section: "1.2", title: longTitle, status: "ready", saved: 0, needs: ["1.1"], outside: [] },
    ],
  });
  assert.equal(page.hideCourseControls, false);
  assert.equal(page.hideMap, false);
  assert.equal(page.counts, "Whole term: 1 of 6 topics done, 2 to revise again, 3 not started.");
  assert.equal(page.routeHeading, "1 of 2 done in " + special);
  assert.deepEqual(page.courseOptions, [["option", { value: special }, [special + " · " + special]]]);
  assert.equal(page.strip[0][1].class, "is-review is-current");
  assert.equal(page.strip[1][1].class, "is-ready");
  assert.equal(page.topics[0][1]["data-section"], "1.1");
  assert.equal(page.topics[0][2][0][1]["aria-current"], "true");
  assert.equal(text(page.topics[0][2][0]), "1.1" + special + "Revise again");

  const card = page.stage[0];
  assert.equal(card[1].class, "study-topic is-review");
  assert.equal(text(card[2][0]), "Revise: " + special);
  assert.equal(text(card[2][1]), "1.1. " + special);
  const notes = card[2][2];
  assert.equal(text(notes[2][0]), "Your notes (1)");
  assert.equal(text(notes[2][1][2][0]), special);
  assert.equal(text(notes[2][2]), "Still unclear");
  assert.equal(text(notes[2][3][2][0]), special);
  assert.deepEqual(notes[2][4][1].do.click, ["clearNotes"]);

  const actions = card[2][3][2];
  assert.deepEqual(actions.map(a => text(a[2][0])), ["Resume", "Read", "Teach me", "Past questions", "Ask"]);
  assert.equal(actions[0][2][0][1].class, "planner-button page-main");
  assert.equal(actions[2][2][0][1].class, "planner-button");
  assert.equal(text(actions[3][2][1]), "1 real question. No AI needed.");

  const marks = card[2][4];
  assert.equal(marks[1]["aria-label"], "Status of " + special + " 1.1");
  assert.equal(marks[2][0][1]["aria-pressed"], "false");
  assert.equal(marks[2][2][1]["aria-pressed"], "true");
  assert.equal(marks[2][0][1]["data-key"], "mark-");

  const svg = page.map[0];
  assert.equal(svg[0], "svg");
  assert.equal(svg[1]["aria-label"], special + " section map");
  const node1 = svg[2][2];
  assert.equal(node1[1].class, "study-map-node is-review");
  assert.equal(node1[1]["aria-label"], special + " 1.1 " + special + ", Revise again, 2 notes");
  assert.deepEqual(node1[1].do, { click: ["topic", "1.1"], keydown: ["mapKey", "1.1"] });
  assert.equal(text(node1[2][2]), "1.1  · 2 notes");
  assert.equal(text(node1[2][4]), "needs " + special);
  const node2 = svg[2][3];
  assert.equal(text(node2[2][3]), longTitle.slice(0, 21) + "…");

  const doneCard = study("page", {
    terms: [], termLabel: "", courses: [{ code: special, title: "T" }], course: { code: special, title: "T" },
    counts: { ready: 1, review: 0, open: 0, total: 1 }, mapOpen: false,
    topic: { section: "1.1", title: "T", goal: "G", status: "ready", hasLesson: false },
    next: null, notes: null, qCount: 0, courseQCount: 0,
    topics: [{ section: "1.1", title: "T", status: "ready", saved: 0, needs: [], outside: [] }],
  }).stage[0];
  assert.equal(text(doneCard[2].at(-1)), "Every topic in " + special + " is done.");
  assert.equal(text(doneCard[2][2][2][2][2][0]), "All " + special + " questions");
  assert.equal(text(doneCard[2][2][2][2][2][1]), "Real past questions. No AI needed.");

  assert.deepEqual(study("mapToggle", { mapOpen: true }), { text: "Hide map", expanded: "true" });
  assert.deepEqual(study("mapToggle", { mapOpen: false }), { text: "Show map", expanded: "false" });
  assert.equal(study("handbookButton", {})[1].id, "study-handbooks");
  assert.equal(study("message", { key: "clearNotesConfirm", code: special, section: "1.1" }), "Delete the saved notes for " + special + " 1.1?");
  assert.equal(study("message", { key: "handbookTitle", code: special, title: "T", section: "1.1", topicTitle: special }), special + " · T · 1.1 " + special);
});

test("Revision Cards keeps literal deck/card text, empty select values, review stage and formula sheet", () => {
  const rc = (part, data) => ask("revisionCards", { part, ...data });

  const opts = rc("options", { blank: "All terms", entries: [{ value: "L1T1", label: special }] }).options;
  assert.deepEqual(opts, [["option", { value: "" }, ["All terms"]], ["option", { value: "L1T1" }, [special]]]);

  const decks = rc("decks", {
    hasAny: true,
    selectedDeckId: "d1",
    decks: [{ id: "d1", name: special, semLabel: "L-1 T-1", course: special, total: 1, due: 1, masteryPct: 100 }],
  });
  assert.equal(decks.openAdd, false);
  assert.equal(decks.list[0][1]["aria-current"], "true");
  assert.equal(text(decks.list[0][2][0][2][0][2][0]), special);
  assert.equal(text(decks.list[0][2][0][2][1][2][0]), "1 card");
  assert.equal(decks.list[0][2][0][2][1][2][2][1].class, "study-pill is-ready");

  const emptyDecks = rc("decks", { hasAny: false, selectedDeckId: "", decks: [] });
  assert.equal(emptyDecks.openAdd, true);

  const review = rc("review", {
    active: true, complete: false, left: 2, index: 0, total: 2,
    deckCourse: special, deckName: special, revealed: false,
    card: { topic: special, front: special, back: "Back " + special, tags: [special] },
    ratings: [{ rating: 1, interval: 0 }, { rating: 2, interval: 1 }, { rating: 3, interval: 6 }, { rating: 4, interval: 10 }],
  });
  assert.equal(review.fact, "2 cards left");
  assert.equal(review.hideHow, true);
  assert.equal(text(review.stage[0][2][0]), "Card 1 of 2 · " + special + " - " + special);
  const stack = review.stage[1][2];
  assert.equal(stack[0][1].class, "rev-under");
  const card = stack[1];
  assert.equal(card[1].class, "rev-card is-flat");
  assert.equal(card[2][0][1].inert, false);
  assert.equal(card[2][1][1].inert, true);
  assert.equal(text(card[2][0][2][1]), special);
  const ratings = review.stage[2][2][1];
  assert.equal(ratings[1].inert, true);
  assert.equal(text(ratings[2][0]), "Again 10 min");
  assert.equal(text(ratings[2][1]), "Hard 1 day");
  assert.equal(text(ratings[2][2]), "Good 6 days");

  const detail = rc("detail", {
    deck: { name: special, semLabel: "L-1 T-1", course: special, total: 1, due: 1, mastered: 0, masteryPct: 0, avgEase: 2.5 },
    topics: [{ topic: special, mastered: 0, total: 1, masteryPct: 0, due: 1 }],
    query: "",
    cards: [{ id: "c1", topic: special, tags: [special], front: special, back: special, sm2: { interval: 1, ease: 2.5, reps: 1 } }],
  });
  assert.equal(detail.title, special);
  assert.equal(detail.meta, "L-1 T-1 · " + special + " · 1 cards · 1 due · 0 mastered (0%) · Avg ease 2.50");
  assert.equal(text(detail.cards[0][2][0]), "Card 1 · " + special + " · [" + special + "] · Interval: 1 day · Ease: 2.50 · Reps: 1");

  const sheet = rc("formulas", {
    total: 1, semLabel: "L-1 T-1", course: special,
    groups: [{ course: special, deckName: special, semLabel: "L-1 T-1", cards: [{ topic: "", front: special, back: special }] }],
  }).sheet;
  assert.equal(text(sheet[1]), "1 formula · L-1 T-1 · " + special);
  assert.equal(text(sheet[2][2][0]), special + " - " + special + " (L-1 T-1)");
  assert.equal(text(sheet[2][2][1][2][0][2][0]), "General");
  assert.equal(rc("message", { key: "deleteDeckConfirm", name: special, count: 3 }), 'Delete deck "' + special + '" and its 3 cards?');
});

test("Connect AI draws site form, connected state, planner gates and app statuses as literal text", () => {
  const cai = (part, data) => ask("connectAI", { part, ...data });

  const site = cai("site", {
    googleConnected: false, googleRejected: false, googleError: special,
    key: special, savingKey: true, isWeb: false, hasHelpLink: false, hasAdvanced: true,
  });
  assert.equal(site.attachHelp, false);
  const form = site.view[2];
  assert.equal(form[1].id, "connect-ai-google-form");
  const input = form[2][0][2][2][2][1];
  assert.equal(input[1].id, "connect-ai-key");
  assert.equal(input[1].value, special);
  assert.equal(input[1].required, true);
  assert.equal(form[2][1][2][0][1].disabled, true);
  assert.equal(form[2][2][1].hidden, false);
  assert.equal(text(form[2][2]), special);
  assert.match(text(form[2][3]), /Other ways in Settings/);

  const connected = cai("site", {
    googleConnected: true, googleRejected: true, googleError: special, disconnecting: true,
  });
  assert.equal(text(connected.view[2]), "Google is connected");
  assert.match(text(connected.view[3]), /Google did not accept the key just now/);
  assert.equal(text(connected.view[4]), special);
  assert.equal(connected.view[5][2][0][1].disabled, true);

  const gated = cai("app", {
    access: "planner", isWeb: true, encodedAddr: "https%3A%2F%2Fx%2Fmcp",
    signedIn: true, syncing: true, on: false, plannerStatus: special, enabling: true,
    appStatus: {}, appFallback: {}, appBusy: {},
  });
  const gate = gated.view[2][2];
  assert.match(text(gate[0]), /Marks, CGPA, tuitions, notes and books are never included/);
  assert.equal(gate[1][1].disabled, true);
  assert.equal(text(gate[2]), special);

  const desk = cai("app", {
    access: "study", isWeb: false, encodedAddr: "",
    appStatus: { claude: special, chatgpt: special, antigravity: "" },
    appFallback: { chatgpt: true, antigravity: false },
    appBusy: { chatgpt: false, antigravity: true },
  });
  const apps = desk.view[2];
  assert.equal(text(apps[2][0][2][3]), special);
  assert.equal(text(apps[2][1][2][2]), special);
  assert.equal(text(apps[2][1][2][4]), "Copy address");
  assert.equal(apps[2][2][2][1][1].disabled, true);
  assert.equal(cai("message", { key: "copyFallback", addr: special }), "Copy this address: " + special);
});

test("Assistant draws transcript messages, options, undo/retry, examples, attachment and mic state as literal text", () => {
  const ast = (part, data) => ask("assistant", { part, ...data });

  const view = ast("render", {
    messages: [
      { role: "user", content: special, study: false, options: null, from: "", canUndo: false, hasRetry: false },
      { role: "assistant", content: special, study: false, options: [{ label: special }], from: special, canUndo: true, hasRetry: true },
      { role: "assistant", content: special, study: true, options: null, from: "", canUndo: false, hasRetry: false },
    ],
    pending: true, hasFile: true, isPdf: false, hasSnapshot: true, about: special,
  });
  assert.equal(view.hideTranscript, false);
  assert.equal(view.hideExamples, true);
  assert.equal(view.disableAdd, true);
  assert.equal(view.disablePages, true);
  assert.equal(view.hideStop, false);
  assert.equal(view.disableSend, true);
  assert.equal(view.hideAbout, false);
  assert.equal(view.aboutText, "About: " + special);

  assert.equal(view.messages[0][1].class, "assistant-message is-user");
  assert.equal(text(view.messages[0][2][0]), special);

  const reply = view.messages[1];
  assert.equal(text(reply[2][1][2][0]), special);
  assert.deepEqual(reply[2][1][2][0][1].do.click, ["option", "1", "0"]);
  const foot = reply[2][2][2];
  assert.equal(foot[0], special);
  assert.equal(foot[1][1].disabled, true);
  assert.equal(text(foot[1]), "Undo");
  assert.deepEqual(foot[1][1].do.click, ["undo", "1"]);
  assert.equal(text(foot[2]), "Not what you meant? Ask the study helper");
  assert.deepEqual(foot[2][1].do.click, ["retry", "1"]);

  assert.deepEqual(view.messages[2][2], []);

  const examples = ast("examples", { course: special });
  assert.equal(examples.mark, "I got 17/20 in " + special + " CT 1");
  assert.equal(text(examples.buttons[1]), examples.mark);

  const attach = ast("attachment", { hasFile: true, name: special, isPdf: true });
  assert.equal(attach.filename, special);
  assert.equal(attach.hidePages, false);
  assert.equal(attach.hidePhoto, true);
  assert.equal(attach.inputRequired, true);
  assert.equal(attach.placeholder, "Ask about these pages");

  assert.deepEqual(ast("mic", { active: true }), { label: "Stop", pressed: "true", status: "Listening..." });
  assert.equal(ast("message", { key: "answeredBy", name: special }), "Answered by " + special + " over the internet. It can be wrong.");
  assert.equal(ast("message", { key: "attachLabel", mode: "textbook", first: 2, last: 4 }), "Pages 2 to 4");
});
