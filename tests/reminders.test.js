"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const sentKey = "bsd_planner_reminders_sent_v1";
const date = "2027-01-02";
const routine = [{ id: "a", day: 6, course: "EEE 205", start: "10:00", end: "10:50", place: "R1" }];
const snapshot = { sem: "L2T2", routine, assignments: [], marks: [], events: [] };
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(reminders, changes = [], pay = [], delivered = {}) {
  let time = new Date(date + "T09:45:00").getTime(), fail = false;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [time])); }
    static now() { return time; }
  }
  const calls = [];
  const { window } = boot({
    scripts: ["bsd-store.js", "planner-tools.js"],
    storage: { bsd_planner_tools_v1: JSON.stringify({ changes, reminders }), [sentKey]: JSON.stringify(delivered) },
    globals: {
      Date: Clock, TUITIONS: { getAll: () => pay },
      __TAURI__: { core: { invoke: async (cmd, { body }) => {
        assert.equal(cmd, "show_planner_reminder");
        calls.push(body);
        if (fail) throw Error("notification rejected");
      } } }
    }
  });
  return {
    calls,
    check: (at, data = snapshot) => {
      time = new Date(date + "T" + at).getTime();
      window.PlannerTools.checkReminders(data);
    },
    fail(value) { fail = value; },
    log: () => JSON.parse(window.BSDStore.getItem(sentKey))
  };
}

test("class delivery retries on rejection and deduplicates during and after the invocation", async () => {
  const h = setup({ classes: true });
  h.check("09:44:59");
  assert.equal(h.calls.length, 0);
  h.fail(true);
  h.check("09:45:00");
  h.check("09:45:00");
  await flush();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.log(), {});
  h.fail(false);
  h.check("10:05:00");
  await flush();
  h.check("10:05:00");
  assert.deepEqual(h.calls, Array(2).fill("Class starting · EEE 205 at 10:00 in R1"));
  assert.deepEqual(Object.keys(h.log()), ["class:" + JSON.stringify(["L2T2", "a", date, date, "10:00", "R1"])]);
  const expired = setup({ classes: true });
  expired.check("10:05:01");
  assert.equal(expired.calls.length, 0);
});

test("a cancellation suppresses the regular reminder, a same-day move uses the new time", async () => {
  const base = { id: "a", sem: "L2T2", originalDate: date };
  const cancelled = setup({ classes: true }, [{ ...base, cancelled: true }]);
  cancelled.check("09:45");
  assert.deepEqual(cancelled.calls, ["EEE 205 at 10:00 has been cancelled."]);
  const moved = setup({ classes: true }, [{ ...base, date, start: "12:00", end: "12:50", place: "R2" }]);
  moved.check("09:45");
  moved.check("11:45");
  await flush();
  assert.deepEqual(moved.calls, ["Class changed · EEE 205 at 12:00 in R2"]);
});

test("timed tests, untimed deadlines and payment receipts use separate windows", async () => {
  const events = [
    { id: "e", course: "EEE", title: "exam", type: "exam", date, time: "09:00" },
    { id: "s", course: "EEE", title: "sheet", type: "assignment", date },
    { id: "x", course: "EEE", title: "other", type: "note", date }
  ];
  const h = setup({ tests: true, assignments: true, tuitions: true }, [],
    [{ id: "p", name: "Student", currentDates: [date], cycleDays: 1, history: [] }], { "class:old": 1, "tuition:old": 1 });
  h.check("07:59", { ...snapshot, events });
  await flush();
  assert.deepEqual(h.calls, ["Student · tuition payment due"]);
  assert.equal(h.log()["tuition:old"], 1);
  assert.equal(h.log()["class:old"], undefined);
  h.check("08:00", { ...snapshot, events });
  h.check("09:00", { ...snapshot, events });
  await flush();
  assert.deepEqual(h.calls.slice(1), ["EEE · exam at 09:00", "EEE · sheet today"]);
});
