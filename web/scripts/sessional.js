(function () {
  "use strict";

  // Sessional (lab) work and class attendance, kept for every semester in one key.
  // Shapes: context/data-model.md. Rules and their sources: context/sessional.md.
  const storageKey = "bsd_sessional_v1";
  const { ask, draw, mount } = window.PlannerView;
  const { kinds: KINDS, statuses: STATUSES } = ask("sessLabels", {});
  const reply = (action, data) => ask("sessReply", { action, ...data });

  // Confirmed by the BUET EEE UG OBE curriculum (2023): theory courses give 10% to class
  // participation, and attendance is recorded every class. Some courses let up to 3 classes
  // missed for a valid reason (with an email to the teacher) be considered.
  // GUESS (not in the curriculum; from other BUET department rule pages): 60% minimum
  // attendance and the 10-mark band table below. Late counts as attended (guess).
  const math = window.PlannerBlood;
  const RULES = {
    minPct: math.attendance_minimum(),
    excusedLimit: math.excused_limit(),
    bands: Array.from({ length: 7 }, (_, i) => {
      const floor = math.attendance_floor(i);
      return [floor, math.attendance_marks(floor)];
    }),
    guessed: ["minPct", "bands", "late"]
  };

  // Distribution of marks per sessional course, from the 2023 curriculum.
  const WEIGHTS = window.PlannerBlood.ask("screen_tool", "fixed", { name: "sessionalWeights" });

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const normalize = raw => math.records(math.normalize_labs, raw);
  const views = new Map();

  let state;
  try { state = normalize(JSON.parse(BSDStore.getItem(storageKey))); }
  catch { state = normalize(); }

  function put(next) {
    try {
      BSDStore.setItem(storageKey, JSON.stringify(next));
      state = next;
      views.clear();
      return true;
    } catch {
      const status = document.getElementById("status");
      if (status) status.textContent = reply("save");
      return false;
    }
  }

  function courseView(sem, course) {
    const key = JSON.stringify([sem, course]);
    if (!views.has(key)) views.set(key, math.records(math.lab_view, { book: state, sem, course }));
    return views.get(key);
  }

  const attendanceFor = (sem, course) => courseView(sem, course).attendance.slice();
  // Linked mark and event edits compare the source row by reference.
  const workFor = (sem, course) => courseView(sem, course).work.map(index => state.work[index]);
  const workKey = item => item.course + "::sess::" + item.id;

  function edit(op, args) {
    const change = math.records(math.edit_labs, { book: state, op, args });
    return change && put(change.book) ? change : null;
  }

  function setAttendance(sem, course, date, status) {
    if (status === undefined) return false;
    return !!edit("attendance", { id: uid(), sem, course, date, status });
  }

  const bandMarks = pct => math.attendance_marks(pct);

  // Excused classes beyond the limit count as absences; excused ones within it leave the
  // count of held classes.
  function attendanceSummary(sem, course) {
    const { attendance, counts } = courseView(sem, course);
    return math.withNumbers(6, (ptr, values) => {
      const code = math.attendance(...counts,
        RULES.excusedLimit, RULES.minPct, ptr, values.length);
      const [held, attended, absent, excused, pct, canMiss] = values;
      return { recorded: attendance.length, held, attended, absent, excused, pct: held ? pct : null,
        marks: held ? bandMarks(pct) : null, level: ["none", "risk", "warn", "ok"][code], canMiss: held ? canMiss : null };
    });
  }

  function addWork(fields) {
    return edit("add", { ...fields, id: uid() })?.item ?? null;
  }

  function updateWork(id, fields = {}) {
    // JSON would silently turn non-finite numbers into null and omit undefined.
    for (const key of ["earned", "total"]) {
      if (Object.hasOwn(fields, key) && fields[key] !== null && !Number.isFinite(fields[key])) return null;
    }
    for (const key of ["date", "title", "kind"]) {
      if (Object.hasOwn(fields, key) && typeof fields[key] !== "string") return null;
    }
    return edit("update", { id, fields })?.item ?? null;
  }

  const removeWork = id => edit("remove", { id })?.item ?? null;
  const doneKeys = sem => new Set(math.records(math.lab_view, { book: state, sem, keys: true }));
  const workSummary = (sem, course) => ({ ...courseView(sem, course).summary });

  // Event type for Today and reminders: reports behave like assignments (can go overdue).
  const eventType = kind => kind === "report" ? "assignment" : "lab";

  /* ── Rendering (inside a course card on the Assessments tab) ── */

  // The parent rebuilds all course cards after an attendance or work edit.
  const drafts = new Map();

  function renderCourse(card, hooks) {
    const { sem, course: { code }, sessional, syncEvent, syncMark, refresh, setStatus } = hooks;
    const key = JSON.stringify([sem, code]);
    const draft = drafts.get(key) || { edits: new Map() };
    const work = workFor(sem, code);
    function page() {
      return ask("sessional", {
        sessional, day: draft.day ?? hooks.today, draft: draft.add, statuses: STATUSES,
        sum: attendanceSummary(sem, code), minimum: RULES.minPct, history: attendanceFor(sem, code),
        work: work.map(item => ({ ...item, key: workKey(item), ...draft.edits.get(item.id) })),
      });
    }
    const wrap = mount(card, page(), run);
    const redraw = () => draw(wrap, page()[2], run);

    function addFields(row) {
      const [kind, title, date] = row.children;
      return { kind: kind.value, title: title.value, date: date.value };
    }

    function fields(row) {
      const [done, title, date, earned, total] = row.querySelectorAll("input");
      return { done: done.checked, title: title.value, date: date.value, earned: earned.value, total: total.value };
    }

    wrap.addEventListener("input", ({ target }) => {
      const add = target.closest(".sess-add"), row = target.closest(".sess-work-row");
      if (add) draft.add = addFields(add);
      if (row) {
        const item = work.find(w => workKey(w) === row.dataset.slot);
        if (item) {
          const { title, date, done, earned, total } = fields(row);
          const changes = target.type === "number" ? { earned, total } : { title, date, done };
          draft.edits.set(item.id, { ...draft.edits.get(item.id), ...changes });
        }
      }
      drafts.set(key, draft);
    });

    function run([action, id], { target }) {
      if (action === "day") {
        draft.day = target.value;
        redraw();
        return;
      }
      if (action === "mark") {
        const day = wrap.querySelector(".sess-att-row input").value;
        const ok = setAttendance(sem, code, day, id);
        setStatus(reply("mark", { code, day, status: id, ok }));
        if (ok) { delete draft.day; refresh(); }
        return;
      }
      if (action === "unmark") {
        if (setAttendance(sem, code, id, null)) refresh();
        return;
      }
      if (action === "add") {
        const item = addWork({ sem, course: code, ...addFields(target.parentNode) });
        if (item?.date) syncEvent(workKey(item), code, eventType(item.kind), item.title, item.date, "", "");
        setStatus(reply("add", { ok: !!item, title: item?.title, code }));
        if (item) { delete draft.add; refresh(); }
        return;
      }
      const item = work.find(w => w.id === id);
      if (!item) return;
      const slot = workKey(item);
      const row = target.closest(".sess-work-row");
      const { title, date, done, earned, total } = fields(row);
      if (action === "remove") {
        if (!removeWork(id)) return;
        draft.edits.delete(id);
        syncEvent(slot, code, eventType(item.kind), item.title, "", "", "");
        syncMark(slot, code, item.title, "", "", "");
        refresh();
      } else if (action === "meta") {
        const next = updateWork(id, { title, date, done });
        if (!next) return setStatus(reply("date"));
        Object.assign(item, next);
        const pending = draft.edits.get(id);
        if (pending?.earned !== undefined) draft.edits.set(id, { earned: pending.earned, total: pending.total });
        else draft.edits.delete(id);
        redraw();
        syncEvent(slot, code, eventType(next.kind), next.title, next.date, "", "");
      } else if (action === "score") {
        const outOf = reply("total", { earned, total });
        row.querySelectorAll('input[type="number"]')[1].value = outOf;
        const next = updateWork(id, { earned: earned === "" ? null : Number(earned), total: earned === "" ? null : Number(outOf) });
        if (!next) return setStatus(reply("score"));
        Object.assign(item, next);
        const pending = draft.edits.get(id);
        if (pending?.title !== undefined) draft.edits.set(id, { title: pending.title, date: pending.date, done: pending.done });
        else draft.edits.delete(id);
        syncMark(slot, code, item.title, earned, outOf, item.date);
      }
    }
  }

  window.Sessional = {
    KINDS, STATUSES, RULES, WEIGHTS, storageKey,
    attendanceFor, setAttendance, attendanceSummary, bandMarks,
    workFor, addWork, updateWork, removeWork, workSummary, workKey, doneKeys, eventType,
    renderCourse,
    getBackup: () => state,
    restoreBackup: data => put(normalize(data))
  };
})();
