// Tentative term dates: what each day shows, week numbers across the break, and the student's corrections.
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { boot } = require("./harness.js");

const KEY = "bsd_term_calendar_v1";
const load = (storage = {}, scripts = ["bsd-store.js", "planner-tools.js", "term-calendar.js"], globals) => boot({ scripts, storage, globals }).window;
const plain = value => JSON.parse(JSON.stringify(value));
const { TermCalendar } = load();
const shown = (day, calendar = TermCalendar) => plain(calendar.summary("L2T2", day)).map(row => row.title + " | " + row.tag);
const note = (saturday, calendar = TermCalendar) => calendar.weekNote("L2T2", saturday);
const corrected = rows => load({ [KEY]: JSON.stringify({ L2T2: rows }) }).TermCalendar;

test("each part of the term shows what is on, what is next and the nearest deadline", () => {
  assert.deepEqual(shown("2026-12-25"), ["Next: Classes | In 8 days", "Deadline: Course registration | 21 days left"]);
  assert.deepEqual(shown("2027-01-02"), ["Class week 1 | 55 days left", "Next: Ramadan and Eid-ul-Fitr break | In 56 days", "Deadline: Course registration | 13 days left"]);
  assert.equal(shown("2027-01-15")[2], "Deadline: Course registration | Last day");
  assert.equal(shown("2027-01-16")[2], "Deadline: Registration with a late fee | 6 days left");
  assert.equal(shown("2027-01-24")[2], "Deadline: Add or drop courses | Last day");
  assert.equal(shown("2027-01-25").length, 2);
  assert.deepEqual(shown("2027-02-26"), ["Class week 8 | Last day", "Next: Ramadan and Eid-ul-Fitr break | Tomorrow"]);
  assert.deepEqual(shown("2027-02-28"), ["Ramadan and Eid-ul-Fitr break | 19 days left", "Next: Classes after the break | In 20 days"]);
  assert.equal(shown("2027-03-20")[0], "Class week 9 | 41 days left");
  assert.deepEqual(shown("2027-05-10"), ["Preparatory leave and Eid-ul-Adha | 18 days left", "Next: Term finals | In 19 days"]);
  assert.deepEqual(shown("2027-06-23"), ["Term finals | Last day", "Next term begins | In 17 days"]);
  assert.deepEqual(shown("2027-06-24"), ["Next term begins | In 16 days"]);
  assert.deepEqual(shown("2027-07-10"), ["Next term begins | Today"]);
  assert.deepEqual(shown("2027-08-01"), ["This term is over | "]);
});

test("weeks are counted across the break, and break weeks are not class weeks", () => {
  assert.match(note("2026-12-26"), /^Classes start .*\(tentative\)$/);
  assert.equal(note("2027-01-02"), "Class week 1 (tentative)");
  assert.equal(note("2027-02-20"), "Class week 8 (tentative)");
  assert.equal(note("2027-02-27"), "Break (tentative)");
  assert.equal(note("2027-03-13"), "Break (tentative)");
  assert.equal(note("2027-03-20"), "Class week 9 (tentative)");
  assert.equal(note("2027-04-24"), "Class week 14 (tentative)");
  assert.equal(note("2027-05-01"), "Preparatory leave (tentative)");
  assert.equal(note("2027-06-19"), "Term finals (tentative)");
  assert.equal(note("2027-06-26"), "Term finished (tentative)");
});

test("a corrected break in the middle of a week shows both and keeps the count", () => {
  const calendar = corrected({ classes1: ["2027-01-02", "2027-02-22"], break: ["2027-02-23", "2027-03-15"], classes2: ["2027-03-16", "2027-04-30"] });
  assert.equal(note("2027-02-20", calendar), "Class week 8, Break (tentative)");
  assert.equal(note("2027-02-27", calendar), "Break (tentative)");
  assert.equal(note("2027-03-13", calendar), "Class week 9, Break (tentative)");
});

test("terms without known dates show nothing", () => {
  for (const sem of ["L2T1", "L3T1", "", undefined]) {
    assert.deepEqual(plain(TermCalendar.summary(sem, "2027-01-02")), []);
    assert.equal(TermCalendar.weekNote(sem, "2027-01-02"), "");
  }
});

test("damaged saved values fall back to the original dates, and good ones beside them are kept", () => {
  const original = plain(TermCalendar.rowsFor("L2T2"));
  for (const raw of ["{broken", "null", "[]", "7", '{"L2T2":null}', '{"L2T2":[1]}', '{"L2T2":{"classes1":"x"}}',
    '{"L2T2":{"classes1":["2027-02-30","2027-03-01"]}}', '{"L2T2":{"classes1":["2027-03-01","2027-02-01"]}}',
    '{"L2T2":{"classes1":["1027-01-02","2027-02-26"]}}', '{"L2T2":{"next":["2027-07-10","2027-07-12"]}}']) {
    assert.deepEqual(plain(load({ [KEY]: raw }).TermCalendar.rowsFor("L2T2")), original, raw);
  }
  const rows = corrected({ classes1: null, finals: ["2027-06-01", "2027-06-25"] }).rowsFor("L2T2");
  assert.equal(rows.find(row => row.id === "finals").end, "2027-06-25");
  assert.equal(rows.find(row => row.id === "classes1").end, "2027-02-26");
});

test("a JSON backup carries the corrections, and one without them restores the original dates", () => {
  const scripts = ["bsd-store.js", "planner-tools.js", "term-calendar.js", "sessional.js", "app.js"];
  const fixes = { L2T2: { finals: ["2027-06-01", "2027-06-25"] } };
  const exportFrom = storage => {
    let text = "";
    load(storage, scripts, { Blob: class { constructor(parts) { text = parts.join(""); } } }).__BSD_TEST__.exportData();
    return text;
  };
  const importInto = (storage, text) => {
    const w = load(storage, scripts, { location: { href: "", search: "", reload() {} }, FileReader: class { readAsText(file) { this.onload({ target: { result: file } }); } } });
    w.__BSD_TEST__.importData(text);
    return w.BSDStore.getItem(KEY);
  };
  const saved = { [KEY]: JSON.stringify(fixes) };
  assert.deepEqual(JSON.parse(importInto({}, exportFrom(saved))), fixes);
  assert.equal(importInto(saved, exportFrom({})), null);
  assert.equal(importInto(saved, '{"version":1,"semesters":{}}'), saved[KEY], "an older backup leaves them alone");
  assert.equal(importInto(saved, '{"version":1,"semesters":{},"termCalendar":{"terms":null}}'), saved[KEY], "a damaged one too");
});

test("the days are the same in every time zone", () => {
  if (process.env.TERM_ZONE_CHILD) return;
  for (const TZ of ["Asia/Dhaka", "UTC", "America/Los_Angeles", "Pacific/Kiritimati", "America/St_Johns"]) {
    const env = { ...process.env, TZ, TERM_ZONE_CHILD: "1" };
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, ["--test", __filename], { env, encoding: "utf8" });
    assert.equal(run.status, 0, TZ + "\n" + run.stdout);
  }
});

test("Blood accepts a full leap-year range and preserves other corrections on clear", () => {
  const original = { L2T2: { finals: ["2027-06-02", "2027-06-24"] } };
  const changed = TermCalendar.withClassDates(original, "L3T1", {
    start: "2028-01-01", end: "2029-01-01", breakStart: "2028-02-29", breakEnd: "2028-03-01"
  });
  assert.equal(TermCalendar.isClassDay("L3T1", "2028-02-29", changed), false);
  assert.equal(TermCalendar.isClassDay("L3T1", "2028-03-02", changed), true);
  assert.deepEqual(plain(TermCalendar.withClassDates(changed, "L3T1", { clear: true })), original);
  assert.throws(() => TermCalendar.withClassDates(original, "L3T1", {
    start: "2028-01-01", end: "2029-01-02"
  }), /year/);
});

test("one date editor saves a notice row and an unpublished term through the same dialog", () => {
  const dialog = { showModal() {}, close() {}, querySelector() { return null; } };
  const list = {};
  let choose, editor;
  const w = load({}, ["bsd-store.js", "planner-tools.js", "term-calendar.js"], {
    FormData: class { constructor(form) { return Object.entries(form.values); } },
    PlannerView: {
      ask: (op, input) => w.PlannerBlood.ask("screen_tool", op, input),
      draw(target, page, run) { assert.equal(target, list); choose = run; },
      replace(target, fields) { assert.equal(target, dialog); editor = fields; }
    }
  });
  w.document.getElementById = id => id === "term-calendar" ? dialog : list;
  const calendar = w.TermCalendar;
  const press = (sem, name, values) => {
    calendar.render(sem, sem, "2026-12-31");
    choose(["change", name]);
    assert.equal(editor[1][0], "form");
    const output = {};
    dialog.onsubmit({ preventDefault() {}, target: { values, querySelector: () => output, querySelectorAll: () => [] } });
    assert.equal(output.textContent, "");
  };
  press("L2T2", "finals", { "finals-start": "2027-06-01", "finals-end": "2027-06-19" });
  press("L2T2", "break", { "break-start": "2027-02-26", "break-end": "2027-03-20" });
  press("L3T1", "start", { start: "2027-07-10", end: "2027-11-30", breakStart: "", breakEnd: "" });
  assert.equal(calendar.classDates("L2T2").breakStart, "2027-02-26");
  assert.equal(calendar.classDates("L3T1").start, "2027-07-10");
  assert.deepEqual(plain(calendar.saved().L2T2.finals), ["2027-06-01", "2027-06-19"]);
});
