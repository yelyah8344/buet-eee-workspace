// The one form that edits an assessment or a mark.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");

function start(storage = {}) {
  const made = [], ids = {};
  const meta = new WeakMap();
  const infoOf = n => meta.get(n);
  const node = localName => {
    const n = stub();
    const info = { localName: localName || "", childNodes: [], attrs: {}, on: {}, parentNode: null, text: "" };
    meta.set(n, info);
    n.on = info.on;
    n.localName = info.localName;
    n.namespaceURI = "";
    n.childNodes = info.childNodes;
    n.attrs = info.attrs;
    n.style = { cssText: "", setProperty() {} };
    n.addEventListener = (type, run) => { info.on[type] = run; };
    n.setAttribute = (name, value) => { info.attrs[name] = value; };
    n.removeAttribute = name => { delete info.attrs[name]; };
    n.append = (...kids) => {
      for (const kid of kids) {
        if (kid && meta.has(kid)) meta.get(kid).parentNode = n;
        info.childNodes.push(kid);
      }
      n.lastChild = info.childNodes[info.childNodes.length - 1];
    };
    n.remove = () => {
      const p = info.parentNode && meta.get(info.parentNode);
      if (!p) return;
      const i = p.childNodes.indexOf(n);
      if (i >= 0) p.childNodes.splice(i, 1);
      info.parentNode.lastChild = p.childNodes[p.childNodes.length - 1];
    };
    n.replaceWith = next => {
      const p = info.parentNode && meta.get(info.parentNode);
      if (!p) return;
      const i = p.childNodes.indexOf(n);
      if (i >= 0) p.childNodes[i] = next;
      if (next && meta.has(next)) meta.get(next).parentNode = info.parentNode;
      info.parentNode.lastChild = p.childNodes[p.childNodes.length - 1];
    };
    n.replaceChildren = (...kids) => {
      info.childNodes.length = 0;
      n.append(...kids);
    };
    made.push(n);
    return n;
  };
  const labelOf = n => {
    const info = infoOf(n);
    if (!info) return "";
    return info.childNodes.map(c => c.nodeType === 3 ? c.data : labelOf(c)).join("");
  };
  const buttonFor = (root, label) => {
    const found = [];
    const walk = n => {
      const info = infoOf(n);
      if (!info) return;
      if (info.localName === "button" && labelOf(n) === label) {
        const click = () => {
          const path = [];
          for (let cur = n; cur; cur = infoOf(cur)?.parentNode) path.push(cur);
          infoOf(root).on.click?.({ type: "click", target: n, currentTarget: root, composedPath: () => path });
        };
        found.push({ on: { click } });
      }
      for (const c of info.childNodes) walk(c);
    };
    walk(root);
    return found;
  };
  const document = stub();
  document.addEventListener = () => {};
  document.dispatchEvent = () => true;
  document.createElement = node;
  document.createTextNode = data => ({ nodeType: 3, data });
  document.getElementById = id => ids[id] ||= node(id);
  const { window } = boot({
    scripts: ["bsd-store.js", "planner-tools.js", "sessional.js", "app.js"], globals: { document, innerWidth: 375, innerHeight: 760 },
    storage: {
      bsd_active_sem_v1: "L2T2",
      bsd_events_v1: JSON.stringify([{ id: "e1", course: "EEE 205", type: "ct", title: "CT 1", date: "2026-12-28", time: "after lunch", place: "R235" }]),
      bsd_marks_v1: JSON.stringify([{ id: "m1", course: "EEE 205", title: "CT 1", earned: 12, total: 20, date: "2026-12-20" }]),
      ...storage,
    },
  });
  const edits = [...buttonFor(ids["event-list"], "Edit"), ...buttonFor(ids["mark-list"], "Edit")];
  const remove = [...buttonFor(ids["event-list"], "Remove"), ...buttonFor(ids["mark-list"], "Remove")];
  const form = ids["record-edit-form"];
  let closed = 0;
  ids["record-edit"].close = () => { closed++; };
  const submit = values => {
    for (const [name, value] of Object.entries(values)) form.elements[name].value = value;
    form.on.submit({ preventDefault() {}, target: form });
  };
  const read = key => JSON.parse(window.localStorage.getItem(key))[0];
  return { window, remove, ids, form, buttonFor, error: () => ids["record-edit-error"].textContent, submit, read, edits, closed: () => closed };
}

test("editing an assessment fills the form, refuses a bad date and saves the rest", () => {
  const h = start();
  h.edits[0].on.click();
  assert.equal(h.ids["record-edit-mark"].hidden, true);
  assert.equal(h.ids["record-edit-event"].hidden, false);
  assert.equal(h.form.elements.title.value, "CT 1");
  assert.equal(h.form.elements.time.type, "text", "an old free-text time is still shown");
  h.submit({ date: "2026-02-31" });
  assert.equal(h.error(), "Invalid date.");
  assert.equal(h.closed(), 0);
  assert.equal(h.read("bsd_events_v1").date, "2026-12-28");
  h.submit({ title: "CT 1 retake", date: "2026-12-29", place: "" });
  assert.equal(h.closed(), 1);
  assert.deepEqual(h.read("bsd_events_v1"), { id: "e1", course: "EEE 205", type: "ct", title: "CT 1 retake", date: "2026-12-29", time: "after lunch", place: "" });
});

test("editing a mark refuses more than the total and keeps the other fields", () => {
  const h = start();
  h.edits[1].on.click();
  assert.equal(h.ids["record-edit-event"].hidden, true);
  h.submit({ earned: "21", total: "20" });
  assert.equal(h.error(), "Earned cannot exceed total.");
  assert.equal(h.read("bsd_marks_v1").earned, 12);
  h.submit({ earned: "17.5" });
  assert.equal(h.closed(), 1);
  assert.deepEqual(h.read("bsd_marks_v1"), { id: "m1", course: "EEE 205", title: "CT 1", earned: 17.5, total: 20, date: "2026-12-20" });
});

function assignment(failKey, outdatedKey) {
  const slotKey = "EEE 205::asgn::a", course = "EEE 205", title = "Sheet", date = "2026-12-28";
  const { window, localStorage } = boot({ scripts: ["bsd-store.js", "planner-tools.js", "sessional.js", "app.js"], storage: {
    bsd_active_sem_v1: "L2T2",
    bsd_assignments_v1: JSON.stringify([{ id: "a", course, title, date, earned: "8", total: "10" }]),
    bsd_events_v1: JSON.stringify([{ id: "e", course, title, date, slotKey, type: "assignment", time: "12:00", place: "R2" }]),
    bsd_marks_v1: JSON.stringify([{ id: "m", course, title, date, slotKey, earned: 8, total: 10 }]),
  } });
  const api = window.__BSD_TEST__, status = {}, byId = window.document.getElementById;
  window.document.getElementById = id => id === "status" ? status : byId(id);
  const put = localStorage.setItem.bind(localStorage);
  let failed = false;
  localStorage.setItem = (key, value) => {
    if (key === failKey) { failed = true; throw Error("denied"); }
    put(key, value);
  };
  const state = () => JSON.stringify([api.getState(), window.BSDStore.snapshot(),
    [...localStorage.map].filter(([key]) => key !== "bsd_store_rev")]);
  if (outdatedKey) put(outdatedKey, "[]");
  const before = state();
  return { api, status, add: date => api.addCourseAssignment(course, "Lab", date),
    edit: (name, due) => api.saveAssignmentMeta("a", name, due),
    stored() {
      const { assignments, events } = api.getState();
      assert.equal(localStorage.getItem("bsd_assignments_v1"), JSON.stringify(assignments));
      assert.equal(localStorage.getItem("bsd_events_v1"), JSON.stringify(events));
    },
    save: (score, total) => api.saveAssignmentMark("a", score, total),
    unchanged() { if (failKey) assert.ok(failed); assert.equal(state(), before); } };
}

test("assignment removal rolls back on each failed write and reports success only after all three", () => {
  for (const key of ["bsd_assignments_v1", "bsd_events_v1", "bsd_marks_v1"]) {
    const h = assignment(key);
    h.api.removeCourseAssignment("a");
    h.unchanged();
    assert.notEqual(h.status.textContent, "Assignment removed.");
  }
  const h = assignment();
  h.api.removeCourseAssignment("a");
  const { assignments, events, marks } = h.api.getState();
  assert.equal(assignments.length + events.length + marks.length, 0);
  assert.equal(h.status.textContent, "Assignment removed.");
});

test("assignment scores validate both lists, default to ten and clear together", () => {
  const h = assignment();
  for (const score of ["25", "-1"]) {
    assert.equal(h.save(score, "20"), false);
    h.unchanged();
  }
  assert.equal(h.save("9", ""), true);
  const { assignments, marks } = h.api.getState();
  assert.deepEqual([assignments[0].earned, assignments[0].total, marks[0].earned, marks[0].total], ["9", "10", 9, 10]);
  assert.equal(h.save("", "10"), true);
  assert.equal(h.api.getState().assignments[0].earned, "");
  assert.equal(h.api.getState().marks.length, 0);
});

test("assignment score rolls back either failed write", () => {
  for (const key of ["bsd_marks_v1", "bsd_assignments_v1"]) {
    const h = assignment(key);
    assert.equal(h.save("13", "20"), false);
    h.unchanged();
  }
});

test("adding an assignment links only dated items to deadlines", () => {
  const h = assignment();
  const undated = h.add("");
  assert.equal(undated.date, "");
  assert.equal(h.api.getState().events.length, 1);
  h.stored();
  const item = h.add("2026-12-30");
  const { assignments, events } = h.api.getState();
  assert.equal(assignments[1], undated);
  assert.equal(assignments[2], item);
  assert.equal(events.length, 2);
  assert.deepEqual([events[1].slotKey, events[1].title, events[1].date, events[1].type],
    ["EEE 205::asgn::" + item.id, "Lab", "2026-12-30", "assignment"]);
  assert.equal(h.status.textContent, "Added Lab for EEE 205.");
  h.stored();
});

test("assignment edits keep the live row and mark title while changing, clearing and setting the deadline", () => {
  const h = assignment(), row = h.api.getState().assignments[0];
  for (const date of ["2026-12-28", "2026-12-30", "", "2026-12-31"]) {
    h.edit(" Lab ", date);
    const { assignments, events, marks } = h.api.getState();
    assert.equal(assignments[0], row);
    assert.deepEqual([row.title, row.date, marks[0].title], ["Lab", date, "Sheet"]);
    assert.equal(events.length, date ? 1 : 0);
    if (date) assert.deepEqual([events[0].slotKey, events[0].title, events[0].date], ["EEE 205::asgn::a", "Lab", date]);
    h.stored();
  }
});

for (const action of ["add", "edit"]) {
  for (const key of ["bsd_assignments_v1", "bsd_events_v1", "outdated"]) {
    test(`assignment ${action} rolls back on ${key}`, () => {
      const h = key === "outdated" ? assignment(null, "bsd_events_v1") : assignment(key);
      const row = h.api.getState().assignments[0];
      if (action === "add") assert.equal(h.add("2026-12-30"), null);
      else h.edit("Lab", "2026-12-30");
      h.unchanged();
      assert.equal(h.api.getState().assignments[0], row);
      assert.match(h.status.textContent, /could not save/i);
    });
  }
}

test("assignment row keeps the deadline time and place", () => {
  const h = assignment();
  h.edit("Lab", "2026-12-30");
  const ev = h.api.getState().events[0];
  assert.deepEqual([ev.time, ev.place], ["12:00", "R2"]);
});

function linked(kind, orphan = false) {
  const course = "EEE 205", title = "Sheet", date = "2026-12-28", slotKey = course + "::" + kind + "::a";
  const item = { id: "a", course, title, date };
  const h = start({
    bsd_events_v1: JSON.stringify([{ ...item, slotKey, type: "assignment" }]),
    bsd_marks_v1: JSON.stringify([{ ...item, slotKey, earned: 8, total: 10 }]),
    bsd_assignments_v1: JSON.stringify(orphan ? [] : [{ ...item, earned: "8", total: "10" }]),
    bsd_sessional_v1: JSON.stringify({ work: [{ ...item, sem: "L2T2", kind: "report", earned: 8, total: 10 }] }),
  });
  h.owner = () => kind === "sess" ? h.window.Sessional.getBackup().work[0] : h.window.__BSD_TEST__.getState().assignments[0];
  return h;
}

for (const kind of ["asgn", "sess"]) {
  test(kind + " list edits and removals reach the source row", () => {
    const h = linked(kind);
    h.edits[0].on.click();
    h.submit({ title: "Quiz", date: "2026-12-30" });
    assert.deepEqual([h.owner().title, h.owner().date], ["Quiz", "2026-12-30"]);
    h.edits[1].on.click();
    h.submit({ earned: "13", total: "15" });
    assert.deepEqual([+h.owner().earned, +h.owner().total], [13, 15]);
    h.remove[0].on.click();
    h.remove[1].on.click();
    assert.equal(h.owner().date, "");
    assert.equal(h.owner().earned, kind === "sess" ? null : "");
  });
}

for (const [index, key] of ["bsd_events_v1", "bsd_marks_v1"].entries()) {
  for (const fail of [key, "bsd_assignments_v1", "outdated"]) {
    test(key + " keeps typed values and both lists on " + fail, () => {
      const h = linked("asgn"), ls = h.window.localStorage, put = ls.setItem.bind(ls);
      const state = () => JSON.stringify([h.window.__BSD_TEST__.getState(), [...ls.map]]);
      if (fail === "outdated") put("bsd_assignments_v1", "[]");
      ls.setItem = (k, v) => { if (k === fail) throw Error("full"); put(k, v); };
      const before = state();
      h.edits[index].on.click();
      const fields = index ? { earned: "7" } : { title: "New" };
      h.submit(fields);
      assert.equal(h.closed(), 0);
      assert.match(h.error(), /save/i);
      assert.equal(h.form.elements[Object.keys(fields)[0]].value, Object.values(fields)[0]);
      assert.equal(state(), before);
      h.remove[index].on.click();
      assert.equal(state(), before);
    });
  }
}

test("a failed routine batch keeps the old classes and their changes", () => {
  const row = { id: "r", course: "EEE 205", day: 1, start: "09:00", end: "10:00" };
  for (const fail of ["bsd_routine_v1", "bsd_planner_tools_v1"]) {
    const { window: w } = start({ bsd_routine_v1: JSON.stringify([row]) });
    w.PlannerTools.saveOccurrence("L2T2", "r", "2026-12-28", { cancelled: true });
    const before = JSON.stringify(w.BSDStore.snapshot()), put = w.localStorage.setItem.bind(w.localStorage);
    w.localStorage.setItem = (k, v) => { if (k === fail) throw Error("full"); put(k, v); };
    assert.equal(w.__BSD_ROUTINE_HOOK__.importBatch([{ ...row, day: 2 }], true), null);
    assert.equal(JSON.stringify(w.BSDStore.snapshot()), before);
    assert.equal(w.__BSD_TEST__.getState().routine[0].id, "r");
  }
});

test("orphaned slots still edit and delete like other list records", () => {
  const h = linked("asgn", true);
  h.edits[0].on.click();
  h.submit({ title: "Report" });
  h.edits[1].on.click();
  h.submit({ earned: "6" });
  assert.equal(h.read("bsd_events_v1").title, "Report");
  assert.equal(h.read("bsd_marks_v1").earned, 6);
  for (const button of h.remove) button.on.click();
  const { events, marks, assignments } = h.window.__BSD_TEST__.getState();
  assert.equal(events.length + marks.length + assignments.length, 0);
});

for (const kind of ["event", "mark", "routine"]) {
  test("a failed " + kind + " add keeps the form and the original list", () => {
    const h = start(), w = h.window, form = h.ids[kind + "-form"];
    const before = JSON.stringify(w.__BSD_TEST__.getState());
    let reset = false;
    form.reset = () => { reset = true; };
    if (kind === "routine") form.elements.frequency.value = "extra";
    for (const [k, v] of Object.entries({ date: "2026-12-28", course: "EEE 205", type: "ct", title: "Test",
      start: "09:00", end: "10:00", place: "", time: "", earned: "7", total: "10" })) form.elements[k].value = v;
    w.localStorage.setItem = () => { throw Error("full"); };
    form.on.submit({ preventDefault() {}, target: form });
    assert.equal(reset, false);
    assert.equal(JSON.stringify(w.__BSD_TEST__.getState()), before);
    assert.match(h.ids.status.textContent, /could not save/i);
  });
}

test("add a weekly class by hand, move, put back, change future weeks, cancel and delete the series", () => {
  const { window: w, ids, buttonFor } = start();
  const form = ids["routine-form"], tools = w.PlannerTools;
  const submit = (form, fields) => {
    for (const [name, value] of Object.entries(fields)) form.elements[name].value = value;
    form.on.submit({ preventDefault() {}, target: form });
  };
  const row = { frequency: "weekly", course: "EEE 205", day: "0", date: "", start: "09:00", end: "09:50", place: "R1", teacher: "A" };
  submit(form, row);
  const routine = () => w.__BSD_TEST__.getState().routine;
  const on = date => tools.occurrenceList(routine(), "L2T2", date)[0];
  assert.equal(routine()[0].day, 0);
  assert.equal(routine()[0].date, undefined);
  assert.equal(on("2027-01-03").place, "R1");
  submit(form, row);
  assert.equal(routine().length, 1);
  const press = (entry, index) => {
    w.PlannerNav.showClassPanel(entry, stub());
    const root = ids["routine-actions"];
    const label = root.childNodes[index].childNodes.map(n => n.childNodes[0].data).join("");
    buttonFor(root, label)[0].on.click();
  };
  const change = ids["routine-occurrence-form"];
  press(on("2027-01-03"), 0);
  submit(change, { date: "2027-01-04", place: "R2" });
  assert.equal(on("2027-01-03"), undefined);
  assert.equal(on("2027-01-04").place, "R2");
  press(on("2027-01-04"), 3);
  assert.equal(on("2027-01-04"), undefined);
  assert.equal(on("2027-01-03").place, "R1");
  press(on("2027-01-10"), 2);
  submit(change, { place: "R3" });
  assert.equal(on("2027-01-03").place, "R1");
  assert.equal(on("2027-01-17").place, "R3");
  press(on("2027-01-17"), 1);
  assert.equal(on("2027-01-17"), undefined);
  assert.equal(on("2027-01-24").place, "R3");
  w.confirm = () => false;
  press(on("2027-01-10"), 3);
  assert.equal(routine().length, 2);
  w.confirm = () => true;
  press(on("2027-01-10"), 3);
  assert.equal(routine().length, 0);
  assert.equal(tools.getBackup().changes.length, 0);
});

test("routine form distinguishes an extra class, a series and a cancellation", () => {
  const core = boot().window.PlannerBlood;
  const fields = {course:"EEE 205", date:"2026-12-31", start:"09:00", end:"10:00", place:"Room"};
  const edit = (op, overrides) => core.ask("planner_form", op, { id:"r", fields:{...fields, ...overrides} });
  assert.equal(edit("extra").day, 4);
  assert.equal(edit("extra").extra, true);
  assert.equal(edit("series").date, undefined);
  assert.equal(edit("move").date, fields.date);
  assert.equal(edit("cancel", {end:""}).cancelled, true);
  assert.match(edit("extra", {end:"09:00"}).problem, /before end/);
  assert.match(edit("move", {start:"26:30"}).problem, /Invalid time/);
});

test("linked marks clear as empty strings for coursework and null for sessional work", () => {
  const core = boot().window.PlannerBlood;
  const patch = (sessional, next) => core.ask("planner_form","linked",{ field:"marks", next, sessional }).patch;
  assert.equal(patch(false, null).earned, "");
  assert.equal(patch(true, null).total, null);
  assert.equal(patch(false, {earned:8.5,total:10}).earned, "8.5");
  assert.equal(patch(true, {earned:8.5,total:10}).earned, 8.5);
});
