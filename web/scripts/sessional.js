(function () {
  "use strict";

  // Sessional (lab) work and class attendance, kept for every semester in one key.
  // Shapes: context/data-model.md. Rules and their sources: context/sessional.md.
  const storageKey = "bsd_sessional_v1";
  const KINDS = { report: "Report", quiz: "Lab quiz", viva: "Viva", project: "Project" };
  const STATUSES = { present: "Present", late: "Late", absent: "Absent", excused: "Excused" };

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
  const WEIGHTS = {
    "CSE 110": "Hands-on participation 10% · Lab and home assignments 60% · Quiz 30%",
    "CE 106": "Attendance 10% · Assignment 30% · Class assessment 20% · Quiz 40%",
    "PHY 102": "Class participation 10% · Continuous assessment 70% · Quiz 20%",
    "CHEM 114": "Attendance and class performance 20 · Report 30 · Quiz 40 · Viva 20 · Final 40 (of 150)",
    "EEE 202": "Hardware 50% and simulation 50%; each covers attendance, reports, performance (weights set by instructor)",
    "HUM 272": "Class participation 10% · Continuous assessment 20% · Final 70%",
    "ME 268": "Class participation 10% · Continuous assessment 50% · Final 40%",
    "EEE 304": "Class participation 10% · Reports and performance 10% · Lab test/viva/quiz 30% · Final project 50%",
    "EEE 306": "Class performance 10% · Lab reports 10% · Lab test/viva/quiz 30% · Final project 50%",
    "EEE 310": "Class participation 10% · Lab reports 10% · Lab test/viva/quiz 30% · Final project 50%",
    "EEE 312": "Class participation 10% · Reports and performance 10% · Lab test/viva/quiz 40% · Final project 40%",
    "EEE 316": "Class participation 5% · Lab reports 10% · Sessional performance 15% · Final quiz 25% · Final project 45%",
    "EEE 414": "Class participation 10% · Assignment 20% · Design project 50% · Quiz 20%",
    "EEE 416": "Class participation 10% · Lab reports 10% · Lab test/viva/quiz 30% · Final project 50%"
  };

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
      if (status) status.textContent = "Could not save sessional changes.";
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

  function node(tag, props, children) {
    const element = document.createElement(tag);
    Object.assign(element, props || {});
    for (const child of children || []) if (child) element.appendChild(child);
    return element;
  }

  function input(type, value, props) {
    return node("input", { type, value: value ?? "", ...props });
  }

  function attendanceText(sum) {
    if (sum.pct === null) return sum.recorded ? "Only excused classes so far" : "No classes marked yet";
    const pct = Math.round(sum.pct * 10) / 10;
    return sum.attended + "/" + sum.held + " attended (" + pct + "%) · est. " + sum.marks + "/10 participation" +
      (sum.level === "risk" ? " · below " + RULES.minPct + "%" : " · can miss " + sum.canMiss + " more") +
      (sum.excused ? " · " + sum.excused + " excused" : "");
  }

  // hooks: {sem, course:{code}, sessional:bool, today, syncEvent, syncMark, refresh, setStatus}
  function renderCourse(card, hooks) {
    const { sem, course } = hooks;
    const wrap = node("div", { className: "assess-asgn-wrap sess-wrap" });

    // Attendance (every course)
    wrap.appendChild(node("div", { className: "assess-asgn-heading", textContent: "Attendance" }));
    const sum = attendanceSummary(sem, course.code);
    const line = node("div", { className: "sess-att-summary sess-" + sum.level, textContent: attendanceText(sum) });
    line.title = "Estimate only. 60% minimum and the 10-mark bands are guesses; check your course outline.";
    wrap.appendChild(line);
    const day = input("date", hooks.today, { title: "Class date" });
    const buttons = Object.keys(STATUSES).map(status => {
      const button = node("button", { type: "button", className: "sess-att-btn", textContent: STATUSES[status] });
      button.addEventListener("click", () => {
        if (setAttendance(sem, course.code, day.value, status)) {
          hooks.setStatus(course.code + " " + day.value + ": " + STATUSES[status].toLowerCase() + ".");
          hooks.refresh();
        } else hooks.setStatus("Pick a valid class date first.");
      });
      return button;
    });
    const history = attendanceFor(sem, course.code);
    const showDay = () => {
      const marked = history.find(entry => entry.date === day.value)?.status;
      Object.keys(STATUSES).forEach((status, i) => {
        buttons[i].classList.toggle("is-on", status === marked);
        buttons[i].setAttribute("aria-pressed", String(status === marked));
      });
    };
    day.addEventListener("change", showDay);
    showDay();
    wrap.appendChild(node("div", { className: "sess-att-row" }, [day, ...buttons]));

    if (history.length) {
      const details = node("details", { className: "sess-history" });
      details.appendChild(node("summary", { textContent: "Marked classes (" + history.length + ")" }));
      for (const entry of history.slice().reverse()) {
        const remove = node("button", { type: "button", className: "assess-asgn-del", textContent: "×", title: "Remove" });
        remove.addEventListener("click", () => {
          if (setAttendance(sem, course.code, entry.date, null)) hooks.refresh();
        });
        details.appendChild(node("div", { className: "sess-history-row" }, [
          node("span", { textContent: entry.date + " · " + STATUSES[entry.status] }), remove]));
      }
      wrap.appendChild(details);
    }

    // Lab work (sessional courses only)
    if (hooks.sessional) {
      const heading = node("div", { className: "assess-asgn-heading", textContent: "Lab work" });
      wrap.appendChild(heading);
      for (const item of workFor(sem, course.code)) wrap.appendChild(workRow(item, hooks));
      const kind = node("select", { title: "Kind" }, Object.keys(KINDS).map(k => new Option(KINDS[k], k)));
      const title = input("text", "", { placeholder: "Title (optional)" });
      const due = input("date", "", { title: "Due or held on" });
      const add = node("button", { type: "button", textContent: "+ Lab work" });
      add.addEventListener("click", () => {
        const item = addWork({ sem, course: course.code, kind: kind.value, title: title.value, date: due.value });
        if (!item) { hooks.setStatus("Could not add lab work; check the date."); return; }
        if (item.date) hooks.syncEvent(workKey(item), course.code, eventType(item.kind), item.title, item.date, "", "");
        hooks.setStatus("Added " + item.title + " for " + course.code + ".");
        hooks.refresh();
      });
      wrap.appendChild(node("div", { className: "assess-asgn-add sess-add" }, [kind, title, due, add]));
    }
    card.appendChild(wrap);
  }

  function workRow(item, hooks) {
    const key = workKey(item);
    const row = node("div", { className: "sess-work-row" + (item.done ? " is-done" : "") });
    row.dataset.slot = key;
    const done = input("checkbox", "", { checked: item.done, title: "Mark done" });
    const label = node("span", { className: "sess-kind", textContent: KINDS[item.kind] });
    const title = input("text", item.title, { ariaLabel: "Lab work title" });
    const date = input("date", item.date, { title: item.title + " date" });
    const earned = input("number", item.earned ?? "", { step: "any", min: "0", placeholder: "Score", ariaLabel: item.title + " score" });
    const total = input("number", item.total ?? "", { step: "any", min: "0.01", placeholder: "10", ariaLabel: item.title + " out of" });
    const remove = node("button", { type: "button", className: "assess-asgn-del", textContent: "×", title: "Remove" });

    function saveMeta() {
      const next = updateWork(item.id, { title: title.value, date: date.value, done: done.checked });
      if (!next) { hooks.setStatus("Invalid date."); return; }
      Object.assign(item, next);
      row.classList.toggle("is-done", next.done);
      hooks.syncEvent(key, item.course, eventType(next.kind), next.title, next.date, "", "");
    }
    function saveScore() {
      if (earned.value !== "" && total.value === "") total.value = "10";
      const e = earned.value === "" ? null : Number(earned.value);
      const t = earned.value === "" ? null : Number(total.value);
      if (!updateWork(item.id, { earned: e, total: t })) {
        hooks.setStatus("Invalid mark: score must be between 0 and total.");
        return;
      }
      hooks.syncMark(key, item.course, item.title, earned.value, total.value, item.date);
    }
    done.addEventListener("change", saveMeta);
    title.addEventListener("change", saveMeta);
    date.addEventListener("change", saveMeta);
    earned.addEventListener("change", saveScore);
    total.addEventListener("change", saveScore);
    remove.addEventListener("click", () => {
      if (!removeWork(item.id)) return;
      hooks.syncEvent(key, item.course, eventType(item.kind), item.title, "", "", "");
      hooks.syncMark(key, item.course, item.title, "", "", "");
      hooks.refresh();
    });
    const scores = node("div", { className: "assess-marks-pair" }, [earned, node("span", { textContent: "/" }), total]);
    row.append(node("div", { className: "sess-work-head" }, [done, label, title, remove]),
      node("div", { className: "sess-work-detail" }, [date, scores]));
    return row;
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
