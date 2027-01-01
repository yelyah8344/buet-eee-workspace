// Class dates: weekly classes only between the first and last day of a term, and not in its break.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness.js");

const KEY = "bsd_term_calendar_v1";
const SCRIPTS = ["bsd-store.js", "planner-tools.js", "term-calendar.js", "planner-week.js", "sessional.js", "app.js", "cgpa.js", "calendar-sync.js",
  "planner-actions.js", "assistant-nlu.js", "assistant.js"];
const clock = at => class extends Date {
  constructor(...args) { if (args.length) super(...args); else super(at); }
  static now() { return at; }
};
const weekly = { id: "a", course: "EEE 205", day: 6, start: "09:00", end: "09:50", place: "" }; // Saturday
const extra = { id: "x", course: "EEE 205", day: 6, date: "2027-03-06", start: "11:00", end: "11:50", place: "", extra: true };

function student({ sem = "L2T2", at = "2026-12-27T12:00", dates, routine = [weekly, extra], changes = [] } = {}) {
  const storage = { bsd_active_sem_v1: sem, ["bsd_routine_v1" + (sem === "L2T2" ? "" : "_" + sem)]: JSON.stringify(routine),
    bsd_planner_tools_v1: JSON.stringify({ changes: changes.map(change => ({ sem, id: "a", ...change })) }) };
  if (dates) storage[KEY] = JSON.stringify({ [sem]: dates });
  const h = boot({ scripts: SCRIPTS, storage, globals: { Date: clock(new Date(at).getTime()) } });
  const P = h.window.AssistantParser, calendar = h.window.TermCalendar;
  const say = text => JSON.parse(JSON.stringify(P.readOffline(text, "k", h.snapshot())));
  const run = text => {
    const result = say(text);
    assert.ok(result.actions, text + " => " + JSON.stringify(result));
    return h.apply(sem, result.actions);
  };
  const dated = () => JSON.parse(JSON.stringify(calendar.classDates(sem)));
  const on = date => [...h.window.PlannerTools.occurrenceList(h.snapshot().routine, sem, date)].map(item => item.id);
  return { ...h, calendar, say, run, dated, on };
}
const NOTICE = { start: "2027-01-02", end: "2027-04-30", breakStart: "2027-02-27", breakEnd: "2027-03-19" };

test("L-2 T-2 starts with the notice dates: no weekly class before, after or in the break, but extra and moved ones stay", () => {
  const h = student({ changes: [{ originalDate: "2027-02-20", date: "2027-03-02", start: "10:00", end: "10:50", place: "" }] });
  assert.deepEqual(h.dated(), NOTICE);
  assert.deepEqual(["2026-12-26", "2027-01-02", "2027-02-20", "2027-02-27", "2027-03-02", "2027-03-06", "2027-03-20", "2027-04-24", "2027-05-01"].map(h.on),
    [[], ["a"], [], [], ["a"], ["x"], ["a"], ["a"], []]);
  assert.equal(h.window.PlannerTools.assistantContext(h.snapshot()).nextClass.date, "2027-01-02");
  assert.match(h.say("when is my next class?").answer, /2027|2 Jan|2027-01-02/);
});

test("every term follows the same BUET dates until the student changes them", () => {
  for (const sem of ["L1T1", "L1T2", "L2T1", "L2T2", "L3T1", "L3T2", "L4T1", "L4T2"]) {
    const h = student({ sem });
    assert.deepEqual(h.dated(), NOTICE, sem);
    assert.deepEqual(["2026-12-26", "2027-01-02", "2027-02-27", "2027-03-20", "2027-05-01"].map(h.on), [[], ["a"], [], ["a"], []], sem);
    assert.equal(h.calendar.weekNote(sem, "2027-01-02"), "Class week 1 (tentative)");
    assert.equal(h.calendar.summary(sem, "2027-01-02")[0].title, "Class week 1");
  }
  // Dates a student saved earlier, even for another year, still win.
  assert.deepEqual(student({ sem: "L2T1", dates: { classes: ["2026-06-20", "2026-10-02"] } }).dated(), { start: "2026-06-20", end: "2026-10-02" });
});

test("dates can be set for any term, with or without a break, and bad ones are refused", () => {
  const { calendar } = student({ sem: "L3T1" });
  const set = (change, all = {}, sem = "L3T1") => calendar.withClassDates(all, sem, change);
  const read = (all, sem = "L3T1") => JSON.parse(JSON.stringify(calendar.classDates(sem, all)));
  const plainTerm = set({ start: "2027-07-10", end: "2027-10-22" });
  assert.deepEqual(read(plainTerm), { start: "2027-07-10", end: "2027-10-22" });
  const broken = set({ breakStart: "2027-08-01", breakEnd: "2027-08-14" }, plainTerm);
  assert.deepEqual(read(broken), { start: "2027-07-10", end: "2027-10-22", breakStart: "2027-08-01", breakEnd: "2027-08-14" });
  assert.deepEqual(read(set({ noBreak: true }, broken)), read(plainTerm));
  assert.deepEqual(read(set({ clear: true }, broken)), NOTICE);
  assert.deepEqual(read(set({ noBreak: true }, {}, "L2T2"), "L2T2"), { start: NOTICE.start, end: NOTICE.end });
  assert.deepEqual(JSON.parse(JSON.stringify(set({ ...NOTICE }, {}, "L2T2"))), {}, "the notice dates are not stored");
  for (const [change, message] of [[{ start: "2027-07-10" }, /before the first/], [{ start: "2027-07-10", end: "2027-07-01" }, /before the first/],
    [{ start: "2027-07-10", end: "2029-07-01" }, /year/], [{ start: "2027-07-10", end: "2027-10-22", breakStart: "2027-08-01" }, /break/],
    [{ start: "2027-07-10", end: "2027-10-22", breakStart: "2027-07-01", breakEnd: "2027-07-20" }, /between/]]) assert.throws(() => set(change), message);
});

test("week notes count the student's own dates", () => {
  const { calendar } = student({ sem: "L3T1", dates: { classes1: ["2027-07-10", "2027-07-30"], break: ["2027-07-31", "2027-08-13"], classes2: ["2027-08-14", "2027-10-22"] } });
  assert.match(calendar.weekNote("L3T1", "2027-07-10"), /^Class week 1\b/);
  assert.match(calendar.weekNote("L3T1", "2027-08-07"), /^Break\b/);
  assert.match(calendar.weekNote("L3T1", "2027-08-14"), /^Class week 4\b/);
});

test("the Assistant sets class dates from plain words, and Undo puts the old ones back", () => {
  const both = NOTICE, pause = {}; // a break that is not mentioned stays
  for (const [text, want] of [
    ["classes start on 2 January and end on 30 April", both],
    ["Classes start on 2 january. They end on 30 april.", both],
    ["my classes will run from 2 jan to 30 apr", both],
    ["set the class dates to 2 jan - 30 april", both],
    ["classes start 02/01/2027 and end 30/04/2027", both],
    ["first day of classes is 2 jan and the last day is april 30", both],
    ["clases strat on 2 jan and end on 30 april", both],
    ["classes start on 2 january, end on 30 april, with a break from 27 feb to 19 march", { ...both, ...pause }],
    ["classes start 2 jan and end 30 april, break starts 27 feb and classes resume on 20 march", { ...both, ...pause }],
    ["classes are from 2 jan to 30 april with no break", { start: NOTICE.start, end: NOTICE.end }],
  ]) {
    const h = student({ sem: "L3T1" });
    h.run(text);
    assert.deepEqual(h.dated(), want, text);
  }
  for (const [text, want] of [
    ["classes start on 9 january", { ...NOTICE, start: "2027-01-09" }],
    ["change the end date of classes to 7 may", { ...NOTICE, end: "2027-05-07" }],
    ["can you move the start of classes to 4 january?", { ...NOTICE, start: "2027-01-04" }],
    ["the ramadan break ends on 21 march", { ...NOTICE, breakEnd: "2027-03-21" }],
    ["remove the break", { start: NOTICE.start, end: NOTICE.end }],
    ["there is no break", { start: NOTICE.start, end: NOTICE.end }],
  ]) {
    const h = student();
    const update = h.run(text);
    assert.deepEqual(h.dated(), want, text);
    assert.match(update.receipt[0], /^Class dates/);
    update.undo();
    assert.deepEqual(h.dated(), NOTICE, "undo: " + text);
    assert.equal(h.localStorage.getItem(KEY), null);
  }
  const h = student({ sem: "L3T1", dates: { classes: ["2027-01-02", "2027-04-30"] } });
  h.run("clear the class dates");
  assert.deepEqual(h.dated(), NOTICE);
});

test("a missing date is asked for, and the answer finishes the change", () => {
  const h = student({ sem: "L3T1", dates: { classes: ["2027-01-02", "2027-04-30"] } });
  assert.deepEqual(h.dated(), { start: "2027-01-02", end: "2027-04-30" });
  assert.match(h.say("there is a break from 27 feb").ask, /When does the break end/);
  h.run("19 march");
  assert.deepEqual(h.dated(), NOTICE);
  assert.match(h.say("the semester ends on 23 june").ask, /exams/);
});

test("questions about the dates are answered, and other requests are left alone", () => {
  assert.match(student().say("when do classes start?").answer, /2027-01-02 to 2027-04-30, with a break/);
  assert.match(student({ sem: "L3T1" }).say("when do classes end?").answer, /2027-04-30/);
  const h = student();
  for (const text of ["cancel tomorrow's 205 class", "add a class for 205 on sunday at 11", "term finals start on 29 may", "remove classes",
    "eee 205 class starts at 10 tomorrow", "course registration starts on 2 january", "classes do not start on 2 january",
    "classes every monday from 10 to 11", "remind me that classes start on 2 january"]) {
    const result = h.say(text);
    assert.ok(!result.actions?.some(action => action.type === "set_class_dates"), text + " => " + JSON.stringify(result));
  }
});

test("Google Calendar gets the class dates and skips the break", () => {
  const { window } = student();
  const event = window.CalendarSync.googleEventsForActiveTerm().find(item => /-routine-/.test(item.uid));
  assert.match(event.start.dateTime, /^2027-01-02T09:00/);
  assert.match(event.recurrence[0], /UNTIL=20270430/);
  assert.deepEqual([...event.recurrence.slice(1)].map(line => line.match(/:(\d{8})T/)[1]), ["20270227", "20270306", "20270313"]);
});

test("Blood date arithmetic handles century leap rules and Saturday boundaries", () => {
  const tools = student().window.PlannerTools;
  assert.equal(tools.shiftDate("2000-03-01", -1), "2000-02-29");
  assert.equal(tools.shiftDate("2100-02-28", 1), "2100-03-01");
  assert.equal(tools.weekStart("2027-01-01"), "2026-12-26");
  assert.equal(tools.weekStart("2027-01-02"), "2027-01-02");
});

test("a moved class retains source metadata, equal start order and original day checks", () => {
  const tools = student().window.PlannerTools;
  const source = [{ ...weekly, id: "base" }, { ...weekly, id: "other", day: 0, detail: { room: "Lab" } }];
  const move = { sem: "L2T2", id: "other", originalDate: "2027-01-03", date: "2027-01-02", start: "09:00" };
  const changes = [{ ...move, sem: "L1T1" }, move, { ...move, originalDate: "2027-01-04" }];
  const on = date => tools.occurrenceList(source, "L2T2", date, changes);
  const rows = on("2027-01-02");
  assert.deepEqual([...rows.map(r => r.id)], ["base", "other"]);
  assert.equal(rows[1].detail, source[1].detail);
  assert.equal(rows[1].day, 6);
  assert.equal(rows[1].moved, true);
  assert.equal(on("2027-01-03").length, 0);
});

test("assistant horizon reports unsliced counts and respects the exact class start", () => {
  const routine = Array.from({ length: 31 }, (_, i) => ({ ...weekly, id: String(i), course: "EEE 205" }));
  const events = Array.from({ length: 18 }, (_, i) => ({ date: "2027-01-03", type: "exam", title: String(i) }));
  const query = at => {
    const h = student({ routine, at });
    return h.window.PlannerTools.assistantContext({ ...h.snapshot(), events });
  };
  const start = query("2027-01-02T09:00:00");
  assert.equal(start.nextClass.date, "2027-01-02");
  assert.equal(start.classCount, 62);
  assert.equal(start.classes.length, 55);
  assert.equal(start.deadlineCount, 18);
  assert.equal(start.deadlines.length, 15);
  assert.equal(query("2027-01-02T09:00:00.001").nextClass.date, "2027-01-09");
});

test("labs shared by two groups alternate, and the break does not change whose turn it is", () => {
  const lab = (id, day, weeks) => ({ id, course: "EEE 208", day, start: "14:30", end: "17:00", place: "", weeks });
  // B1 in a routine with EEE 208 (H) as B2/B1 on Saturday and EEE 208 (S) as B1/B2 on Wednesday.
  const routine = [lab("h", 6, 2), lab("s", 3, 1), lab("all", 6, 0)];
  const s = student({ routine });
  const dates = (first, count) => Array.from({ length: count }, (_, i) => s.window.PlannerTools.shiftDate(first, i * 7));
  const kept = (id, days) => days.filter(day => s.on(day).includes(id));
  // Saturdays 1 to 8 end on February 20. Number 9 is March 20, after the break.
  assert.deepEqual(kept("h", dates("2027-01-02", 18)),
    ["2027-01-09", "2027-01-23", "2027-02-06", "2027-02-20", "2027-03-27", "2027-04-10", "2027-04-24"]);
  assert.deepEqual(kept("s", dates("2027-01-06", 12)),
    ["2027-01-06", "2027-01-20", "2027-02-03", "2027-02-17", "2027-03-24"]);
  assert.equal(kept("all", dates("2027-01-02", 18)).length, 14);
  // The exported calendar skips the same days.
  const [event] = JSON.parse(JSON.stringify(s.window.CalendarSync.buildGoogleEvents({ sem: "L2T2", routine: [routine[0]], changes: [], events: [],
    classDates: s.window.TermCalendar.classDates("L2T2") })));
  const gone = event.recurrence.slice(1).map(line => line.match(/:(\d{8})T/)[1]);
  assert.deepEqual(gone, dates("2027-01-02", 17).filter(day => !s.on(day).includes("h")).map(day => day.replaceAll("-", "")));
  const other = student({ sem: "L4T1", routine });
  assert.ok(!other.on("2027-01-02").includes("h") && other.on("2027-01-09").includes("h"));
});

test("each section has exactly one of the hardware or software lab in every week, in either order", () => {
  // Section B: hardware on Saturday as B2/B1, software on Wednesday as B1/B2. Section C: C2/C1 and C1/C2 the other way round.
  const pair = (hw, sw) => [
    { id: "h", course: "EEE 208", day: 6, start: "14:30", end: "17:00", place: "", weeks: hw },
    { id: "s", course: "EEE 208", day: 3, start: "14:30", end: "17:00", place: "", weeks: sw },
  ];
  const weekStarts = ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30", "2027-02-06", "2027-02-13", "2027-02-20", "2027-03-20", "2027-03-27"];
  const counts = (routine, sem) => weekStarts.map(sat => {
    const s = student({ sem, routine });
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => s.window.PlannerTools.shiftDate(sat, i));
    return days.flatMap(day => s.on(day)).filter(id => id === "h" || id === "s").length;
  });
  for (const [routine, label] of [[pair(2, 1), "B2/B1 hardware, B1/B2 software"], [pair(1, 2), "B1/B2 hardware, B2/B1 software"]]) {
    for (const sem of ["L2T2", "L3T1"]) assert.deepEqual(counts(routine, sem), weekStarts.map(() => 1), label + " " + sem);
  }
});
