// Typo-tolerant offline reader (assistant-nlu.js): loose wording -> planner actions.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window } = boot({ scripts: ["assistant-nlu.js"] });
const N = window.AssistantNLU;
const plain = value => JSON.parse(JSON.stringify(value));

// Friday 2026-12-11, noon.
const courses = [
  { code: "EEE 205", name: "Energy Conversion II", ctCount: 4, labCount: 0 },
  { code: "EEE 206", name: "Energy Conversion II Laboratory", ctCount: 0, labCount: 2 },
  { code: "EEE 207", name: "Electronic Circuits II", ctCount: 4, labCount: 0 },
  { code: "EEE 209", name: "Engineering Electromagnetics", ctCount: 4, labCount: 0 },
  { code: "MATH 357", name: "Probability and Statistics", ctCount: 4, labCount: 0 },
];
const ctx = {
  courses, today: "2026-12-11", now: "12:00",
  classes: [
    { course: "EEE 205", date: "2026-12-13", start: "09:00", end: "09:50", room: "ECE 101" },
    { course: "EEE 209", date: "2026-12-13", start: "10:00", end: "10:50" },
  ],
  deadlines: [{ course: "EEE 207", title: "Problem Set 3", date: "2026-12-14" }],
};
const read = text => plain(N.understand(text, ctx));

test("term questions search the saved dates, even before and after the term", () => {
  const classDates = {start: "2026-12-12", end: "2026-12-22", breakStart: "2026-12-14", breakEnd: "2026-12-20"};
  const classes = [...ctx.classes, {course: "EEE 206", date: "2026-12-21", start: "14:00", end: "16:30"}];
  const ask = (text, today = ctx.today) => N.understand(text, {...ctx, classDates, classes, today});
  for (const text of ["when is my first period of the term", "first lecture this semester", "term er prothom class kobe",
    "when do classes begin", "class kobe shuru", "when does the term start"]) {
    assert.match(ask(text).answer, /is Sun, 13 Dec.*EEE 205.*09:00.*ECE 101/, text);
    assert.match(ask(text, "2026-12-15").answer, /was Sun, 13 Dec/, text);
  }
  for (const text of ["last class of the term", "when do classes finish this term", "class kobe shesh hobe",
    "when do classes resume", "chutir por prothom class kobe", "what is my first lab of the term",
    "what is my first EEE 206 lab after the break"]) {
    assert.match(ask(text, "2026-12-30").answer, /was Mon, 21 Dec.*EEE 206.*14:00/, text);
  }
  assert.match(ask("what is my last theory of the term").answer, /EEE 209.*10:00/);
  assert.match(ask("first EEE 209 class of the term").answer, /EEE 209.*10:00/);
  for (const text of ["when does the break start", "when does the recess end", "how long is the vacation", "chuti kobe", "when are the holidays"]) {
    assert.match(ask(text).answer, /14 Dec.*20 Dec.*7 days/, text);
  }
  for (const text of ["first class of the term tomorrow", "last class on sunday this term", "when is my first class of the term not",
    "when do classes start this semester xyz", "what is the period of a sine wave", "first term of the fourier series", "breakdown voltage"]) {
    assert.equal(ask(text), null, text);
  }
});

test("missing dates, break and routine give different answers", () => {
  const classDates = {start: "2026-12-14", end: "2026-12-20"};
  const ask = text => N.understand(text, {...ctx, classDates}).answer;
  assert.match(read("when is my first period of the term").answer, /No class dates.*Routine.*classes start on 2 January/);
  assert.match(ask("when is the break"), /No break/);
  assert.match(ask("when do classes resume"), /No break/);
  assert.match(ask("last class of the term"), /20 Dec.*No classes.*routine/);
  assert.match(ask("first EEE 205 class of the semester"), /14 Dec.*No classes for EEE 205.*routine/);
});
const one = text => {
  const result = read(text);
  assert.ok(result?.actions?.length === 1, text + " => " + JSON.stringify(result));
  return result.actions[0];
};

test("typos snap to known words, shorthand expands", () => {
  assert.equal(N.correctWord("recrod"), "record");
  assert.equal(N.correctWord("assignmnt"), "assignment");
  assert.equal(N.correctWord("tmrw"), "tomorrow");
  assert.equal(N.correctWord("cancle"), "cancel");
  assert.equal(N.correctWord("problem"), "problem", "real words stay");
});

test("marks in loose word order", () => {
  const want = { type: "record_mark", course: "EEE 205", earned: 17, slotKind: "ct", slotNumber: 1, total: 20 };
  for (const text of ["i got 17 out of 20 in eee205 ct1", "eee 205 ct-1: 17/20", "recrod 17/20 for EEE 205 CT 1",
    "17 of 20 in first ct of energy conversion 2"]) assert.deepEqual(one(text), want, text);
  assert.deepEqual(one("eee 207 ct 3 marks 18"), { type: "record_mark", course: "EEE 207", earned: 18, slotKind: "ct", slotNumber: 3 });
  assert.equal(one("probabilty ct 1 18/20").course, "MATH 357");
  assert.equal(one("16/20 in lab test 1 of energy conversion lab").course, "EEE 206");
});

test("new classes with guessed BUET hours and default length", () => {
  assert.deepEqual(one("add extra clas for eee 205 tmrw 10-10:50"), { type: "add_class", course: "EEE 205",
    date: "2026-12-12", recurring: false, weekday: -1, start: "10:00", end: "10:50" });
  assert.deepEqual(one("electromagnetics class every monday 2-3pm in ECE 205"), { type: "add_class", course: "EEE 209",
    recurring: true, weekday: 1, start: "14:00", end: "15:00", room: "ECE 205" });
  const result = read("add a class for 205 on sunday at 11");
  assert.equal(result.actions[0].end, "11:50");
  assert.match(result.notes[0], /assumed/);
});

test("cancel and move use the next matching class", () => {
  assert.deepEqual(one("cancle eee205 class"), { type: "cancel_class", course: "EEE 205", originalDate: "2026-12-13", originalStart: "09:00" });
  assert.deepEqual(one("my eee 205 class on sunday is cancelled").originalDate, "2026-12-13");
  assert.deepEqual(one("move eee 205 class to monday at 3pm"), { type: "move_class", course: "EEE 205",
    originalDate: "2026-12-13", originalStart: "09:00", date: "2026-12-14", start: "15:00", end: "15:50" });
  assert.deepEqual(one("reschedule sunday's 209 class to 2-3pm"), { type: "move_class", course: "EEE 209",
    originalDate: "2026-12-13", originalStart: "10:00", date: "2026-12-13", start: "14:00", end: "15:00" });
});

test("assignments and test dates", () => {
  assert.deepEqual(one("assignmnt for eee 207 problem set 4 due friday"),
    { type: "add_assignment", course: "EEE 207", title: "problem set 4", date: "2026-12-18" });
  assert.deepEqual(one("eee 207 homework due 20 dec"), { type: "add_assignment", course: "EEE 207", title: "Homework", date: "2026-12-20" });
  assert.equal(one('add an assignment "Lab Report; draft" for eee 205 due 2026-12-20').title, "Lab Report; draft");
  assert.deepEqual(one("eee 209 ct 2 on next tuesday"),
    { type: "schedule_assessment", course: "EEE 209", date: "2026-12-15", slotKind: "ct", slotNumber: 2 });
});

test("several changes in one message", () => {
  const result = read("add eee 205 class tomorrow 10 to 10:50 and record 17/20 for eee 207 ct 1");
  assert.deepEqual(result.actions.map(a => a.type), ["add_class", "record_mark"]);
});

test("questions are answered from planner data", () => {
  assert.match(read("when is my next clas").answer, /EEE 205 09:00/);
  assert.match(read("whats due this week").answer, /Problem Set 3/);
  assert.match(read("what classes do i have on sunday").answer, /EEE 209/);
  assert.match(read("hello").answer, /typos included/);
});

test("missing details become one question, unknown courses are named", () => {
  assert.match(read("add class for eee 205").ask, /What time/);
  assert.match(read("got 17/20 in ct 1").ask, /Which course/);
  assert.match(read("record 17/20 for eee 305 ct 1").ask, /EEE 305 isn.t one of/);
});

test("offline send end to end: follow-up answers, apply, undo", () => {
  const h = boot({ storage: { bsd_active_sem_v1: "L2T2" } });
  const P = h.window.AssistantParser;
  const key = "k";
  const current = h.snapshot();
  const ask = P.readOffline("got 17/20 in ct 1", key, current);
  assert.match(ask.ask, /Which course/);
  const done = P.readOffline("eee 207", key, current);
  assert.deepEqual(plain(done.actions), [{ type: "record_mark", course: "EEE 207", earned: 17, slotKind: "ct", slotNumber: 1, total: 20 }]);
  const update = h.apply(current.sem, done.actions);
  assert.deepEqual(plain(update.receipt), ["Recorded mark · EEE 207 · CT 1 · 17/20"]);
  update.undo();
  assert.equal(h.snapshot().marks.length, 0);
  assert.deepEqual(plain(P.readOffline("Record 17 out of 20 for EEE 205 CT 1", key, current).actions)[0].course, "EEE 205",
    "strict formats still work");
});

/* Requests that need the student's own saved records, on a fixed clock. */
const clock = at => class extends Date {
  constructor(...args) { if (args.length) super(...args); else super(at); }
  static now() { return at; }
};
function student({ at = "2026-12-25T12:00", events = [], marks = [], assignments = [], grades } = {}) {
  const storage = { bsd_active_sem_v1: "L1T1", bsd_events_v1_L1T1: JSON.stringify(events),
    bsd_marks_v1_L1T1: JSON.stringify(marks), bsd_assignments_v1_L1T1: JSON.stringify(assignments) };
  if (grades) storage.bsd_cgpa_v1 = JSON.stringify({ grades });
  const h = boot({ storage, globals: { Date: clock(new Date(at).getTime()) } });
  const P = h.window.AssistantParser;
  const stored = () => ["events", "marks", "assignments"].map(name => h.localStorage.getItem("bsd_" + name + "_v1_L1T1"));
  const say = text => P.readOffline(text, "k", h.snapshot());
  const run = text => {
    const result = say(text);
    assert.ok(result.actions, text + " => " + JSON.stringify(result));
    return h.apply("L1T1", result.actions);
  };
  return { ...h, P, stored, say, run };
}
const ct = (course, n, date, extra) => ({ id: course + n, slotKey: course + "::ct::" + n, course, type: "ct", title: "CT " + n, date, time: "10:00", place: "ECE 101", ...extra });

test("delete removes exactly that test, and Undo restores the identical records", () => {
  for (const text of ["delete CT 2 of MATH 157", "cancel ct2 of math157", "remove my class test 2 of MATH 157", "can you delete math 157 ct 2?",
    "math 157 er ct 2 delete koro", "math 157 ct 2 bad dao"]) {
    const h = student({ events: [ct("MATH 157", 1, "2026-12-20"), ct("MATH 157", 2, "2026-12-27", { note: "kept as is" }), ct("EEE 101", 2, "2027-01-20")] });
    const before = h.stored();
    const update = h.run(text);
    assert.deepEqual(plain(h.snapshot().events.map(e => e.id)), ["MATH 1571", "EEE 1012"], text);
    assert.match(update.receipt[0], /^Deleted · MATH 157 · CT 2 · 2026-12-27/);
    update.undo();
    assert.deepEqual(h.stored(), before, text);
  }
});

test("a delete that matches nothing, or more than one record, changes nothing", () => {
  const h = student({ events: [ct("MATH 157", 1, "2026-12-20"), ct("MATH 157", 2, "2026-12-27"), ct("EEE 101", 2, "2027-01-20")],
    marks: [{ id: "m", course: "MATH 157", title: "CT 1", earned: 17, total: 20, date: "2026-12-20", slotKey: "MATH 157::ct::1" }] });
  assert.match(h.say("delete CT 3 of MATH 157").ask, /couldn.t find CT 3 in MATH 157/);
  assert.match(h.say("delete ct 1 of math 157 and ct 2").ask, /one thing at a time/);
  assert.match(h.say("delete all my marks").ask, /one thing at a time/);
  assert.match(h.say("delete").ask, /What should I delete/);
  h.say("never mind");
  const which = h.say("delete CT 2").ask;
  assert.match(which, /MATH 157 · CT 2[^]*EEE 101 · CT 2[^]*course/);
  assert.equal(JSON.parse(h.say("20 jan").actions[0].record).course, "EEE 101", "the answer picks one from the list");
  assert.match(h.say("delete CT 1 of MATH 157").ask, /the mark/);
  assert.equal(h.say("the mark").actions[0].field, "marks");
  h.say("delete CT 2");
  assert.match(h.say("never mind").answer, /nothing was changed/);
  assert.ok(!h.say("eee 101").actions, "a dropped delete is not picked up again");
  assert.equal(h.snapshot().events.length, 3);
});

test("deleting an assignment takes its date and mark with it, and Undo brings all of it back", () => {
  const slotKey = "EEE 101::asgn::a";
  const h = student({ assignments: [{ id: "a", course: "EEE 101", title: "Problem Set 2", date: "2026-12-30", earned: "8", total: "10", done: false }],
    events: [{ id: "e", slotKey, course: "EEE 101", type: "assignment", title: "Problem Set 2", date: "2026-12-30", time: "", place: "" }],
    marks: [{ id: "m", slotKey, course: "EEE 101", title: "Problem Set 2", earned: 8, total: 10, date: "2026-12-30" }] });
  const before = h.stored();
  assert.match(h.say("delete assignment 2 of eee 101").ask, /couldn.t find/, "Problem Set 2 is not called assignment 2");
  const update = h.run("delete EEE 101 assignment problem set 2");
  assert.deepEqual(h.stored(), ["[]", "[]", "[]"]);
  update.undo();
  assert.deepEqual(h.stored(), before);
});

test("a cancelled test is not a cancelled class, and moving a test does not move a class", () => {
  assert.equal(one("move eee 205 ct 1 to monday").type, "schedule_assessment");
  assert.ok(!read("cancel eee 205 ct 1").actions, "there is no such test, so nothing happens");
  assert.equal(one("cancel eee 205 class on sunday").type, "cancel_class");
  assert.match(read("delete eee 205 class").ask, /Routine page/);
});

test("remind me saves a dated reminder that shows without a course", () => {
  const h = student();
  const before = h.stored()[0];
  const update = h.run("remind me to buy a breadboard tomorrow");
  const [saved] = plain(h.snapshot().events);
  assert.deepEqual({ ...saved, id: "" }, { id: "", course: "Reminder", type: "assignment", title: "buy a breadboard", date: "2026-12-26", time: "", place: "" });
  assert.equal(update.receipt[0], "Saved reminder · buy a breadboard · 2026-12-26");
  assert.match(h.say("what's due tomorrow").answer, /buy a breadboard/);
  h.run("delete reminder buy a breadboard").undo();
  update.undo();
  assert.equal(h.stored()[0], before);
  const wants = [
    ["Remind me to call Tom tomorrow at 5pm.", "call Tom", "2026-12-26", "17:00"],
    ["remind me tomorrow that the project is due friday", "the project is due friday", "2026-12-26"],
    ["remind me to study for math 157 ct 2 on sunday morning", "study for math 157 ct 2", "2026-12-27"],
    ["remind me tonight at 9 to print the lab sheet", "print the lab sheet", "2026-12-25", "21:00"],
    ["remind me to buy milk, eggs and cancel my gym on 3 jan", "buy milk, eggs and cancel my gym", "2027-01-03"],
    ["amake kalke breadboard kinte mone koraiyo", "breadboard kinte", "2026-12-26"],
  ];
  for (const [text, title, date, start] of wants) {
    assert.deepEqual(plain(h.say(text).actions), [{ type: "add_reminder", title, date, ...(start && { start }) }], text);
  }
  assert.match(h.say("remind me to buy solder").ask, /Which day/);
  assert.equal(h.say("sunday").actions[0].date, "2026-12-27", "the day alone answers the question");
  assert.match(h.say("remind me to pay rent on 20 dec").ask, /has passed/);
  assert.match(h.say("remind me to run every monday").ask, /one day/);
});

test("tomorrow is right around midnight and the new year", () => {
  for (const [at, date] of [["2026-12-31T23:59:59", "2027-01-01"], ["2027-01-01T00:00:00", "2027-01-02"], ["2028-02-28T23:59", "2028-02-29"]]) {
    assert.equal(student({ at }).say("remind me to buy a breadboard tomorrow").actions[0].date, date, at);
  }
});

test("dates read as day and month, with the year only when it is not this year", () => {
  const show = (text, today = "2026-12-25") => N.readableDates(text, today);
  assert.equal(show("on 2026-12-27 at 10:00"), "on Sun, 27 Dec at 10:00");
  assert.equal(show("2027-01-03"), "Sun, 3 Jan 2027");
  assert.equal(show("2027-01-03", "2027-01-01"), "Sun, 3 Jan");
  assert.equal(show("2026-12-31", "2027-01-01"), "Thu, 31 Dec 2026");
  assert.equal(show("part 2026-13-45"), "part 2026-13-45");
  assert.match(read("what's due this week").answer, /Mon, 14 Dec/);
});

test("CGPA comes from the saved grades", () => {
  const none = student();
  for (const text of ["what is my cgpa", "whats my gpa?", "my gpa", "cgpa koto", "amar cgpa koto", "cgpa"]) {
    assert.match(none.say(text).answer, /No grades are saved yet.*Results page/, text);
  }
  const h = student({ grades: [{ sem: "L1T1", course: "EEE 101", grade: "A" }, { sem: "L1T1", course: "EEE 102", grade: "A+" },
    { sem: "L1T2", course: "EEE 105", grade: "B" }] });
  const all = h.window.CGPA.overall();
  assert.equal(h.say("what is my cgpa").answer,
    "Your CGPA is " + all.cgpa.toFixed(2) + ", from 2 terms and 7.5 credits.\nLatest term with grades: L-1 T-2, GPA 3.00.");
});

test("near misses are not answered as something else", () => {
  const h = student({ events: [ct("MATH 157", 2, "2026-12-27")] });
  for (const text of ["what is a CT", "remind me what a transformer is", "what is cgpa", "what cgpa do i need", "what is my mark in math 157 ct 2",
    "how do i delete ct 2 of math 157", "don't delete ct 2 of math 157", "should i cancel eee 101 class", "what is the weather tomorrow",
    "i will study ct 2 of math 157 tomorrow", "attended 3 of 5 classes in eee 101", "meet me at 5pm tomorrow near eee 101",
    "i cancelled my plan to study eee 101 tomorrow", "don't remind me to buy milk tomorrow", "help me solve this", "move the table"]) {
    assert.ok(h.say(text).unclear, text + " => " + JSON.stringify(h.say(text)));
  }
  assert.equal(h.say("when is ct 2 of math 157").answer, "MATH 157 CT 2 is on Sun, 27 Dec at 10:00.");
});
