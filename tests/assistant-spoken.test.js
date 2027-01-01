"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {boot, ROOT} = require("./harness");
const vm = require("node:vm");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");

const sat = "2027-01-09", sun = "2027-01-10", mon = "2027-01-11";
const energy = "EEE 205", lab = "EEE 206", circuits = "EEE 207", fields = "EEE 209", math = "MATH 357", mech = "ME 267";
const lesson = (id, course, day, start, end, date) => ({id, course, day, start, end, place: "ECE 101", date, extra: !!date});
const routine = [
  lesson("b", fields, 6, "10:00", "10:50"), lesson("a", energy, 6, "09:00", "09:50"),
  lesson("c", lab, 6, "14:00", "16:30"), lesson("d", circuits, 0, "09:00", "09:50"),
  lesson("e", math, 0, "11:00", "11:50"), lesson("f", energy, 1, "08:00", "08:50"),
  lesson("g", mech, 1, "10:00", "10:50"), lesson("h", mech, 6, "11:00", "11:50", "2027-03-06"),
  lesson("i", fields, 2, "12:00", "12:50"),
];
const changes = [
  {sem: "L2T2", id: "g", originalDate: mon, cancelled: true},
  {sem: "L2T2", id: "i", originalDate: "2027-01-12", date: "2027-03-07", start: "12:00", end: "12:50", place: "ECE 201"},
];
const plain = value => JSON.parse(JSON.stringify(value));
function student(at = "2027-01-08T12:00", entries = routine) {
  const time = new Date(at).getTime();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [time])); }
    static now() { return time; }
  }
  const h = boot({scripts: ["bsd-store.js", "planner-tools.js", "term-calendar.js", "sessional.js", "app.js",
    "cgpa.js", "planner-actions.js", "assistant-nlu.js", "assistant.js"], globals: {Date: Clock},
    storage: {bsd_active_sem_v1: "L2T2", bsd_routine_v1: JSON.stringify(entries),
      bsd_planner_tools_v1: JSON.stringify({changes})}});
  const say = (text, key = "chat") => plain(h.window.AssistantParser.readOffline(text, key, h.snapshot()));
  const run = text => h.apply("L2T2", say(text).actions);
  return {...h, say, run};
}
test("term answers skip a cancelled first class and keep the saved room", () => {
  const h = student("2026-12-27T12:00");
  h.run("cancel the first class on 2 January");
  const result = h.say("what is my first class after the break");
  assert.match(result.answer, /20 Mar.*EEE 205.*09:00.*ECE 101/);
  assert.match(h.say("when is my first period of the term").answer, /2 Jan.*EEE 209.*10:00/);
});
const cancel = (course = energy, originalDate = sat, originalStart = "09:00") =>
  ({type: "cancel_class", course, originalDate, originalStart});
const move = (date, start, end, source = cancel()) =>
  ({...source, type: "move_class", date, ...(start && {start, end})});
const extra = (course, start, end, date = sat) => ({type: "add_class", course, start, end, date, recurring: false, weekday: -1});
const mark = (course, earned = 17, total = 20, slotNumber = 1) =>
  ({type: "record_mark", course, earned, total, slotKind: "ct", slotNumber});
const ct = (course, slotNumber, date = sat) => ({type: "schedule_assessment", course, slotKind: "ct", slotNumber, date});
const assignment = (course, title, date = sat) => ({type: "add_assignment", course, title, date});
const second = cancel(fields, sat, "10:00"), last = cancel(lab, sat, "14:00"), sunday = cancel(circuits, sun);
const complaint = ["Can you cancel the first class on Saturday", "On Saturday the first period cancel it", "The first period of Saturday"];
const rows = [];
function expect(want, ...texts) {
  for (const text of texts) rows.push([text, Array.isArray(want) ? want : [want]]);
}
expect(cancel(), ...complaint.slice(0, 2),
  "cancel tomorrow's first class", "drop the first lecture on Saturday", "remove Saturday's first period from my routine",
  "skip the first class tomorrow", "get rid of the first slot on Saturday", "the first class tomorrow is called off",
  "tomorrow's first lecture isn't happening", "the first class tomorrow won't be held", "the first class tomorrow will not happen",
  "no EEE 205 class tomorrow", "we don't have conversion tomorrow", "we do not have the first class tomorrow",
  "teacher isn't coming for the first class tomorrow", "sir won't take the first class on Saturday",
  "the teacher is not taking the first class tomorrow", "teacher not coming for the first class tomorrow",
  "cancel the morning 9am class tomorrow", "cancel the 1st period tomorrow", "cancel my next class",
  "hey um could you please cancel the first class tomorrow for me.", "cancel the class at 9 on Saturday",
  "cancel the first theory class tomorrow", "cancel my next conversion class", "tomorrow's 205 class is off",
  ...["EE 205", "E E E 205", "E.E.E. 205", "triple E 205", "eee two oh five", "eee two zero five",
    "two oh five", "eee-205", "Triple-E205", "energy conversion", "conversion"].map(code => "cancel " + code + " class tomorrow"));
expect(second, "cancel the second class tomorrow", "cancel the 2nd period on Saturday", "cancel the last morning lecture tomorrow",
  "cancel the 10 a.m. class tomorrow", "cancel tomorrow's ten a m slot", "the second class tomorrow got cancelled");
expect(last, "cancel the last class tomorrow", "cancel the afternoon class on Saturday", "cancel the third period tomorrow",
  "there is no lab on Saturday", "no conversion lab tomorrow", "cancel my next lab", "cancel the 3rd slot on Saturday");
expect(sunday, "cancel electronics on Sunday", "cancel electronic circuits on Sunday", "no electronics class on Sunday");
expect(cancel(math, sun, "11:00"), ...["math", "math three fifty seven", "statistics", "stats", "probability and statistics"].map(c => "cancel " + c + " class on Sunday"));
expect(cancel(energy, mon, "08:00"), "cancel Monday's class", "the last class on Monday is cancelled", "drop my class on Monday");
expect([cancel(), second, last], "cancel all classes on Saturday", "no classes tomorrow", "cancel all lectures tomorrow");
expect(cancel(energy, "2027-02-06"), "cancel the first class on 6 February", "cancel the first class on 2027-02-06");
expect(cancel(mech, "2027-03-06", "11:00"), "cancel the extra class on March 6", "cancel the class on March 6", "cancel mechanical on 6 March");
expect(cancel(fields, "2027-03-07", "12:00"), "cancel the class on 7 March");
expect(move(sun), "move the first class on Saturday to Sunday", "shift tomorrow's first class to Sunday");
expect(move(sat, "10:00", "10:50"), "the first class tomorrow is moved from 9 to 10", "the first class tomorrow will be at ten instead", "tomorrow's 9 am class will be at 10 instead", "move the first class tomorrow to ten am",
  "the first class tomorrow got shifted to 10am", "push the first class tomorrow back to 10am");
expect(move(mon, undefined, undefined, sunday), "move electronics from sunday to monday", "EEE 207 class got moved from Sunday to Monday",
  "electronics class shifted from Sunday to Monday");
expect(move(sun, "15:00", "15:50"), "move the first class tomorrow to Sunday 3 pm", "reschedule the first period tomorrow to Sunday at three pm");
expect(move(sat, "15:30", "16:20"), "move my next class to three thirty pm");
expect(move(sat, "14:30", "15:20"), "move the first lecture tomorrow to half past two");
expect(move(sat, "15:45", "16:35"), "move tomorrow's first class to quarter to four");
expect(move(sat, "12:00", "12:50"), "move tomorrow's first class to noon");
expect(move(sat, "11:00", "11:50"), "move tomorrow's first class to eleven o'clock");
expect(extra(math, "10:00", "11:00"), "extra math class tomorrow from ten to eleven", "we have an extra stats class tomorrow from ten to eleven",
  "there will be an extra statistics class tomorrow 10 to 11", "add math tomorrow from 10 to 11", "tomorrow there is an extra math class from ten to eleven");
expect(extra(circuits, "09:00", "09:50"), "there will be an extra class for EEE 207 tomorrow from nine to nine fifty am", "extra electronics class tomorrow 9 to 9 50 am", "we have an extra electronics class tomorrow at nine am");
expect(extra(mech, "12:00", "12:50"), "mechanical makeup class tomorrow at noon", "add a mechanical class at noon tomorrow");
expect(extra(lab, "14:00", "16:30"), "extra conversion lab tomorrow at 2pm");
expect({type: "add_class", course: math, start: "10:00", end: "11:00", recurring: true, weekday: 1},
  "math class every Monday from ten to eleven", "add statistics every Monday from 10 to 11");
expect(mark(energy), "seventeen out of twenty in conversion ct one", "record 17/20 for conversion C T 1",
  "I got 17 out of 20 in eee two oh five ct one", "energy conversion class test number one 17/20");
expect(mark(math, 15), "15 in the first ct of math out of 20", "fifteen out of twenty in stats ct one",
  "math ct one 15 out of 20", "I got 15 in statistics ct one out of twenty", "out of 20 I got 15 in math ct one");
expect(mark(math), "I got seventeen in math ct one out of twenty");
expect(mark(math, 17.5), "I got seventeen and a half out of twenty in the first CT of math");
expect(mark(math, 9, 10), "I got 9 on ten in math CT 1", "math CT one 9 on ten", "nine on ten in the first ct of stats");
expect(mark(circuits, 16, 20, 2), "electronics c.t. two 16/20", "16/20 in electronics class test number two");
expect({type: "record_mark", course: lab, earned: 9, total: 10, slotKind: "lab", slotNumber: 1}, "9/10 in conversion lab test one");
expect(ct(math, 1), "our CT 1 of math has been scheduled for tomorrow", "math CT 1 has been moved to tomorrow", "we have math ct one tomorrow", "there is a statistics class test one tomorrow", "the first CT of math is tomorrow",
  "math CT one will be held tomorrow", "tomorrow is our first stats ct");
expect(ct(circuits, 2, sun), "electronics CT two is on Sunday", "schedule electronics c t 2 on Sunday");
expect({type: "schedule_assessment", course: mech, title: "Quiz 3", date: sun}, "mechanical quiz three on Sunday");
expect(assignment(math, "Solve Problems 1 and 2"), "add assignment for math Solve Problems 1 and 2 due tomorrow");
expect(assignment(math, "Assignment"), "our math assignment is due tomorrow", "math assignment has to be submitted by tomorrow");
expect(assignment(math, "Problem Set 3"), "math assignment Problem Set 3 due tomorrow", "we have a stats assignment Problem Set 3 due tomorrow",
  "assignment Problem Set 3 for math due tomorrow", "the math assignment Problem Set 3 is due tomorrow");
expect(assignment(energy, "Triple E two oh five"), 'conversion assignment "Triple E two oh five" due tomorrow', "conversion assignment Triple E two oh five due tomorrow");
expect(assignment(circuits, "Assignment"), "electronics assignment is due tomorrow", "we have an electronics assignment due tomorrow");
expect({type: "add_reminder", title: "call Tom", date: sat, start: "15:30"}, "remind me to call Tom tomorrow at three thirty pm");
expect({type: "add_reminder", title: "EEE two oh five", date: sat}, 'remind me to "EEE two oh five" tomorrow', "remind me to EEE two oh five tomorrow");
expect({type: "set_class_dates", start: "2027-01-02"}, "classes start on 2 January", "first class is on 2 January");

const safe = [
  "on Saturday has the first class been cancelled", "tomorrow is the first class cancelled",
  "tomorrow has the first class been moved to Sunday", "I won't be coming for the first class tomorrow",
  "I am not taking electronics on Sunday", "we do not have math CT 1 tomorrow", "there is no math assignment due tomorrow",
  "the first class on Saturday was cancelled", "I am not sure if the first class is cancelled tomorrow",
  "we don't have to cancel the first class tomorrow", "I do not have to move my next class to Monday",
  "tomorrow has sir cancelled the first class", "math CT 1 9/10 or 8/10", "move math CT 1 to 10",
  "did the teacher cancel the first class tomorrow", "did sir cancel EEE 205 tomorrow?", "has tomorrow's first class been moved to Sunday",
  "was the first class on Saturday cancelled", "who cancelled the first class tomorrow", "who moved the first class tomorrow to Monday?",
  "have they cancelled the first class on Saturday", "had they moved my first class tomorrow to Sunday", "is tomorrow's first class cancelled",
  "is the first class tomorrow called off?", "will they cancel tomorrow's first class", "does sir cancel the first class tomorrow",
  "do we cancel the first class tomorrow", "has the first class tomorrow been called off?", "were all classes tomorrow cancelled",
  "can you check if the first class tomorrow is cancelled", "can you tell me who cancelled the first class tomorrow",
  "can you confirm the first class tomorrow is cancelled", "is it true the first class tomorrow was moved", "why was my next class cancelled",
  "what if I cancel my next class", "do you know whether the first class tomorrow got moved", "don't cancel my next class",
  "I don't want to cancel the first class tomorrow", "not sure the first class tomorrow is cancelled", "do not move the first class tomorrow to Sunday",
  "should I cancel the first class tomorrow", "can I cancel my next class", "if I cancel the first class tomorrow", "maybe cancel my next class",
  "I missed the first class tomorrow", "the first class tomorrow was boring", "I skipped the first class on Saturday",
  "my first class tomorrow isn't cancelled", "the first class tomorrow won't be moved", "don't remove the first class tomorrow",
  "cancel the first CT", "cancel my plan tomorrow", "cancel the first class tomorrow unless it rains", "cancel my next class except math",
  "cancel EEE 999 class tomorrow", "cancel EE 357 class on Sunday", "cancel the first and second classes tomorrow",
  "cancel all classes", "cancel it", "move that to Monday 3pm", "cancel my last class", "cancel the first class yesterday",
  "cancel the first class tomorrow or Sunday", "cancel the first class tomorrow before lunch", "did I get 17/20 in math ct 1",
  "should I record 17/20 in math ct 1", "did I add math assignment due tomorrow", "are classes starting on 2 January?",
  "can I move the first class tomorrow to Sunday", "is there no lab tomorrow", "did you remove the break", "no idea",
];
const answers = [
  [complaint[2], /EEE 205 09:00/], ["what's my first class on Saturday", /EEE 205 09:00/],
  ["when does my last class end tomorrow", /16:30/], ["how many classes do I have on Monday", /1 class/],
  ["am I free at 11 on Sunday", /MATH 357/], ["do I have class tomorrow", /EEE 205/],
  ["where is my next class", /ECE 101/], ["what room is my 205 class in", /ECE 101/],
  ["when is the next lab", /EEE 206/], ["when is EEE 207 class", /09:00/],
  ["what time do I finish on Sunday", /11:50/], ["what do I have on Saturday", /EEE 209/],
  ["what is my cgpa", /grades/], ["what's due tomorrow", /Nothing due/],
  ["cancel the class on Wednesday", /no classes.*nothing was changed/i], ["move the class on Wednesday to Friday", /no classes.*nothing was changed/i],
  ["cancel the first class on 13 March", /no classes.*nothing was changed/i],
  ["move the 9am class tomorrow", /where.*move/i], ["cancel mechanical class on Monday", /already cancelled/i],
  ["EEE 207 class on Sunday got moved", /move.*EEE 207/i], ["cancel the fourth class tomorrow", /3 classes/],
];
const h = student();
for (const [text, want] of rows) test(text, () => assert.deepEqual(h.say(text, text).actions, want));
for (const text of safe) test("no edit: " + text, () => assert.ok(!h.say(text, text).actions));
for (const [text, pattern] of answers) test(text, () => {
  const r = h.say(text, text);
  assert.ok(!r.actions);
  assert.match(r.ask || r.answer, pattern);
});
test("request coverage", () => {
  assert.ok(new Set([...rows, ...answers].map(([text]) => text).concat(safe)).size >= 150);
  assert.ok(new Set(safe).size >= 40);
});

test("the three dictated messages cancel exactly one class", () => {
  const chat = student();
  assert.match(chat.run(complaint[0]).receipt[0], /Cancelled class/);
  for (const text of [complaint[1], complaint[0], complaint[2]]) {
    const result = chat.say(text);
    assert.ok(!result.actions);
    if (text !== complaint[2]) assert.match(result.answer || result.ask, /already cancelled/i);
  }
  const saved = JSON.parse(chat.localStorage.getItem("bsd_planner_tools_v1")).changes;
  assert.deepEqual(saved.filter(c => c.originalDate === sat), [{sem: "L2T2", id: "a", originalDate: sat, cancelled: true}]);
});
test("finished classes count in today's order and never change", () => {
  const chat = student("2027-01-09T09:55");
  assert.match(chat.say("cancel the first class today").ask, /finished/);
  assert.deepEqual(chat.say("cancel the second class today").actions, [second]);
  assert.match(chat.say("cancel yesterday's class").ask, /passed/);
});
test("the action limit rejects a whole busy day", () => {
  const chat = student(undefined, [...routine, ...[11, 12, 13, 17].map(n => lesson(String(n), math, 6, n + ":00", n + ":50"))]);
  assert.match(chat.say("cancel all classes tomorrow").ask, /six/);
});
test("questions and changes keep only the relevant classes in focus", () => {
  const {say} = student();
  say("what do I have tomorrow");
  assert.equal(say("cancel it").options.length, 3);
  assert.deepEqual(say("the second one").actions, [second]);
  say("what is my next class");
  assert.deepEqual(say("move that to Monday 3pm").actions, [move(mon, "15:00", "15:50")]);
  assert.deepEqual(say("actually make it 4pm").actions, [move(mon, "16:00", "16:50", cancel(energy, mon, "15:00"))]);
  assert.match(say("what about Sunday?").answer, /MATH 357/);
  assert.match(say("and tomorrow?").answer, /EEE 209/);
  assert.deepEqual(say("cancel the second").actions, [second]);
  say("where is my next class");
  assert.deepEqual(say("push it back to 11am").actions, [move(sat, "11:00", "11:50")]);
});
test("naming the offered day again still picks from the offered classes", () => {
  const {say} = student();
  say("cancel a class on Saturday");
  assert.equal(say("the first period of Sunday").actions, undefined);
  say("cancel a class on Saturday");
  assert.deepEqual(say("The first period of Saturday").actions, [cancel()]);
});

test("a destination completes a move, while a complete new request replaces it", () => {
  const {say} = student();
  assert.match(say("move the first class on Saturday").ask, /where/i);
  assert.deepEqual(say("Sunday 3 pm").actions, [move(sun, "15:00", "15:50")]);
  say("move the first class on Saturday");
  assert.deepEqual(say("record 17/20 in math CT 1").actions, [mark(math)]);
  assert.match(say("cancel a class").ask, /day/i);
  assert.equal(say("on Saturday").options.length, 3);
  assert.deepEqual(say("the first one").actions, [cancel()]);
  say("cancel a class tomorrow");
  assert.match(say("never mind").answer, /nothing was changed/i);
  assert.ok(!say("the second one").actions);
});
test("typed answers resolve course, time, ordinal and type", () => {
  const {say} = student();
  for (const [reply, want] of [["the second one", second], ["209", second], ["EEE 209", second], ["the 10am one", second],
    ["the lab", last], ["last one", last], ["conversion", cancel()], ["energy conversion lab", last]]) {
    assert.equal(say("cancel a class on Saturday", reply).options.length, 3);
    assert.deepEqual(say(reply, reply).actions, [want], reply);
  }
  for (const [reply, want] of [["math", math], ["statistics", math], ["stats", math], ["electronics", circuits], ["mechanical", mech], ["conversion", energy]]) {
    const result = say("17/20 in CT one", reply);
    assert.ok(result.options.every(o => o.actions[0].slotKind === "ct" && o.actions[0].course !== lab));
    assert.deepEqual(say(reply, reply).actions, [mark(want)], reply);
  }
  assert.equal(say("lab test two on Sunday").options.length, 3);
  assert.equal(say("assignment Read chapter 4 due Monday").options.length, 8);
  for (const text of safe.slice(0, 25)) {
    say("cancel a class tomorrow", text);
    assert.ok(!say(text, text).actions, text);
  }
});
test("course ambiguity offers eligible courses, even when just one can take a test", () => {
  const ctx = {courses: [{code: "MATH 101", name: "Applied Statistics", ctCount: 1},
    {code: "MATH 201", name: "Statistics Methods", ctCount: 2}], today: sat, now: "08:00"};
  const read = text => plain(h.window.AssistantNLU.understand(text, ctx));
  assert.deepEqual(read("stats ct 1 on Sunday").options.map(o => o.actions[0]), ctx.courses.map(c => ct(c.code, 1, sun)));
  assert.deepEqual(read("17/20 in ct two").options.map(o => o.actions[0]), [mark("MATH 201", 17, 20, 2)]);
});
test("a saved date can be found and deleted by subject", () => {
  const chat = student();
  chat.run("math CT one on Sunday");
  const event = chat.snapshot().events[0];
  assert.match(chat.say("what do I have on Sunday").answer, /CT 1/);
  assert.deepEqual(chat.say("delete statistics CT one").actions, [{type: "delete_record", field: "events", record: JSON.stringify(event)}]);
});

function ui() {
  const chat = student();
  const elements = new Map(), events = {}, writes = [];
  const node = (tag = "div") => {
    let _text = "";
    const el = {
      tag, localName: tag.toLowerCase(), tagName: tag.toUpperCase(), parentNode: null,
      children: [], handlers: {}, classList: {toggle() {}}, className: "",
      get lastChild() { return this.children[this.children.length - 1] ?? null; },
      get textContent() {
        if (!this.children.length) return _text;
        return (_text ? [_text] : []).concat(this.children.map(c => typeof c === "string" ? c : c.nodeType === 3 ? c.data : c.textContent)).join("");
      },
      set textContent(val) { _text = String(val ?? ""); this.children = []; },
      setAttribute(k, v) {
        const s = String(v);
        if (k === "class") this.className = s;
        else if (k === "disabled") this.disabled = true;
        else if (k === "hidden") this.hidden = true;
        else this[k] = s;
      },
      removeAttribute(k) {
        if (k === "class") this.className = "";
        else if (k === "disabled") this.disabled = false;
        else if (k === "hidden") this.hidden = false;
        else delete this[k];
      },
      append(...items) {
        for (const item of items) if (item && typeof item === "object") item.parentNode = this;
        this.children.push(...items);
      },
      prepend(...items) {
        for (const item of items) if (item && typeof item === "object") item.parentNode = this;
        this.children.unshift(...items);
      },
      replaceChildren(...items) { _text = ""; this.children = []; this.append(...items); },
      replaceWith(next) {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx < 0) return;
        if (next && typeof next === "object") next.parentNode = this.parentNode;
        this.parentNode.children[idx] = next;
        this.parentNode = null;
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
      addEventListener(type, fn) { this.handlers[type] = fn; (this._listeners ||= {})[type] ||= []; this._listeners[type].push(fn); },
      emit(type, ev = {}) {
        const path = [];
        for (let cur = this; cur; cur = cur.parentNode) path.push(cur);
        const base = { type, target: this, preventDefault() {}, composedPath: () => path, ...ev };
        for (const cur of path) {
          const event = { ...base, currentTarget: cur };
          for (const fn of cur._listeners?.[event.type] || []) fn(event);
        }
      },
      click() { this.emit("click", { preventDefault() {} }); },
    };
    return el;
  };
  const makeText = text => ({
    nodeType: 3, data: String(text), parentNode: null,
    replaceWith(next) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx < 0) return;
      if (next && typeof next === "object") next.parentNode = this.parentNode;
      this.parentNode.children[idx] = next;
      this.parentNode = null;
    },
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    },
  });
  const document = {
    createElement: node, createTextNode: makeText, addEventListener(type, fn) { events[type] = fn; },
    getElementById(id) { if (!elements.has(id)) elements.set(id, node()); return elements.get(id); },
  };
  const get = id => document.getElementById("assistant-" + id);
  const window = {PlannerBlood: chat.window.PlannerBlood, PlannerTools: chat.window.PlannerTools, TermCalendar: chat.window.TermCalendar, AssistantNLU: chat.window.AssistantNLU};
  const ctx = {document, window};
  vm.runInNewContext(readFileSync(join(ROOT, "scripts", "planner-view.js"), "utf8"), ctx);
  vm.runInNewContext(readFileSync(join(ROOT, "scripts", "assistant.js"), "utf8"), ctx);
  const refresh = () => events["planner:assistant-data"]({detail: {snapshot: chat.snapshot,
    apply(sem, actions) { writes.push(plain(actions)); return chat.apply(sem, actions); }}});
  refresh();
  const all = el => (!el || typeof el === "string" || el.nodeType === 3) ? [] : [el, ...el.children.flatMap(all)];
  const transcript = () => all(get("transcript"));
  return {get, writes, chat, transcript,
    buttons: () => transcript().filter(el => el.className === "planner-button"),
    ask(text) { get("prompt").value = text; get("form").handlers.submit({preventDefault() {}}); },
    switchTo(sem) { chat.window.__BSD_ROUTINE_HOOK__.switchSemester(sem); refresh(); }};
}

test("button text names the course, time and room for screen readers, tap and Undo use real edits", () => {
  const u = ui();
  u.ask("cancel a class tomorrow");
  const [button] = u.buttons();
  assert.equal(button.tag, "button");
  assert.equal(button.type, "button");
  assert.equal(button.textContent, "EEE 205 · 09:00–09:50 · ECE 101");
  assert.ok(u.transcript().some(el => el.tag === "p" && /Which class/.test(el.textContent)));
  button.click();
  button.click();
  assert.deepEqual(u.writes, [[cancel()]]);
  assert.equal(u.buttons().length, 0);
  assert.ok(u.transcript().some(el => /Cancelled class/.test(el.textContent)));
  u.transcript().find(el => el.textContent === "Undo").click();
  assert.equal(u.chat.say("cancel a class tomorrow").options.length, 3);
  assert.equal(u.transcript().some(el => el.textContent === "Undo"), false);
});
test("a tap after the routine changed shows the planner's message", () => {
  const u = ui();
  u.ask("cancel a class tomorrow");
  u.chat.run("cancel the first class tomorrow");
  u.buttons()[0].click();
  assert.match(u.get("feedback").textContent, /couldn't find a matching EEE 205 class.*Routine/);
  assert.equal(u.buttons().length, 0);
});
test("a newer message, New chat and semester changes invalidate old buttons and focus", () => {
  const u = ui();
  for (const clear of [() => u.ask("never mind"), () => u.get("clear").click(), () => { u.switchTo("L3T1"); u.switchTo("L2T2"); }]) {
    u.ask("17/20 in CT 1");
    const stale = u.buttons()[0];
    assert.match(stale.textContent, /EEE 205 · Energy Conversion/);
    clear();
    assert.equal(u.buttons().length, 0);
    stale.click();
    assert.equal(u.writes.length, 0);
  }
  u.ask("when is my next class");
  u.get("clear").click();
  u.ask("cancel it");
  u.ask("when is my next class");
  u.switchTo("L3T1");
  u.switchTo("L2T2");
  u.ask("cancel it");
  assert.equal(u.writes.length, 0);
});
