"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const data = require("../data/routines/jul-2026.json");
const { PlannerView } = boot({ scripts: ["planner-view.js"] }).window;
const pair = "HUM 127 / HUM 277";
function preview(classes, group, choices = {}) {
  return JSON.parse(JSON.stringify(PlannerView.ask("routinePicker", { classes, group, choices })));
}

test("packaged timetable matches the source", () => {
  assert.deepEqual(require("../web/assets/jul-2026.json"), data);
});

for (const {level, term, section, classes} of data.sections) {
  const groups = new Set(classes.flatMap(c => c.subgroup?.split("/") || []));
  for (const group of groups) test(level + term + " " + group + " gets only its classes in each week", () => {
    assert.equal(group[0], section);
    const { entries } = preview(classes, group, { [pair]: "HUM 127" });
    for (const week of [1, 2]) {
      const expected = classes.filter(c => !c.subgroup || c.subgroup === group || c.subgroup.split("/")[week-1] === group);
      // Level 3 has weekly labs only. No H/S rotations are listed there.
      const rotating = expected.filter(c => ["H", "S"].includes(c.type));
      assert.equal(rotating.length, level === "L-3" ? 0 : 1);
      assert.equal(entries.filter(e => e.weeks === week).length, rotating.length);
      const actual = entries.filter(e => !e.weeks || e.weeks === week);
      assert.equal(actual.length, expected.length);
      for (const c of expected) {
        const day = ["Su","Mo","Tu","We","Th","Fr","Sa"].indexOf(c.day);
        assert.ok(actual.some(e => e.day === day && e.start === c.start && e.end === c.end &&
          e.course === c.course.split(" / ")[0] && e.place === (c.room || "") && e.teacher === (c.teachers || "")), JSON.stringify(c));
      }
    }
  });
}

test("one answer per alternative pair controls every matching slot", () => {
  const classes = data.sections[0].classes;
  const pending = preview(classes, "A1");
  assert.equal(pending.entries.length, 0);
  assert.equal(JSON.stringify(pending.kids).split("Which one are you taking?").length, 2);
  for (const course of pair.split(" / ")) {
    const selected = preview(classes, "A1", { [pair]: course });
    assert.deepEqual(selected.entries.filter(e => e.course.startsWith("HUM")).map(e => e.course), Array(3).fill(course));
  }
  const other = "ABC 100 / ABC 200";
  const more = [...classes, { course: other, day: "Tu", start: "08:00", end: "08:50" }];
  assert.equal(preview(more, "A1", { [pair]: "HUM 127" }).entries.length, 0);
  assert.ok(preview(more, "A1", { [pair]: "HUM 127", [other]: "ABC 200" }).entries.some(e => e.course === "ABC 200"));
});

test("replace keeps dated classes and a later edit survives switching terms", () => {
  const old = {id:"old", course:"EEE 205", day:6, start:"06:00", end:"06:50"};
  const extra = {...old, id:"extra", date:"2027-01-02", extra:true};
  const {window:w} = boot({storage:{bsd_routine_v1:JSON.stringify([old,extra])}});
  const hook = w.__BSD_ROUTINE_HOOK__;
  hook.switchSemester("L2T2");
  const {entries} = preview(data.sections[4].classes, "B1");
  assert.equal(hook.importBatch(entries, true), entries.length);
  const rows = () => w.__BSD_TEST__.getState().routine;
  assert.ok(rows().some(row => row.id === "extra"));
  assert.ok(!rows().some(row => row.id === "old"));
  const entry = rows().find(r => r.day === 6 && !r.date && !r.weeks);
  assert.ok(w.PlannerTools.saveOccurrence("L2T2", entry.id, "2027-01-02", {date:"2027-01-02", place:"Changed room"}));
  hook.switchSemester("L3T1");
  hook.switchSemester("L2T2");
  assert.equal(w.PlannerTools.occurrenceList(rows(), "L2T2", "2027-01-02").find(r => r.id === entry.id).place, "Changed room");
});

test("picker starts on the active term, waits for Add and imports only into the chosen term", async () => {
  const { stub } = require("./harness");
  const nodes = new Map();
  const document = stub();
  document.getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, stub());
    return nodes.get(id);
  };
  const fields = document.getElementById("picker-fields");
  let act, tree;
  const view = { ...PlannerView, draw(root, kids, run) {
    if (root === fields) { tree = kids; act = (name, value) => run([name], {target:{value}}); }
  }};
  const {window:w} = boot({
    scripts:["bsd-store.js","planner-tools.js","sessional.js","app.js","routine-picker.js"],
    globals:{document, PlannerView:view, fetch:async () => ({ok:true, json:async () => data})}
  });
  const hook = w.__BSD_ROUTINE_HOOK__;
  hook.switchSemester("L2T2");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tree[0][2][1][1].value, "L2T2");
  act("term", "L1T2");
  act("section", "C");
  act("group", "C2");
  act(pair, "HUM 277");
  assert.equal(hook.getActiveSemester(), "L2T2");
  assert.equal(tree.at(-2)[2][0][1].checked, true);
  act("add");
  assert.equal(hook.getActiveSemester(), "L1T2");
  assert.equal(w.__BSD_TEST__.getState().routine.filter(r => r.course === "HUM 277").length, 3);
  assert.equal(document.getElementById("routine-picker").open, false);
  hook.switchSemester("L2T2");
  assert.equal(w.__BSD_TEST__.getState().routine.length, 0);
});
