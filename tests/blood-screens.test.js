"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("Notebooks draws literal titles, links, versions, blank choices and preview controls", () => {
  const notes = [{ id: "n", title: special, course: special, day: "Dec 31", incoming: true }];
  const screen = (part, data) => ask("notebooks", { part, ...data });
  const list = screen("list", { notes, id: "n", total: 1, search: special });
  assert.equal(list.fact, "1 page matches your search.");
  assert.equal(text(list.view[0]), special + special + " · Dec 31");
  assert.equal(list.view[0][2][0][1]["aria-current"], "true");
  assert.deepEqual(list.view[0][2][0][1].do.click, ["open", "n"]);
  const links = screen("links", { notes, links: ["n"] });
  assert.equal(links.outgoing[0][2][1][1]["aria-label"], "Unlink " + special);
  assert.equal(text(links.incoming[0]), special);
  assert.equal(links.disabled, true);
  assert.equal(links.choices[0][1].value, "");
  const choices = screen("choices", { courses: [{ code: special, name: special }], editor: true });
  assert.equal(choices[0][1].value, "");
  assert.equal(text(choices[1]), special + " · " + special);
  const history = screen("history", { history: notes });
  assert.equal(history.value, "0");
  assert.equal(history.choices[0][1].value, "");
  assert.equal(text(history.choices[1]), "Date unavailable · " + special);
  assert.equal(screen("version", {}).disabled, true);
  assert.equal(screen("preview", { body: special }).markdown, true);
  assert.equal(text(screen("editor", { writing: true, source: { type: "pdf", label: special, page: 4 } }).source[1]), special + " · page 4");
  assert.equal(text(screen("runner", { kind: "plot" })), "Lower x boundUpper x boundPlot function");
  assert.equal(screen("graph", { count: 11 })[0][2][1][1].value, "5");
});

test("Tuitions draws the due cycle, settled day and calendar as literal text", () => {
  const today = "2028-02-29";
  const t = { id: "a", name: special, subject: special, amount: 123456, cycleDays: 1,
    currentDates: ["2028-02-02", "2028-02-01"], paidDates: [today], history: [] };
  const [header, blocks, line, actions, panels] = ask("tuitions", { today, list: [t] }).view[0][2];
  assert.equal(text(header), special + " " + special + "2 / 1");
  assert.equal(blocks[2][1][1].class, "tuition-block is-done is-extra");
  assert.equal(text(line), "Cycle complete. ৳1,23,456 is due, and 1 day counts toward the next cycle.");
  assert.equal(actions[2][0][1]["aria-label"], "Mark paid, " + special);
  assert.equal(actions[2][1][1].disabled, true);
  const day = panels[2][0][2][1][2][1][2].at(-1);
  assert.equal(day[1]["aria-label"], "29 February, paid");
  assert.deepEqual(day[1].do.click, ["log", "a", today]);
  assert.equal(ask("tuitionMessage", { message: "saved", t, added: true }), 'Tuition "' + special + '" added.');
});

test("Results preserves literal labels, selected grade, tab order and import feedback", () => {
  const rows = [{ code: special, name: special, credits: 3, grade: "F" }];
  const terms = [{ sem: "L1T1", label: special, courses: 1, graded: 1, earned: 0, failed: 1, rows }];
  const page = ask("cgpa", { terms, all: { terms: 1, lastIndex: 0 }, grades: ["F", "I"], points: { F: 0 } });
  assert.equal(page.chart[0][1]["aria-label"], special + ", no grades");
  assert.equal(page.chart[0][1].tabindex, "0");
  const row = page.panel[0][2][1][2][0][2][1][2][0];
  assert.equal(row[1].class, "is-fail");
  assert.equal(text(row[2][1]), special);
  const select = row[2][3][2][0];
  assert.equal(select[1].value, "F");
  assert.deepEqual(select[1].do.change, ["grade", "L1T1", special]);
  assert.equal(text(select), "–F (0.00)I · Incomplete");
  const imported = ask("cgImport", { result: { applied: 1, terms: [{ ...terms[0], applied: 1 }] } });
  assert.equal(imported[0], "Saved 1 grade to " + special + ".");
  assert.equal(text(imported[2]), "Undo");
});

test("Sessional draws attendance, lab drafts and score fields without interpreting markup", () => {
  const day = "2026-12-30";
  const page = ask("sessional", { day, sessional: true, statuses: ask("sessLabels", {}).statuses,
    history: [{ date: day, status: "present" }], sum: { level: "ok", pct: 100, attended: 1, held: 1, marks: 10, canMiss: 0 },
    work: [{ key: special, id: "a", title: special, kind: "quiz", earned: 0, total: 10, done: true }],
    draft: { title: special, kind: "project" } });
  const [, line, attendance, history, , row, add] = page[2];
  assert.equal(text(line), "1/1 attended (100%) · est. 10/10 participation · can miss 0 more");
  assert.equal(attendance[2][1][1]["aria-pressed"], "true");
  assert.equal(text(history), "Marked classes (1)" + day + " · Present×");
  assert.equal(row[1].class, "sess-work-row is-done");
  assert.equal(row[2][0][2][2][1].value, special);
  const score = row[2][1][2][1][2][0];
  assert.equal(score[1]["aria-label"], special + " score");
  assert.equal(score[1].value, "0");
  assert.equal(add[2][1][1].value, special);
});

test("Term Calendar preserves notice text, dates, validation focus and optional breaks", () => {
  const row = { id: "a", name: special, changed: true, start: "2027-01-02", end: "2027-01-15" };
  const input = { published: true, periods: [row], rows: [row], notice: special, lower: "2026-07-01", upper: "2027-12-31" };
  const page = ask("termCalendar", { ...input, label: special, edit: "a" });
  assert.ok(text(page.page[0]).includes(special));
  const rowView = page.page[1][2][0];
  assert.equal(text(rowView[2][0]), special);
  assert.match(text(rowView), /changed by you/);
  assert.deepEqual(rowView[2][2][1].do.click, ["change", "a"]);
  assert.equal(page.editor[1][2][0][2][1][1].defaultValue, row.start);
  const result = ask("tcSubmit", { ...input, values: { "a-start": row.end, "a-end": row.start } });
  assert.equal(result.field, "a-end");
  assert.equal(result.problem, special + ": the last day is before the first day.");
  assert.equal(result.attrs["aria-describedby"], "term-calendar-error");
  const own = ask("termCalendar", { ...input, published: false });
  assert.equal(own.page[1][2].length, 4);
  assert.equal(own.editor[1][2][2][2][1][1].required, false);
  const other = { id: "b", start: row.start, end: row.end };
  const saved = ask("tcSubmit", { ...input, periods: [row, other], values: { "a-end": "2027-01-16" } });
  assert.deepEqual(saved.fixes, { a: [row.start, "2027-01-16"], b: [row.start, row.end] });
  const edit = ask("tcSubmit", { published: false, values: { start: row.start, end: row.end } });
  assert.equal(edit.change.noBreak, true);
  assert.match(ask("tcSubmit", { published: false, values: { breakStart: row.start } }).problem, /both/);
});

test("Exam Prep keeps literal set names, mock responses and review notes", () => {
  const exam = (part, data) => ask("examPrep", { part, ...data });
  const sets = exam("sets", { sets: [{ id: "x", name: special, count: 2 }], active: "x", loaded: true, available: 2, minutes: "42" });
  assert.equal(text(sets.list[0]), special + "2 questions");
  assert.equal(sets.list[0][2][0][1]["aria-current"], "true");
  assert.equal(sets.detail[1][2][0][2][1][1].value, "42");
  const attempt = { title: special, index: 0, count: 2, answers: { 0: special }, answered: 1 };
  const mock = exam("mock", attempt);
  assert.equal(mock.view[3][2][1][1].value, special);
  assert.equal(mock.view[4][2][0][1].disabled, true);
  assert.equal(mock.view[4][2][2][1].disabled, false);
  const review = exam("mock", { ...attempt, finished: true, expired: true });
  assert.equal(text(review.details[0]), "Your work" + special);
  assert.equal(text(review.details[1]), "Your workNo response entered.");
  assert.equal(exam("message", { key: "clock", seconds: 65 }), "1:05");
  const note = exam("note", { item: { course: special, reviewed: true }, note: special });
  assert.equal(note.summary, special + " · Archived question · reviewed");
  assert.equal(note.view[2][2][1][1].value, special);
});

test("PlannerView keeps typed values and dispatches nested screen actions once", () => {
  function element(localName) {
    const handlers = {};
    return {
      localName, handlers, childNodes: [], attrs: {},
      addEventListener(name, handler) { handlers[name] = handler; },
      append(child) { this.childNodes.push(child); },
      setAttribute(name, value) { this.attrs[name] = value; },
      removeAttribute(name) { delete this.attrs[name]; },
      get value() { return this.current ?? this.attrs.value ?? ""; },
      set value(value) {
        if (localName === "select") assert.ok(this.childNodes.some(option => option.value === value));
        this.current = value;
      },
    };
  }
  const document = { createElement: element, createTextNode: data => ({ nodeType: 3, data }) };
  const { ask, draw } = boot({ scripts: ["planner-view.js"], globals: { document } }).window.PlannerView;
  const outer = element("div"), events = [];
  draw(outer, [["details", {}, []]], () => events.push("outer"));
  const inner = outer.childNodes[0];
  function render(value) {
    const mock = ask("examPrep", { part: "mock", count: 2, index: 1, answers: { 1: value } });
    draw(inner, mock.view, ([op], e) => events.push([op, e.target.value]));
  }
  render("");
  const input = inner.childNodes[3].childNodes[1];
  input.value = special;
  const path = [input, inner.childNodes[3], inner, outer];
  for (const currentTarget of [inner, outer]) {
    currentTarget.handlers.input({ type: "input", target: input, currentTarget, composedPath: () => path });
  }
  assert.deepEqual(events, [["answer", special]]);
  render(events[0][1]);
  assert.equal(inner.childNodes[3].childNodes[1], input);
  assert.equal(input.value, special);
  assert.equal(inner.childNodes[4].childNodes[1].value, "1");
});

test("An empty choice keeps its empty value instead of taking its label", () => {
  const made = [];
  const createElement = localName => {
    const node = { localName, childNodes: [], attrs: {}, value: "", append(kid) { this.childNodes.push(kid); },
      setAttribute(name, value) { this.attrs[name] = value; }, addEventListener() {} };
    made.push(node);
    return node;
  };
  const document = { createElement, createTextNode: data => ({ nodeType: 3, data }) };
  const { draw } = boot({ scripts: ["planner-view.js"], globals: { document } }).window.PlannerView;
  draw(createElement("div"), [["select", { value: "" }, [["option", { value: "" }, ["\u2013"]]]]], () => {});
  assert.equal(made.find(node => node.localName === "option").attrs.value, "");
});
