/* Calendar events (RFC 5545) for Google Calendar from BUET EEE Workspace (Asia/Dhaka, UTC+06:00). */
(function () {
  "use strict";

  const UTC_OFFSET_MINUTES = 360; // Asia/Dhaka
  const LISTS = ["routine", "events", "marks", "assignments", "changes", "sessionalWork", "courses"];
  const core = window.PlannerBlood;
  const errText = key => window.PlannerView.ask("calendarSync", { key });

  const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const withLists = data => ({ ...data, ...Object.fromEntries(LISTS.map(key => [key, Array.isArray(data[key]) ? data[key] : []])) });
  const icsText = op => text => core.records(core.ics_text, { op, text: String(text ?? "") });

  function dhakaToday() {
    return new Date(Date.now() + UTC_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
  }

  function formatUtcStamp(input) {
    if (typeof input === "string" && /^\d{8}T\d{6}Z$/.test(input.trim())) return input.trim();
    const date = input === undefined || input === null || input === "" ? new Date() : input;
    if (typeof date?.toISOString !== "function") throw new Error(errText("dtstampType"));
    if (Number.isNaN(date.getTime())) throw new Error(errText("dtstampInvalid"));
    return date.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  }

  function inferTermBounds(data, options = {}) {
    if (data !== null && data !== undefined && !isRecord(data)) throw new Error(errText("dataObject"));
    const bounds = core.records(core.term_bounds, { ...withLists(data || {}), today: options.today || dhakaToday() });
    if (!bounds) throw new Error(errText("boundsUnreadable"));
    return bounds;
  }

  // blood/export.blood writes both the .ics text and the Google events, so they always agree.
  function build(data, options = {}) {
    if (!isRecord(data)) throw new Error(errText("exportObject"));
    const result = core.records(core.calendar_export, {
      data: withLists(data), options, today: options.today || dhakaToday(), stamp: formatUtcStamp(options.dtstamp)
    });
    if (result.error) throw new Error(result.error);
    return result;
  }

  function buildIcs(data, options) {
    const { events, ...file } = build(data, options);
    return file;
  }

  const buildGoogleEvents = (data, options) => build(data, options).events;

  function readActiveData() {
    const sem = window.BUET_CATALOG?.active?.() ||
      (typeof BSDStore !== "undefined" && BSDStore.getItem("bsd_active_sem_v1")) || "L1T1";
    const semMeta = window.BUET_CATALOG?.SEMESTERS?.[sem];
    const state = window.__BSD_TEST__?.getState?.() || { routine: [], events: [], marks: [], assignments: [] };
    const changes = window.PlannerTools?.getBackup?.()?.changes || [];
    const courses = semMeta?.courses || [];
    const sessionalWork = window.Sessional
      ? courses.flatMap(c => window.Sessional.workFor(sem, c.code) || [])
      : [];
    return {
      sem,
      semLabel: semMeta?.label || sem,
      courses,
      routine: state.routine || [],
      events: state.events || [],
      marks: state.marks || [],
      assignments: state.assignments || [],
      changes,
      classDates: window.TermCalendar?.classDates(sem),
      sessionalWork,
    };
  }

  window.CalendarSync = Object.freeze({
    inferTermBounds,
    foldLine: icsText("fold"),
    escapeText: icsText("escape"),
    unescapeText: icsText("unescape"),
    buildIcs,
    buildGoogleEvents,
    googleEventsForActiveTerm: () => buildGoogleEvents(readActiveData()),
  });
})();
