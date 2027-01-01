(function () {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });

  var core = window.PlannerBlood;
  var STORAGE_KEY = "bsd_tuitions_v1";
  var tuitions = [];
  var calViews = {}; // first day of each displayed month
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

  const message = (message, t, data) => window.PlannerView.ask("tuitionMessage", { message, t, ...data });

  function setStatus(msg) {
    var el = document.getElementById("status");
    if (el) el.textContent = msg;
  }

  function genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // --- Form handling ---
  function handleFormSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var nameVal = (form.elements.name.value || "").trim();
    var subjectVal = (form.elements.subject.value || "").trim();
    var amountVal = parseFloat(form.elements.amount.value);
    var billingVal = ["day", "month"].indexOf(form.elements.billing.value) >= 0 ? form.elements.billing.value : "cycle";
    // The cycle length does not apply to the month-day basis, so its box is hidden and not checked.
    var cycleDaysVal = billingVal === "month" ? 1 : parseInt(form.elements.cycleDays.value, 10);

    var problem = core.tuition_form(!!nameVal, amountVal, cycleDaysVal);
    if (problem) {
      formError(message("error", null, { problem }));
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
    t.billing = billingVal;
    save();
    renderTuitions();
    renderOverview();
    document.getElementById("tuition-dialog").close();
    setStatus(message("saved", t, { added }));
  }

  function syncBilling(form) {
    var month = form.elements.billing.value === "month";
    form.elements.cycleDays.closest("label").hidden = month;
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
    form.elements.billing.value = t && t.billing ? t.billing : "cycle";
    syncBilling(form);
    document.getElementById("tuition-dialog-title").textContent = message("title", t);
    form.querySelector("button[type=submit]").textContent = message("submit", t);
    formError("");
    document.getElementById("tuition-dialog").showModal();
  }

  // --- Remove tuition ---
  function removeTuition(id) {
    var t = tuitions.find(function (x) { return x.id === id; });
    if (!t) return;
    if (!confirm(message("remove", t))) return;
    tuitions = tuitions.filter(function (x) { return x.id !== id; });
    delete calViews[id];
    save();
    renderTuitions();
    renderOverview();
    setStatus(message("removed", t));
  }

  // --- Mark or unmark a day ---
  function toggleDay(id, ds) {
    var t = tuitions.find(function (x) { return x.id === id; });
    if (!t) return;
    var marked = core.records(core.toggle_tuition_date, { date: ds, paid: t.paidDates, current: t.currentDates });
    if (!marked) {
      setStatus(message("settled", t));
      return;
    }
    t.currentDates = marked.dates;
    if (marked.added) justLogged = id + " " + ds;
    save();
    renderTuitions();
    renderOverview();
    justLogged = null;

    setStatus(message("marked", t));
  }

  // What `count` marked days come to: the fixed amount, or days x rate for a per-day tuition.
  function dueText(t, count) {
    return core.records(core.tuition_due, { amount: String(t.amount), rate: t.amount, billing: t.billing, count, cycle: t.billing === "month" ? 0 : t.cycleDays });
  }

  // Days the next payment covers: on the month-day basis, the days taught before this month.
  function dueCount(t) {
    if (t.billing !== "month") return t.currentDates.length;
    return core.records(core.tuition_closed, { current: t.currentDates, today: todayStr() });
  }

  // --- Mark paid / settle cycle ---
  // Settles one cycle: the earliest cycleDays marked dates are paid, and any
  // days marked past the cycle (paid late) carry over into the next cycle.
  function settleCycle(t, paidAt) {
    var result = core.records(core.settle_payment, { current: t.currentDates, paid: t.paidDates, cycle: t.billing === "month" ? dueCount(t) : t.cycleDays });
    if (!result) throw new Error(say("daysUnsafe"));
    t.history.push({
      id: genId(),
      paidAt: paidAt,
      amount: Number(dueText(t, result.settled.length)),
      days: result.settled.length,
      dates: result.settled
    });
    t.paidDates = result.paid;
    t.currentDates = result.carried;
    return result.carried.length;
  }

  function markPaid(id) {
    var t = tuitions.find(function (x) { return x.id === id; });
    if (!t || dueCount(t) === 0) return;

    if (!confirm(message("pay", t, { amount: core.records(core.format_money, dueText(t, dueCount(t))) }))) return;

    var carried = settleCycle(t, todayStr());
    save();
    renderTuitions();
    renderOverview();
    setStatus(message("paid", t, { carried }));
  }

  // The page's headline: money due first, otherwise the tuition closest to payday.
  function headline(list) {
    return core.records(core.tuition_headline, list.map(function (t) {
      return { name: t.name, amount: String(t.amount), rate: t.amount, billing: t.billing, cycle: t.billing === "month" ? 0 : t.cycleDays, count: dueCount(t) };
    }));
  }

  function run([action, id, arg]) {
    if (action === "pay") markPaid(id);
    else if (action === "log") toggleDay(id, arg);
    else if (action === "edit") openForm(tuitions.find(t => t.id === id));
    else if (action === "remove") removeTuition(id);
    else {
      calViews[id] = arg === "today" ? todayStr().slice(0, 7) + "-01" : arg;
      renderTuitions();
    }
  }

  function renderTuitions() {
    const list = document.getElementById("tuition-list");
    if (!list) return;
    const focused = list.contains(document.activeElement) && document.activeElement.getAttribute("data-key");
    for (const panel of list.querySelectorAll("details")) openPanels[panel.firstElementChild.dataset.key] = panel.open;
    const today = todayStr();
    const page = window.PlannerView.ask("tuitions", {
      today, fresh: justLogged,
      list: tuitions.map(t => ({ ...t, month: calViews[t.id] ??= today.slice(0, 7) + "-01",
        panels: { calendar: openPanels[t.id + "calendar"], history: openPanels[t.id + "history"] } })),
    });
    document.getElementById("tuition-fact").textContent = headline(tuitions);
    document.getElementById("tuition-add-open").classList.toggle(page.addClass, page.empty);
    window.PlannerView.draw(list, page.view, run);
    if (focused) for (const node of list.querySelectorAll("[data-key]")) {
      if (node.dataset.key === focused) node.focus({ preventScroll: true });
    }
  }

  function renderOverview() {
    const ul = document.getElementById("ov-tuitions");
    if (!ul) return;
    const page = window.PlannerView.ask("tuitions", { list: tuitions, overview: true });
    window.PlannerDashboard?.showBox("tuitions", page.show);
    window.PlannerView.draw(ul, page.view, run);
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
      if (!Array.isArray(existing)) throw new Error(say("tuitionsUnsafe"));
      const keyOf = name => name.trim().toLowerCase();
      const rows = core.records(core.tuition_batch, {
        existing: existing.map(t => keyOf(t.name)),
        requests: names.map(name => ({ id: genId(), name, key: keyOf(name) }))
      });
      if (!Array.isArray(rows)) throw new Error(rows || say("tuitionsUnsafe"));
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
        receipt: [message("batch", null, { names })],
        undo() {
          if (BSDStore.getItem(STORAGE_KEY) !== saved) throw new Error(say("tuitionsChanged"));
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
      form.elements.billing.addEventListener("change", function () { syncBilling(form); });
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
