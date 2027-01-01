(function (window) {
  "use strict";

  const storageKey = "bsd_planner_tools_v1";
  const defaults = { classes: false, tests: false, assignments: false, tuitions: false };
  const byId = id => document.getElementById(id);
  const dateAt = (date, time = "12:00") => new Date(date + "T" + time).getTime();

  function dateString(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return date.getFullYear() + "-" + month + "-" + day;
  }

  const core = window.PlannerBlood;
  const view = window.PlannerView;
  const ptAsk = (part, data) => view.ask("plannerTools", { part, ...data });
  const ptMsg = key => ptAsk("message", { key });
  const shiftDate = (date, days) => core.records(core.shift_day, { date, days });
  const weekStart = date => core.records(core.shift_day, { date, week: true });

  function dateLabel(date) {
    return new Date(dateAt(date)).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }

  const calendarValue = (value, length) => typeof value === "string" && value.length === length &&
    core.records(core.valid_calendar, value);
  const validDate = value => calendarValue(value, 10);
  const validTime = value => calendarValue(value, 5);

  function normalize(raw) {
    const picks = core.records(core.planner_preferences, raw);
    return {
      changes: picks.changes.map(i => raw.changes[i]),
      plans: picks.plans.map(({ index, done }) => ({ ...raw.plans[index], done })),
      grades: picks.grades.map(i => {
        const { ctPoints, ...row } = raw.grades[i];
        return row;
      }),
      reminders: picks.reminders
    };
  }

  let state;
  try { state = normalize(JSON.parse(window.BSDStore?.getItem(storageKey) || "null")); }
  catch { state = normalize(); }

  function put(next) {
    try {
      BSDStore.setItem(storageKey, JSON.stringify(next));
      state = next;
      return true;
    } catch {
      const status = byId("status");
      if (status) status.textContent = ptMsg("saveError");
      return false;
    }
  }

  function upsert(field, key, entry, skipUnchanged = false) {
    const items = state[field];
    const keep = core.records(core.retain_indices, { field, items, ids: [], ...key });
    if (!keep) return false;
    if (skipUnchanged && keep.length === items.length) return true;
    const list = keep.map(i => items[i]);
    if (entry) list.push(entry);
    return put({ ...state, [field]: list });
  }

  // A weekly class outside the term's class dates is not held. One-day classes always are.
  const isHeld = (item, sem, date, dates) => Boolean(item.date) || !window.TermCalendar || window.TermCalendar.isClassDay(sem, date, dates);

  // A one-day change belongs to a date the class is on. After a weekday change the old ones no longer do.
  const changeFits = (item, change) => core.records(core.fits_change, {
    date: item.date, day: item.day, originalDate: change.originalDate
  });

  function occurrenceList(routine, sem, date, allChanges = state.changes, dates) {
    const turn = window.TermCalendar ? window.TermCalendar.classTurn(sem, date, dates) : -1;
    const plan = core.records(core.routine_occurrences, { routine, sem, date, changes: allChanges, turn });
    return expandSchedule(plan, routine, date, allChanges);
  }

  function expandSchedule(plan, routine, date, allChanges) {
    // Source indices preserve extra course metadata and the original host field types.
    return plan.map(({ row, change, day }) => change === null
      ? { ...routine[row], originalDate: date, date }
      : { ...routine[row], ...allChanges[change], day, moved: true });
  }

  function weekBoard({ routine, sem }, today) {
    const periods = window.TermCalendar?.rowsFor(sem) || [];
    const changes = state.changes;
    const result = core.records(core.week_board, { today, routine, sem, changes, periods });
    const days = result.days.map(({ date, entries }) => ({
      date, classes: expandSchedule(entries, routine, date, changes)
    }));
    return { days, from: result.first, to: result.last, count: result.count, picked: result.picked };
  }

  function saveOccurrence(sem, id, date, fields) {
    return upsert("changes", { sem, ids: [id], originalDate: date },
      fields && { ...fields, sem, id, originalDate: date });
  }

  function discardOccurrences(sem, ids, items) {
    if (!items) return upsert("changes", { sem, ids }, null, true);
    // A routine edit writes both lists together, so only prepare the retained rows here.
    return core.records(core.retain_indices, { field: "changes", items, sem, ids })?.map(i => items[i]);
  }

  const eventKey = event => event.slotKey || event.id;
  function eventQueue(snapshot, today) {
    return core.records(core.event_queue, {
      today, events: snapshot.events, marks: snapshot.marks || [], assignments: snapshot.assignments || [],
      labs: [...(window.Sessional?.doneKeys(snapshot.sem) || [])]
    });
  }

  function pendingEvents(snapshot) {
    return eventQueue(snapshot, "").pending.map(i => snapshot.events[i]);
  }

  function assessmentQueue(snapshot, today) {
    const { late, upcoming, unmarked } = eventQueue(snapshot, today);
    const source = index => snapshot.events[index];
    return { late: late.map(source), upcoming: upcoming.map(source), unmarked: unmarked.map(source) };
  }

  function classHorizon(snapshot, now, include) {
    const { routine, sem } = snapshot;
    const changes = state.changes;
    const milliseconds = ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
    const periods = window.TermCalendar?.rowsFor(sem) || [];
    const plan = core.records(core.class_horizon, { routine, sem, changes, today: dateString(now), milliseconds, periods, include });
    const source = row => expandSchedule([row.entry], routine, row.date, changes)[0];
    return { ...plan, next: plan.next && source(plan.next), classes: plan.classes.map(source) };
  }

  const nextClass = (snapshot, now) => classHorizon(snapshot, now, false).next;

  function assistantContext(snapshot) {
    const now = new Date();
    const today = dateString(now);
    const { through, next, classes, count } = classHorizon(snapshot, now, true);
    const queue = eventQueue(snapshot, today);
    const short = value => String(value || "").slice(0, 100);
    const classRecord = entry => ({
      course: short(entry.course), date: entry.date, start: entry.start, end: entry.end,
      room: short(entry.place), moved: !!entry.moved, extra: !!entry.extra
    });
    const deadlines = queue.deadlines.map(i => snapshot.events[i]).map(event => ({
      course: short(event.course), title: short(event.title), kind: event.type,
      date: event.date, time: event.time, room: short(event.place)
    }));
    return {
      semester: snapshot.sem, today, localTime: now.toTimeString().slice(0, 5), through,
      nextClass: next ? classRecord(next) : null, classes: classes.map(classRecord), classCount: count,
      deadlines, deadlineCount: queue.deadline_count
    };
  }

  function renderToday(snapshot) {
    const now = new Date();
    const today = dateString(now);
    const next = nextClass(snapshot, now);
    byId("today-date").textContent = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    byId("today-next").textContent = view.ask("nextClass", { next, today });
    window.PlannerDashboard?.render(snapshot, today, pendingEvents(snapshot));
  }

  // The class running at that minute, or else the next one in the list.
  function classNow(entries, date, time) {
    const result = core.records(core.class_now, { entries, date, time });
    return result && { entry: entries[result.index], on: result.on };
  }

  function renderChanges(snapshot, start) {
    const end = shiftDate(start, 6);
    const within = date => date >= start && date <= end;
    const list = byId("routine-changes");
    const changes = state.changes.filter(x => x.sem === snapshot.sem && (within(x.originalDate) || within(x.date)))
      .sort((a, b) => a.originalDate.localeCompare(b.originalDate))
      .map(change => {
        const base = snapshot.routine.find(x => x.id === change.id);
        if (!base || !changeFits(base, change)) return null;
        return { id: base.id, course: base.course, originalDate: change.originalDate, baseStart: base.start,
          cancelled: !!change.cancelled, date: change.date, start: change.start, place: change.place || "" };
      }).filter(Boolean);
    const drawn = ptAsk("changes", { changes });
    view.draw(list, drawn.items, ([op, id, origDate]) => {
      if (op === "restore" && saveOccurrence(snapshot.sem, id, origDate, null)) {
        document.dispatchEvent(new Event("planner:routine-changed"));
      }
    });
    byId("routine-changes-wrap").hidden = drawn.hidden;
  }

  function fillGradeInputs(snapshot) {
    const course = byId("grade-course").value;
    const config = state.grades.find(x => x.sem === snapshot.sem && x.course === course);
    const slots = snapshot.courses.find(c => c.code === course);
    const drawn = ptAsk("gradeInputs", { bestCt: config?.bestCt || 0, ctCount: slots?.ctCount || 0 });
    byId("grade-best").value = drawn.bestCt;
    byId("grade-settings").hidden = drawn.hideSettings;
  }

  function courseMarkSummary(course, marks, bestCt) {
    const ct = course.ctCount || 0, lab = course.labCount || 0;
    const slots = new Map();
    for (let i = 1; i <= ct; i++) slots.set(course.code + "::ct::" + i, i);
    for (let i = 1; i <= lab; i++) slots.set(course.code + "::lab::" + i, -i);
    const fields = ["earned", "total", "ungradedCt", "ungradedLab", "countedCt", "adjustedEarned", "adjustedTotal"];
    const scratch = 2 * (ct + lab);
    const offset = fields.length + scratch;
    const math = window.PlannerBlood;
    return math.withNumbers(offset + marks.length * 3, (ptr, values) => {
      let n = 0;
      for (const mark of marks) {
        if (!Number.isFinite(mark.earned) || !Number.isFinite(mark.total)) continue;
        values[offset + n++] = mark.earned;
        values[offset + n++] = mark.total;
        values[offset + n++] = slots.get(mark.slotKey) || 0;
      }
      const bytes = values.BYTES_PER_ELEMENT;
      math.mark_summary(ptr + offset * bytes, n, ct, lab, bestCt || ct,
        ptr, fields.length, ptr + fields.length * bytes, scratch);
      return Object.fromEntries(fields.map((key, i) => [key, values[i]]));
    });
  }

  // Score each remaining CT needs (same fraction on each) for the best-N CT average to reach target.
  // scores: fractions 0..1 of graded CTs; target: percent. Average is over the N counted CTs.
  function ctTargetPlan(scores, ctCount, bestCt, target, remainingTotal) {
    return window.PlannerBlood.ask("ct_pace", "scores", { scores, ctCount, bestCt, target, remainingTotal });
  }

  function formatPlan(plan, fmt) {
    if (!plan || !fmt) return undefined;
    return {
      target: fmt(plan.target),
      best: plan.best !== undefined ? fmt(plan.best) : "",
      needMarks: plan.needMarks !== undefined ? fmt(plan.needMarks) : "",
      total: plan.total !== undefined ? fmt(plan.total) : "",
      needPct: plan.needPct !== undefined ? fmt(Math.ceil(plan.needPct)) : "",
    };
  }

  function ctTargetText(plan, fmt) {
    return ptAsk("ctTargetText", { plan, formatted: formatPlan(plan, fmt) });
  }

  function renderCtTarget(snapshot, course, marks, grade) {
    const box = byId("ct-target");
    if (!box) return;
    const plan = course?.ctCount ? window.PlannerBlood.ask("ct_pace", "course", {
      marks, course: course.code, ctCount: course.ctCount, bestCt: grade?.bestCt, target: grade?.ctTarget,
    }) : null;
    const fmt = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    const drawn = ptAsk("ctTarget", { ctCount: course?.ctCount || 0, plan, formatted: formatPlan(plan, fmt) });
    box.hidden = drawn.hidden;
    if (drawn.hidden || drawn.skip) return;
    const select = byId("ct-target-level");
    view.replace(select, drawn.options, () => {});
    select.value = drawn.value;
    const out = byId("ct-target-result");
    out.dataset.status = drawn.status;
    out.textContent = drawn.text;
  }

  function renderGrades(snapshot) {
    const select = byId("grade-course");
    const courses = ptAsk("gradeCourses", { courses: snapshot.courses, previous: select.value });
    view.replace(select, courses.options, () => {});
    select.value = courses.value;
    const course = snapshot.courses.find(c => c.code === select.value);
    if (!course) return;
    const grade = state.grades.find(x => x.sem === snapshot.sem && x.course === course.code);
    const marks = snapshot.marks.filter(x => x.course === course.code);
    const result = courseMarkSummary(course, marks, grade?.bestCt);
    const fmt = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
    const formatted = {
      earned: fmt(result.earned), total: fmt(result.total),
      adjustedEarned: fmt(result.adjustedEarned), adjustedTotal: fmt(result.adjustedTotal),
    };
    const markFormatted = marks.map(m => ({ earned: fmt(m.earned), total: fmt(m.total) }));
    const rows = ptAsk("gradeSummary", { result, bestCt: grade?.bestCt || 0, marks, formatted, markFormatted });
    view.draw(byId("grade-summary"), rows, () => {});
    renderCtTarget(snapshot, course, marks, grade);
  }

  let delivered = {};
  const pending = new Set();
  const sentKey = "bsd_planner_reminders_sent_v1";
  try { delivered = JSON.parse(window.BSDStore?.getItem(sentKey) || "null") || {}; }
  catch { /* Start a new delivery log if the local entry is unreadable. */ }

  async function sendReminder(body) {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) throw new Error(ptMsg("noDesktopNotify"));
    await invoke("show_planner_reminder", { body: body.slice(0, 300) });
  }

  function dueReminders(snapshot, tuitions, now) {
    const flags = state.reminders;
    if (!Object.values(flags).some(Boolean)) return [];
    const today = dateString(now);
    const rows = [];
    // Serialize the same key tuples as existing delivery logs. Epoch times and
    // localized date labels come from the host, including time-zone transitions.
    if (flags.classes) {
      for (const date of [today, shiftDate(today, 1)]) {
        for (const entry of occurrenceList(snapshot.routine, snapshot.sem, date)) {
          rows.push({
            kind: "class", id: "class:" + JSON.stringify([snapshot.sem, entry.id, entry.originalDate, date, entry.start, entry.place]),
            start: dateAt(date, entry.start), course: entry.course, time: entry.start, place: entry.place, moved: !!entry.moved
          });
        }
        for (const change of state.changes) {
          if (change.sem !== snapshot.sem || change.originalDate !== date) continue;
          const base = snapshot.routine.find(x => x.id === change.id);
          if (!base) continue;
          rows.push({
            kind: "change", id: "change:" + JSON.stringify([snapshot.sem, change.id, date, change.cancelled, change.date, change.start, change.place]),
            start: dateAt(date, base.start), course: base.course, original: base.start, cancelled: !!change.cancelled,
            held: isHeld(base, snapshot.sem, date), same: change.date === date, label: change.date && dateLabel(change.date),
            time: change.start, place: change.place
          });
        }
      }
    }
    if (flags.tests || flags.assignments) {
      for (const event of pendingEvents(snapshot)) {
        rows.push({
          kind: "event", id: "event:" + JSON.stringify([snapshot.sem, eventKey(event), event.date, event.time, event.place]),
          type: event.type, start: dateAt(event.date, validTime(event.time) ? event.time : "09:00"),
          until: dateAt(event.date, "23:59"), course: event.course, title: event.title, time: event.time, place: event.place
        });
      }
    }
    if (flags.tuitions) {
      for (const tuition of tuitions) {
        rows.push({
          kind: "tuition", id: "tuition:" + JSON.stringify([tuition.id, tuition.history?.length ?? 0]),
          name: tuition.name, count: tuition.currentDates?.length, cycle: tuition.cycleDays
        });
      }
    }
    return core.records(core.reminders, { rows, flags, now: now.getTime() });
  }

  function checkReminders(snapshot) {
    const now = new Date();
    for (const reminder of dueReminders(snapshot, window.TUITIONS?.getAll() || [], now)) {
      if (Object.hasOwn(delivered, reminder.id) || pending.has(reminder.id)) continue;
      pending.add(reminder.id);
      sendReminder(reminder.text).then(() => {
        delivered[reminder.id] = Date.now();
        const timestamp = Date.now();
        for (const [id, sent] of Object.entries(delivered)) {
          if (core.expired_reminder(id.startsWith("tuition:"), Number(sent), timestamp)) delete delivered[id];
        }
        try { BSDStore.setItem(sentKey, JSON.stringify(delivered)); }
        catch { /* Deduplicate in memory if desktop storage is full. */ }
      }).catch(error => {
        byId("reminder-feedback").textContent = window.PLANNER_WEB ? String(error?.message || error) : ptMsg("reminderFailed");
      }).finally(() => pending.delete(reminder.id));
    }
  }

  function refreshSettings() {
    for (const field of Object.keys(defaults)) byId("reminders-" + field).checked = state.reminders[field];
  }

  function init(getSnapshot) {
    refreshSettings();
    byId("grade-course").addEventListener("change", () => {
      const snapshot = getSnapshot();
      fillGradeInputs(snapshot);
      renderGrades(snapshot);
    });
    byId("grade-settings").addEventListener("submit", event => {
      event.preventDefault();
      const snapshot = getSnapshot();
      const course = byId("grade-course").value;
      const bestCt = +byId("grade-best").value;
      const current = state.grades.find(x => x.sem === snapshot.sem && x.course === course);
      if (upsert("grades", { sem: snapshot.sem, course }, { ...current, sem: snapshot.sem, course, bestCt })) {
        renderGrades(snapshot);
      }
    });
    byId("ct-target-level").addEventListener("change", () => {
      const snapshot = getSnapshot();
      const course = byId("grade-course").value;
      const current = state.grades.find(x => x.sem === snapshot.sem && x.course === course);
      const ctTarget = +byId("ct-target-level").value;
      if (upsert("grades", { sem: snapshot.sem, course },
        { bestCt: 0, ...current, sem: snapshot.sem, course, ctTarget })) renderGrades(snapshot);
    });
    for (const field of Object.keys(defaults)) {
      const box = byId("reminders-" + field);
      box.addEventListener("change", () => {
        if (put({ ...state, reminders: { ...state.reminders, [field]: box.checked } })) checkReminders(getSnapshot());
        else refreshSettings();
      });
    }
    byId("reminder-test").addEventListener("click", async () => {
      const feedback = byId("reminder-feedback");
      try {
        await sendReminder(ptMsg(window.PLANNER_WEB ? "testReadyWeb" : "testReadyDesktop"));
        feedback.textContent = ptMsg("testSent");
      } catch (error) {
        feedback.textContent = window.PLANNER_WEB ? String(error?.message || error) : ptMsg("testFailed");
      }
    });
    const tick = () => {
      const snapshot = getSnapshot();
      renderToday(snapshot);
      checkReminders(snapshot);
    };
    window.addEventListener("focus", tick);
    setInterval(tick, 30_000);
  }

  window.PlannerTools = {
    dateString, validDate, shiftDate, weekStart, weekBoard, dateLabel, changeFits, occurrenceList, saveOccurrence, discardOccurrences,
    assistantContext, assessmentQueue, renderToday, renderChanges, classNow, renderGrades, fillGradeInputs, ctTargetPlan, ctTargetText, init, checkReminders,
    getBackup: () => state,
    assistantChangesStorage: storageKey,
    adoptAssistantChanges: changes => { state = { ...state, changes }; },
    restoreBackup: data => {
      if (put(normalize(data))) refreshSettings();
    },
  };
})(typeof window === "undefined" ? globalThis : window);
