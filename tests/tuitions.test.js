// Tuition cycles (tuitions.js): days marked past the cycle length carry over.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");

// Keep init() from rendering into the stub DOM (its "remove every child" loops never end there).
const document = stub();
document.readyState = "loading";
document.addEventListener = () => {};
const { window } = boot({ scripts: ["bsd-store.js", "tuitions.js"], globals: { document } });
const T = window.TUITIONS;
const plain = value => JSON.parse(JSON.stringify(value));
const days = n => Array.from({ length: n }, (_, i) => "2026-11-" + String(i + 1).padStart(2, "0"));

const tuition = marked => ({
  id: "t1", name: "Rafi", amount: 5000, cycleDays: 12,
  currentDates: marked, paidDates: [], history: [],
});

test("paying on day 14 of a 12-day cycle carries 2 days into the next cycle", () => {
  const t = tuition(days(14).reverse());
  assert.equal(T.settleCycle(t, "2026-11-14"), 2);
  assert.deepEqual(plain(t.currentDates), ["2026-11-13", "2026-11-14"]);
  assert.deepEqual(plain(t.paidDates), days(12));
  assert.equal(t.history.length, 1);
  assert.equal(t.history[0].days, 12);
  assert.deepEqual(plain(t.history[0].dates), days(12));
});

test("paying exactly on the last day, or early, carries nothing", () => {
  const full = tuition(days(12));
  assert.equal(T.settleCycle(full, "2026-11-12"), 0);
  assert.deepEqual(plain(full.currentDates), []);
  assert.equal(full.history[0].days, 12);

  const early = tuition(days(9));
  assert.equal(T.settleCycle(early, "2026-11-09"), 0);
  assert.equal(early.history[0].days, 9);
  assert.equal(early.paidDates.length, 9);
});

test("the page headline puts money due first, then the closest payday", () => {
  const a = { ...tuition(days(9)), name: "Rafi" }, b = { ...tuition(days(4)), name: "Mitu" };
  assert.equal(T.headline([]), "None yet.");
  assert.equal(T.headline([b, a]), "Rafi pays in 3 days.");
  assert.equal(T.headline([a, { ...b, currentDates: days(13) }]), "Mitu owes you ৳5,000.");
});

test("amounts are grouped the Bangladeshi way and a headline counts several payments", () => {
  const due = amount => T.headline([{ ...tuition(days(12)), amount }]);
  for (const [amount, text] of [[0, "0"], [999, "999"], [1000, "1,000"], [100000, "1,00,000"], [12345678.25, "1,23,45,678.25"]])
    assert.equal(due(amount), "Rafi owes you ৳" + text + ".");
  assert.equal(T.headline([tuition(days(12)), tuition(days(14))]), "2 payments are due.");
});

test("a batch is added in one write, refuses duplicates and can be undone once", () => {
  const h = boot({ scripts: ["bsd-store.js", "tuitions.js"], globals: { document } });
  const stored = () => JSON.parse(h.localStorage.getItem("bsd_tuitions_v1"));
  // Without page elements the renderers return early, which keeps the stub DOM out of their loops.
  document.getElementById = () => null;
  const batch = h.window.TuitionBatch.add(["Mira", "নিনা"]);
  assert.deepEqual(stored().map(t => [t.name, t.amount, t.cycleDays, t.history.length]), [["Mira", 0, 12, 0], ["নিনা", 0, 12, 0]]);
  assert.throws(() => h.window.TuitionBatch.add(["Ritu", " mira "]), /Duplicate tuition/);
  assert.equal(stored().length, 2);
  batch.undo();
  assert.deepEqual(stored(), []);
});

const perDay = (marked, rate = 250, cycleDays = 12) => ({ ...tuition(marked), billing: "day", amount: rate, cycleDays });

test("per-day tuitions record days times rate, and days past the cycle are not charged", () => {
  const t = perDay(days(14).reverse());
  assert.equal(T.settleCycle(t, "2026-11-14"), 2);
  assert.equal(t.history[0].amount, 3000);
  assert.equal(t.history[0].days, 12);

  const small = perDay(days(3), 33.3, 3);
  T.settleCycle(small, "2026-11-03");
  assert.equal(small.history[0].amount, 99.9);
});

test("the headline and the due cycle use days times rate for per-day tuitions", () => {
  assert.equal(T.headline([perDay(days(12))]), "Rafi owes you ৳3,000.");
  assert.equal(T.headline([perDay(days(14))]), "Rafi owes you ৳3,000.");
  assert.equal(T.headline([perDay(days(9))]), "Rafi pays in 3 days.");
  assert.equal(T.headline([perDay(days(12), 12345.5, 12)]), "Rafi owes you ৳1,48,146.");
});

test("tuitions saved before per-day existed still count per cycle", () => {
  const old = JSON.parse('{"id":"old1","name":"Mitu","amount":5000,"cycleDays":12,"currentDates":[],"paidDates":[],"history":[]}');
  old.currentDates = days(12);
  assert.equal(T.headline([old]), "Mitu owes you ৳5,000.");
  assert.equal(T.settleCycle(old, "2026-11-12"), 0);
  assert.equal(old.history[0].amount, 5000);
});

// Month-day basis: days taught in earlier calendar months are due; the count restarts each month.
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const now = new Date();
const monthDays = (offset, n) => Array.from({ length: n }, (_, i) => ymd(new Date(now.getFullYear(), now.getMonth() + offset, i + 1)));
const monthly = (marked, rate = 1000) => ({ ...tuition(marked), billing: "month", amount: rate, cycleDays: 0 });

test("month-day basis: 9 days taught last month come to 9000 and the count restarts", () => {
  const t = monthly([...monthDays(-1, 9), ...monthDays(0, 2)]);
  assert.equal(T.headline([t]), "Rafi owes you ৳9,000.");
  T.settleCycle(t, ymd(now));
  assert.equal(t.history[0].amount, 9000);
  assert.equal(t.history[0].days, 9);
  assert.deepEqual(plain(t.currentDates), monthDays(0, 2));
  assert.equal(T.headline([t]), "None yet.");
});

test("month-day basis: a month with no classes and a first-of-month day owe nothing", () => {
  assert.equal(T.headline([monthly([])]), "None yet.");
  assert.equal(T.headline([monthly(monthDays(0, 3))]), "None yet.");
  assert.equal(T.headline([monthly([...monthDays(-1, 1), ...monthDays(0, 3)])]), "Rafi owes you ৳1,000.");
});

test("per-day over a cycle stays 12000 for 12 taught days, even across months", () => {
  const t = perDay(monthDays(-1, 8).concat(monthDays(0, 4)), 1000, 12);
  assert.equal(T.headline([t]), "Rafi owes you ৳12,000.");
});

test("month-day basis: days from two unpaid months still add up until they are paid", () => {
  const t = monthly([...monthDays(-2, 5), ...monthDays(-1, 4), ...monthDays(0, 2)]);
  assert.equal(T.headline([t]), "Rafi owes you ৳9,000.");
  T.settleCycle(t, ymd(now));
  assert.equal(t.history[0].amount, 9000);
  assert.deepEqual(plain(t.currentDates), monthDays(0, 2));
});
