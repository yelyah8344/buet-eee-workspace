"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

function setup(storage = {}) {
  return boot({
    scripts: ["bsd-store.js", "planner-tools.js", "sessional.js", "app.js", "calendar-sync.js"],
    storage,
  });
}

const plain = value => JSON.parse(JSON.stringify(value));
const unfold = ics => ics.replace(/\r\n /g, "").split("\r\n");

test("Google Calendar import preserves Dhaka time, moved classes and all-day deadlines", () => {
  const { window } = setup();
  const events = plain(window.CalendarSync.buildGoogleEvents({
    sem: "L2T2",
    routine: [{ id: "intro", course: "EEE 205", day: 6, start: "10:00", end: "11:00", place: "Lab 1" }],
    changes: [{ id: "intro", originalDate: "2026-12-19", date: "2026-12-20", start: "12:00", end: "13:00" }],
    events: [{ id: "report", course: "EEE 205", type: "assignment", date: "2026-12-24", title: "Report, draft" }],
  }, { termStart: "2026-12-19", termEnd: "2027-01-02" }));
  assert.equal(events.length, 3);
  assert.deepEqual(events[0].start, { dateTime: "2026-12-19T10:00:00+06:00", timeZone: "Asia/Dhaka" });
  assert.equal(events[0].recurrence[1], "EXDATE;TZID=Asia/Dhaka:20261219T100000");
  assert.equal(events[1].start.dateTime, "2026-12-20T12:00:00+06:00");
  assert.equal(events[2].summary, "EEE 205: Report, draft");
  assert.deepEqual(events[2].end, { date: "2026-12-25" });
});

test("RFC 5545 text escaping, unescaping, and 75-octet UTF-8 line folding round-trip cleanly", () => {
  const { window } = setup();
  const cs = window.CalendarSync;

  const raw = "Lab; Report, Part 1\\2\nRoom 301";
  const escaped = cs.escapeText(raw);
  assert.equal(escaped, "Lab\\; Report\\, Part 1\\\\2\\nRoom 301");
  assert.equal(cs.unescapeText(escaped), raw);

  // 80 ASCII chars must fold at 75 octets.
  const longAscii = "SUMMARY:" + "A".repeat(72);
  const foldedAscii = cs.foldLine(longAscii);
  const asciiParts = foldedAscii.split("\r\n");
  assert.equal(asciiParts.length, 2);
  assert.equal(Buffer.byteLength(asciiParts[0]), 75);
  assert.equal(asciiParts[1], " " + "A".repeat(5));

  // Multi-byte UTF-8 (3 bytes per Bengali character) must never split a character across lines.
  const bengaliLine = "SUMMARY:" + "ক".repeat(30); // 8 + 90 = 98 UTF-8 bytes
  const foldedUtf8 = cs.foldLine(bengaliLine);
  for (const part of foldedUtf8.split("\r\n")) {
    assert.ok(Buffer.byteLength(part) <= 75, "Line exceeded 75 octets: " + Buffer.byteLength(part));
    assert.ok(!part.includes("\uFFFD"), "Line split a UTF-8 character");
  }
  assert.deepEqual(unfold(foldedUtf8), [bengaliLine]);
});

test("inferTermBounds derives term window from known semester dates or 16-week default", () => {
  const { window } = setup();
  const cs = window.CalendarSync;

  // Empty data: Tue 2026-12-15 -> BUET week starts Sat 2026-12-12, +111 days = Fri 2027-04-02 (112 days inclusive).
  const emptyBounds = cs.inferTermBounds({ sem: "L2T2" }, { today: "2026-12-15" });
  assert.equal(emptyBounds.termStart, "2026-12-12");
  assert.equal(emptyBounds.termEnd, "2027-04-02");
  assert.equal((Date.parse(emptyBounds.termEnd) - Date.parse(emptyBounds.termStart)) / 86400000, 111);
  assert.equal(emptyBounds.source, "default-16-weeks");

  // Known marks + Term Final exam bound the term accurately.
  const knownBounds = cs.inferTermBounds({
    sem: "L2T2",
    marks: [{ date: "2026-09-05" }],
    events: [{ type: "exam", date: "2026-12-28" }],
  }, { today: "2026-10-01" });
  assert.equal(knownBounds.termStart, "2026-09-05");
  assert.equal(knownBounds.termEnd, "2026-12-28");
  assert.equal(knownBounds.source, "inferred-exam");
});

test("buildIcs exports Asia/Dhaka VTIMEZONE, bounded weekly RRULEs, changes, assessments, stable UIDs, and category filters", () => {
  const { window } = setup();
  const cs = window.CalendarSync;

  const data = {
    sem: "L2T2",
    semLabel: "L-2 T-2",
    courses: [
      { code: "EEE 205", name: "Energy Conversion II" },
      { code: "EEE 206", name: "Energy Conversion II Laboratory" },
    ],
    routine: [
      { id: "r-sun", course: "EEE 205", day: 0, start: "09:00", end: "10:00", place: "ECE 301" },
      { id: "r-extra", course: "EEE 205", day: 5, start: "11:00", end: "12:00", place: "ECE 302", extra: true, date: "2026-09-18" },
    ],
    changes: [
      { sem: "L2T2", id: "r-sun", originalDate: "2026-09-13", cancelled: true },
      { sem: "L2T2", id: "r-sun", originalDate: "2026-09-20", date: "2026-09-21", start: "10:00", end: "11:00", place: "ECE 401" },
    ],
    events: [
      { id: "e-ct", slotKey: "EEE 205::ct::1", course: "EEE 205", type: "ct", title: "CT 1", date: "2026-09-10", time: "10:00", place: "ECE 301" },
      { id: "e-exam", course: "EEE 205", type: "exam", title: "Term Final", date: "2026-09-26", time: "09:00", place: "Exam Hall" },
      { id: "e-lab", slotKey: "EEE 206::lab::1", course: "EEE 206", type: "lab", title: "Lab Test 1", date: "2026-09-22", time: "23:45", place: "Machine Lab" },
      { id: "e-other", course: "EEE 205", type: "other", title: "Seminar", date: "2026-09-24", time: "", place: "" },
    ],
    assignments: [
      { id: "a1", course: "EEE 205", title: "Homework 1", date: "2026-09-19", done: false },
    ],
    sessionalWork: [
      { id: "w1", sem: "L2T2", course: "EEE 206", kind: "report", title: "Exp 1 Report", date: "2026-09-25", done: false },
    ],
  };

  const out1 = cs.buildIcs(data, {
    termStart: "2026-09-05",
    termEnd: "2026-09-26",
    dtstamp: "20260901T000000Z",
  });
  const out2 = cs.buildIcs(data, {
    termStart: "2026-09-05",
    termEnd: "2026-09-26",
    dtstamp: "20260910T120000Z",
  });

  // 1 weekly routine + 1 extra + 1 moved + 4 events + 1 assignment + 1 sessional report = 9 VEVENTs
  assert.equal(out1.eventCount, 9);
  assert.deepEqual(plain(out1.countsByCategory), {
    routine: 3, ct: 1, exam: 1, lab: 1, assignment: 2, other: 1,
  });

  // Every line obeys 75-octet folding.
  for (const physicalLine of out1.ics.split("\r\n")) {
    assert.ok(Buffer.byteLength(physicalLine) <= 75, "Line > 75 octets: " + physicalLine);
  }

  const unfolded = unfold(out1.ics);
  assert.ok(unfolded.includes("TZID:Asia/Dhaka"));
  assert.ok(unfolded.includes("TZOFFSETFROM:+0600"));
  assert.ok(unfolded.includes("TZOFFSETTO:+0600"));
  // First Sunday on/after Sat 2026-09-05 is Sun 2026-09-06; 2026-09-26 23:59:59 +06:00 = 2026-09-26 17:59:59Z
  assert.ok(unfolded.includes("DTSTART;TZID=Asia/Dhaka:20260906T090000"));
  assert.ok(unfolded.includes("RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20260926T175959Z"));
  assert.ok(unfolded.includes("EXDATE;TZID=Asia/Dhaka:20260913T090000"));
  assert.ok(unfolded.includes("EXDATE;TZID=Asia/Dhaka:20260920T090000"));
  // Timed durations: CT 30m (10:00->10:30), Exam 180m (09:00->12:00), Lab 60m crossing midnight (23:45->00:45 next day)
  assert.ok(unfolded.includes("DTSTART;TZID=Asia/Dhaka:20260910T100000"));
  assert.ok(unfolded.includes("DTEND;TZID=Asia/Dhaka:20260910T103000"));
  assert.ok(unfolded.includes("DTSTART;TZID=Asia/Dhaka:20260926T090000"));
  assert.ok(unfolded.includes("DTEND;TZID=Asia/Dhaka:20260926T120000"));
  assert.ok(unfolded.includes("DTSTART;TZID=Asia/Dhaka:20260922T234500"));
  assert.ok(unfolded.includes("DTEND;TZID=Asia/Dhaka:20260923T004500"));
  // All-day assignment uses exclusive next day DTEND
  assert.ok(unfolded.includes("DTSTART;VALUE=DATE:20260919"));
  assert.ok(unfolded.includes("DTEND;VALUE=DATE:20260920"));

  // Stable UIDs across re-exports with different DTSTAMPs.
  const uids1 = unfolded.filter(l => l.startsWith("UID:"));
  const uids2 = unfold(out2.ics).filter(l => l.startsWith("UID:"));
  assert.deepEqual(uids1, uids2);
  assert.equal(new Set(uids1).size, 9);

  // Category selection filters properly.
  const filtered = cs.buildIcs(data, {
    termStart: "2026-09-05",
    termEnd: "2026-09-26",
    categories: ["ct", "exam"],
  });
  assert.equal(filtered.eventCount, 2);
  assert.deepEqual(plain(filtered.countsByCategory), {
    routine: 0, ct: 1, exam: 1, lab: 0, assignment: 0, other: 0,
  });
});

test("invalid calendar inputs throw plain-language errors", () => {
  const { window } = setup();
  const cs = window.CalendarSync;

  assert.throws(() => cs.buildIcs(null), /object/);
  assert.throws(() => cs.buildIcs({ sem: "L2T2" }, { termStart: "2026-02-29", termEnd: "2026-03-10" }), /valid calendar date/);
  assert.throws(() => cs.buildIcs({ sem: "L2T2" }, { termStart: "2026-10-10", termEnd: "2026-10-01" }), /on or after/);
  assert.throws(() => cs.buildIcs({ sem: "L2T2" }, { termStart: "2026-01-01", termEnd: "2027-06-01" }), /366 days/);
  assert.throws(() => cs.buildIcs({ sem: "L2T2" }, { termStart: "2026-09-01", termEnd: "2026-09-30", categories: [] }), /at least one category/);
  assert.throws(() => cs.buildIcs({
    sem: "L2T2",
    routine: [{ id: "r", course: "EEE 205", day: 0, start: "10:00", end: "09:00" }],
  }, { termStart: "2026-09-01", termEnd: "2026-09-30" }), /after start time/);
});

test("planner and calendar both ignore legacy moves from a former weekday", () => {
  const routine = [{ id: "r", course: "EEE 205", day: 2, start: "10:00", end: "10:50", place: "" }];
  const changes = [{ sem: "L2T2", id: "r", originalDate: "2027-01-11", date: "2027-01-13", start: "13:00", end: "14:00", place: "" }];
  const { window } = setup({ bsd_planner_tools_v1: JSON.stringify({ changes }) });
  const snapshot = { sem: "L2T2", routine, changes, events: [] };
  const calendar = window.CalendarSync.buildGoogleEvents(snapshot, { termStart: "2027-01-11", termEnd: "2027-01-17" });
  const dates = ["2027-01-11", "2027-01-12", "2027-01-13"];
  const planner = dates.flatMap(date => window.PlannerTools.occurrenceList(routine, "L2T2", date).map(x => date + "T" + x.start));
  assert.deepEqual(planner, ["2027-01-12T10:00"]);
  assert.deepEqual(plain(calendar.map(x => x.start.dateTime.slice(0, 16))), planner);
  const list = { children: [], replaceChildren() {}, append(row) { this.children.push(row); } };
  const byId = window.document.getElementById;
  window.document.getElementById = id => id === "routine-changes" ? list : byId(id);
  window.PlannerTools.renderChanges(snapshot, dates[0]);
  assert.equal(list.children.length, 0);
});
