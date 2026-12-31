(function () {
  "use strict";

  var core = window.PlannerBlood;
  var STORAGE_KEY = "bsd_tuitions_v1";
  var tuitions = [];
  var calViews = {}; // per-tuition calendar view month map: id -> { year, month }
  var openPanels = {}; // calendars and histories left open, so a re-render keeps them
  var editingId = null; // the tuition in the dialog, or null when adding
  var justLogged = null; // "id date" of the block that should drop in

  function load() {
    try {
      var raw = BSDStore.getItem(STORAGE_KEY);
      if (raw) tuitions = JSON.parse(raw);
      if (!Array.isArray(tuitions)) tuitions = [];
    } catch (e) {
      tuitions = [];
    }
  }

  function save() {
    try {
      BSDStore.setItem(STORAGE_KEY, JSON.stringify(tuitions));
    } catch (e) {
      // BSDStore reports the failure; callers re-render from what is stored.
      tuitions = [];
      load();
    }
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function pad(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatMoney(n) {
    return core.records(core.format_money, String(n));
  }

  function setStatus(msg) {
    var el = document.getElementById("status");
    if (el) el.textContent = msg;
  }

  function genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // Indexed by the code tuition_form returns.
  var FORM_ERRORS = ["", "Please enter a tuition name.", "Please enter a valid non-negative amount.",
    "Please enter a valid positive integer for cycle days."];

  // --- Form handling ---
  function handleFormSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var nameVal = (form.elements.name.value || "").trim();
    var subjectVal = (form.elements.subject.value || "").trim();
    var amountVal = parseFloat(form.elements.amount.value);
    var cycleDaysVal = parseInt(form.elements.cycleDays.value, 10);

    var problem = core.tuition_form(!!nameVal, amountVal, cycleDaysVal);
    if (problem) {
      formError(FORM_ERRORS[problem]);
      return;
    }

    var t = tuitions.find(function (x) { return x.id === editingId; });
    var added = !t;
    if (added) {
      t = { id: genId(), currentDates: [], paidDates: [], history: [] };
      tuitions.push(t);
    }
    t.name = nameVal;
    t.subject = subjectVal;
    t.amount = amountVal;
    t.cycleDays = cycleDaysVal;
    save();
    renderTuitions();
    renderOverview();
    document.getElementById("tuition-dialog").close();
    setStatus("Tuition \"" + t.name + "\" " + (added ? "added." : "updated."));
  }

  function formError(msg) {
    document.getElementById("tuition-error").textContent = msg;
  }

  // One dialog adds a tuition (no argument) or edits the one given.
  function openForm(t) {
    var form = document.getElementById("tuition-form");
    form.reset();
    editingId = t ? t.id : null;
    if (t) {
      form.elements.name.value = t.name;
      form.elements.subject.value = t.subject || "";
      form.elements.amount.value = t.amount;
      form.elements.cycleDays.value = t.cycleDays;
    }
    document.getElementById("tuition-dialog-title").textContent = t ? "Edit tuition" : "Add a tuition";
    form.querySelector("button[type=submit]").textContent = t ? "Save" : "Add Tuition";
    formError("");
    document.getElementById("tuition-dialog").showModal();
  }

  // --- Remove tuition ---
  function removeTuition(id) {
    var t = tuitions.find(function (x) { return x.id === id; });
    if (!t) return;
    if (!confirm("Remove tuition \"" + t.name + "\"? This cannot be undone.")) return;
    tuitions = tuitions.filter(function (x) { return x.id !== id; });
    delete calViews[id];
    save();
    renderTuitions();
    renderOverview();
    setStatus("Tuition \"" + t.name + "\" removed.");
  }

  // --- Mark or unmark a day ---
  function toggleDay(id, ds) {
    var t = tuitions.find(function (x) { return x.id === id; });
    if (!t) return;
    var marked = core.records(core.toggle_tuition_date, { date: ds, paid: t.paidDates, current: t.currentDates });
    if (!marked) {
      setStatus("Date already settled in a paid cycle.");
      return;
    }
    t.currentDates = marked.dates;
    if (marked.added) justLogged = id + " " + ds;
    save();
    renderTuitions();
    renderOverview();
    justLogged = null;

    if (t.currentDates.length >= t.cycleDays) {
      setStatus("Payment due for " + t.name + " (" + t.cycleDays + " days reached)!");
    } else {
      setStatus(t.currentDates.length + " / " + t.cycleDays + " days marked for " + t.name + ".");
    }
  }

  // --- Mark paid / settle cycle ---
  // Settles one cycle: the earliest cycleDays marked dates are paid, and any
  // days marked past the cycle (paid late) carry over into the next cycle.
  function settleCycle(t, paidAt) {
    var result = core.records(core.settle_payment, { current: t.currentDates, paid: t.paidDates, cycle: t.cycleDays });
    if (!result) throw new Error("Could not read the marked days safely.");
    t.history.push({
      id: genId(),
      paidAt: paidAt,
      amount: t.amount,
      days: result.settled.length,
      dates: result.settled
    });
    t.paidDates = result.paid;
    t.currentDates = result.carried;
    return result.carried.length;
  }

  function markPaid(id) {
    var t = tuitions.find(function (x) { return x.id === id; });
    if (!t || t.currentDates.length === 0) return;

    var days = Math.min(t.currentDates.length, t.cycleDays > 0 ? t.cycleDays : t.currentDates.length);
    var extra = t.currentDates.length - days;
    var msg = "Record payment of ৳" + formatMoney(t.amount) + " for " + days + " days and start a new cycle?";
    if (extra > 0) msg += "\n\nThe " + extra + " extra day" + (extra === 1 ? "" : "s") + " will count toward the next cycle.";
    if (!confirm(msg)) return;

    var carried = settleCycle(t, todayStr());
    save();
    renderTuitions();
    renderOverview();
    setStatus("Payment recorded for \"" + t.name + "\". New cycle started" +
      (carried > 0 ? " with " + carried + " / " + t.cycleDays + " days already done." : "."));
  }

  // --- Calendar helpers ---
  function getCalView(id) {
    if (!calViews[id]) {
      var now = new Date();
      calViews[id] = { year: now.getFullYear(), month: now.getMonth() };
    }
    return calViews[id];
  }

  function setCalView(id, year, month) {
    calViews[id] = { year: year, month: month };
  }

  function daysInMonth(year, month) {
    return new Date(year, month + 1, 0).getDate();
  }

  function firstDayOfWeek(year, month) {
    return new Date(year, month, 1).getDay();
  }

  function dateStr(year, month, day) {
    return year + "-" + pad(month + 1) + "-" + pad(day);
  }

  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];
  var DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function make(tag, className, text) {
    var node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeButton(className, text, key, run) {
    var btn = make("button", className, text);
    btn.type = "button";
    btn.setAttribute("data-key", key);
    btn.addEventListener("click", run);
    return btn;
  }

  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }

  // The page's headline: money due first, otherwise the tuition closest to payday.
  function headline(list) {
    return core.records(core.tuition_headline, list.map(function (t) {
      return { name: t.name, amount: String(t.amount), cycle: t.cycleDays, count: t.currentDates.length };
    }));
  }

  // --- One block per day of the cycle, filled once the day is done ---
  function renderBlocks(t) {
    var box = make("div", "tuition-blocks");
    var done = t.currentDates.slice().sort();
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", done.length + " of " + t.cycleDays + " days done");
    if (t.cycleDays > 40) { // too many to count at a glance
      box.className = "tuition-progress";
      var fill = make("div", "tuition-progress-fill");
      fill.style.transform = "scaleX(" + Math.min(1, done.length / t.cycleDays) + ")";
      box.appendChild(fill);
      return box;
    }
    box.style.setProperty("--n", Math.max(8, Math.min(t.cycleDays, 14)));
    for (var i = 0; i < Math.max(t.cycleDays, done.length); i++) {
      var ds = done[i];
      var block = make("span", "tuition-block", ds ? String(Number(ds.slice(8))) : "");
      if (ds) {
        block.classList.add("is-done");
        block.title = ds;
        if (justLogged === t.id + " " + ds) block.classList.add("is-new");
      }
      if (i >= t.cycleDays) block.classList.add("is-extra");
      box.appendChild(block);
    }
    return box;
  }

  function renderPanel(t, name, summaryText) {
    var details = make("details", "tuition-" + name);
    var key = t.id + name;
    var summary = make("summary", "", summaryText);
    summary.setAttribute("data-key", key);
    details.open = !!openPanels[key];
    details.addEventListener("toggle", function () { openPanels[key] = details.open; });
    details.appendChild(summary);
    return details;
  }

  // --- Render a single tuition ---
  function renderCard(t) {
    var card = make("section", "tuition-card");
    card.setAttribute("data-id", t.id);
    var done = t.currentDates.length;
    var left = t.cycleDays - done;
    var due = left <= 0;
    var today = todayStr();

    var header = make("div", "tuition-header");
    var title = make("h3", "tuition-title", t.name);
    if (t.subject) title.appendChild(make("span", "tuition-subject", " " + t.subject));
    header.appendChild(title);
    header.appendChild(make("span", "tuition-count", done + " / " + t.cycleDays));
    card.appendChild(header);

    card.appendChild(renderBlocks(t));

    card.appendChild(make("p", "tuition-line", due
      ? "Cycle complete. ৳" + formatMoney(t.amount) + " is due" + (left < 0 ? ", and " + plural(-left, "day") + (left === -1 ? " counts" : " count") + " toward the next cycle." : ".")
      : plural(left, "day") + " left until ৳" + formatMoney(t.amount) + "."));

    var actions = make("div", "tuition-header-actions");
    if (due) actions.appendChild(makeButton("tuition-pay-btn is-due", "Mark paid", t.id + "pay", function () { markPaid(t.id); }));
    var settled = t.paidDates.indexOf(today) !== -1;
    var logged = t.currentDates.indexOf(today) !== -1;
    var log = makeButton("tuition-log", settled ? "Today is paid for" : logged ? "Undo today" : "Log today", t.id + "log",
      function () { toggleDay(t.id, today); });
    log.disabled = settled;
    if (!settled && !logged && !due) log.classList.add("daily-main");
    actions.appendChild(log);
    if (!due && done > 0) actions.appendChild(makeButton("tuition-pay-btn", "Settle early", t.id + "pay", function () { markPaid(t.id); }));
    actions.appendChild(makeButton("tuition-edit-btn", "Edit", t.id + "edit", function () { openForm(t); }));
    actions.appendChild(makeButton("tuition-remove-btn", "Remove", t.id + "remove", function () { removeTuition(t.id); }));
    [].forEach.call(actions.children, function (btn) { btn.setAttribute("aria-label", btn.textContent + ", " + t.name); });
    card.appendChild(actions);

    var panels = make("div", "tuition-panels");
    var calendar = renderPanel(t, "calendar", "Mark other days");
    var calBox = make("div", "");
    renderCalendar(calBox, t);
    calendar.appendChild(calBox);
    panels.appendChild(calendar);

    var totalPaid = t.history.reduce(function (sum, h) { return sum + h.amount; }, 0);
    var history = renderPanel(t, "history", "Paid so far: ৳" + formatMoney(totalPaid) + " over " + plural(t.history.length, "cycle"));
    if (t.history.length) {
      var histList = make("ul", "tuition-history-list");
      t.history.slice().reverse().forEach(function (h) { // newest first
        histList.appendChild(make("li", "", h.paidAt + ": " + plural(h.days, "day") + ", ৳" + formatMoney(h.amount)));
      });
      history.appendChild(histList);
    } else {
      history.appendChild(make("p", "empty-msg", "No payments recorded yet."));
    }
    panels.appendChild(history);
    card.appendChild(panels);
    return card;
  }

  // --- Render calendar for a tuition ---
  function renderCalendar(container, t) {
    while (container.firstChild) container.removeChild(container.firstChild);

    var view = getCalView(t.id);
    var year = view.year;
    var month = view.month;

    // Controls
    var controls = document.createElement("div");
    controls.className = "cal-controls";

    var prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "btn btn-sm cal-prev";
    prevBtn.setAttribute("data-key", t.id + "prev");
    prevBtn.textContent = "\u2039 Prev";
    prevBtn.addEventListener("click", function () {
      month--;
      if (month < 0) { month = 11; year--; }
      setCalView(t.id, year, month);
      renderTuitions();
    });
    controls.appendChild(prevBtn);

    var label = document.createElement("span");
    label.className = "cal-label";
    label.textContent = MONTH_NAMES[month] + " " + year;
    controls.appendChild(label);

    var nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "btn btn-sm cal-next";
    nextBtn.setAttribute("data-key", t.id + "next");
    nextBtn.textContent = "Next \u203A";
    nextBtn.addEventListener("click", function () {
      month++;
      if (month > 11) { month = 0; year++; }
      setCalView(t.id, year, month);
      renderTuitions();
    });
    controls.appendChild(nextBtn);

    var todayBtn = document.createElement("button");
    todayBtn.type = "button";
    todayBtn.className = "btn btn-sm cal-today";
    todayBtn.setAttribute("data-key", t.id + "today");
    todayBtn.textContent = "Today";
    todayBtn.addEventListener("click", function () {
      var now = new Date();
      setCalView(t.id, now.getFullYear(), now.getMonth());
      renderTuitions();
    });
    controls.appendChild(todayBtn);

    container.appendChild(controls);

    // Calendar grid
    var grid = document.createElement("div");
    grid.className = "cal-grid";

    // Day-of-week headers
    for (var d = 0; d < 7; d++) {
      var hdr = document.createElement("span");
      hdr.className = "cal-header-cell";
      hdr.textContent = DAY_LABELS[d];
      grid.appendChild(hdr);
    }

    var totalDays = daysInMonth(year, month);
    var startDay = firstDayOfWeek(year, month);
    var today = todayStr();

    // Build lookup sets for performance
    var currentSet = {};
    t.currentDates.forEach(function (ds) { currentSet[ds] = true; });
    var paidSet = {};
    t.paidDates.forEach(function (ds) { paidSet[ds] = true; });

    // Empty leading cells
    for (var e = 0; e < startDay; e++) {
      var emptyCell = document.createElement("span");
      emptyCell.className = "cal-empty";
      grid.appendChild(emptyCell);
    }

    // Day buttons
    for (var day = 1; day <= totalDays; day++) {
      var ds = dateStr(year, month, day);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-day";
      btn.textContent = String(day);

      if (currentSet[ds]) btn.classList.add("is-attended");
      if (paidSet[ds]) btn.classList.add("is-paid");
      if (ds === today) btn.classList.add("is-today");

      btn.setAttribute("data-key", t.id + ds);
      btn.setAttribute("aria-label", day + " " + MONTH_NAMES[month] + (paidSet[ds] ? ", paid" : ""));
      btn.setAttribute("aria-pressed", String(!!currentSet[ds]));
      btn.addEventListener("click", toggleDay.bind(null, t.id, ds));

      grid.appendChild(btn);
    }

    container.appendChild(grid);
  }

  // --- Render all tuitions ---
  function renderTuitions() {
    var list = document.getElementById("tuition-list");
    if (!list) return;
    var focused = list.contains(document.activeElement) && document.activeElement.getAttribute("data-key");
    while (list.firstChild) list.removeChild(list.firstChild);
    document.getElementById("tuition-fact").textContent = headline(tuitions);
    document.getElementById("tuition-add-open").classList.toggle("daily-main", !tuitions.length);

    if (tuitions.length === 0) {
      list.appendChild(make("p", "empty-msg", "Add the student, the payment and how many days it covers. Then press once after each day you teach."));
      return;
    }

    tuitions.forEach(function (t) {
      list.appendChild(renderCard(t));
    });
    // Rebuilding the list drops keyboard focus, so put it back on the same control.
    if (focused) [].forEach.call(list.querySelectorAll("[data-key]"), function (node) {
      if (node.getAttribute("data-key") === focused) node.focus({ preventScroll: true });
    });
  }

  // --- Render overview ---
  function renderOverview() {
    var ul = document.getElementById("ov-tuitions");
    if (!ul) return;
    while (ul.firstChild) ul.removeChild(ul.firstChild);

    if (window.PlannerDashboard) window.PlannerDashboard.showBox("tuitions", tuitions.length);

    tuitions.forEach(function (t) {
      var li = document.createElement("li");
      li.className = "ov-tuition-item";
      li.textContent = t.name + " \u2014 " + t.currentDates.length + "/" + t.cycleDays + " days (\u09F3" + formatMoney(t.amount) + ")";

      if (t.currentDates.length >= t.cycleDays) {
        var badge = document.createElement("span");
        badge.className = "badge badge-exam";
        badge.textContent = "Payment Due";
        li.appendChild(document.createTextNode(" "));
        li.appendChild(badge);
      }

      ul.appendChild(li);
    });
  }

  // --- Public API ---
  window.TUITIONS = {
    getAll: function () { return tuitions; },
    setAll: function (arr) {
      if (Array.isArray(arr)) {
        tuitions = arr;
        save();
        renderTuitions();
        renderOverview();
      }
    },
    renderOverview: renderOverview,
    settleCycle: settleCycle,
    headline: headline
  };

  // Commit a confirmed batch in one write. Refuse stale undo after any tuition edits.
  window.TuitionBatch = {
    add(names) {
      const before = BSDStore.getItem(STORAGE_KEY);
      const existing = before == null ? [] : JSON.parse(before);
      if (!Array.isArray(existing)) throw new Error("Could not read tuitions safely.");
      const keyOf = name => name.trim().toLowerCase();
      const rows = core.records(core.tuition_batch, {
        existing: existing.map(t => keyOf(t.name)),
        requests: names.map(name => ({ id: genId(), name, key: keyOf(name) }))
      });
      if (!Array.isArray(rows)) throw new Error(rows || "Could not read tuitions safely.");
      const added = rows.map(({ id, name, subject, amount, cycle }) =>
        ({ id, name, subject, amount, cycleDays: cycle, currentDates: [], paidDates: [], history: [] }));
      function commit(list) {
        BSDStore.setItem(STORAGE_KEY, JSON.stringify(list));
        tuitions = list;
        renderTuitions();
        renderOverview();
      }
      const combined = existing.concat(added);
      const saved = JSON.stringify(combined);
      commit(combined);
      return {
        receipt: ["Added " + names.join(", ") + ". Set the payment details in Tuitions."],
        undo() {
          if (BSDStore.getItem(STORAGE_KEY) !== saved) throw new Error("Tuitions have changed. Review them before removing anything.");
          commit(existing);
        }
      };
    }
  };

  // --- Init ---
  function init() {
    load();

    var form = document.getElementById("tuition-form");
    if (form) {
      form.addEventListener("submit", handleFormSubmit);
      document.getElementById("tuition-add-open").addEventListener("click", function () { openForm(); });
      document.getElementById("tuition-dialog-close").addEventListener("click", function () {
        document.getElementById("tuition-dialog").close();
      });
    }

    renderTuitions();
    renderOverview();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
