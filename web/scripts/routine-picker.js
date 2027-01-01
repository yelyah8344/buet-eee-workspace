(function () {
  "use strict";
  const panel = document.getElementById("routine-picker");
  const fields = document.getElementById("picker-fields");
  const status = document.getElementById("picker-status");
  const hook = window.__BSD_ROUTINE_HOOK__;
  const view = window.PlannerView;
  let sections, index, active, state, loading;

  function reset(term) {
    state = { term, section: "", group: "", choices: {}, keep: false };
    status.textContent = "";
  }

  function render() {
    const current = index.findIndex(item => item.id === state.term && item.section === state.section);
    const classes = sections[current]?.classes || [];
    const screen = view.ask("routinePicker", { ...state, index, classes });
    view.draw(fields, screen.kids, ([key], event) => {
      const value = event.target.value;
      status.textContent = "";
      if (key === "add") {
        const term = state.term;
        if (!screen.entries.length || current < 0) return;
        const replace = !state.keep;
        if (term !== active) {
          hook.switchSemester(term);
          document.getElementById("semester-select").value = hook.getActiveSemester();
        }
        if (hook.getActiveSemester() !== term) return;
        const count = hook.importBatch(screen.entries, replace);
        if (count === null) {
          panel.open = true;
          status.textContent = view.ask("routineScan", { part: "message", key: "saveFailed" });
          return;
        }
        reset(term);
        panel.open = false;
        panel.querySelector("summary").focus();
      } else if (key === "term") reset(value);
      else if (key === "section") {
        reset(state.term);
        state.section = value;
      } else if (key === "group") {
        state.group = value;
        state.choices = {};
      } else if (key === "replace") state.keep = !event.target.checked;
      else state.choices[key] = value;
      render();
    });
  }

  async function load() {
    if (loading || sections || !panel.open) return;
    loading = true;
    try {
      const response = await fetch("assets/jul-2026.json");
      if (!response.ok) throw Error(response.status);
      const data = await response.json();
      index = data.sections.map(({level, term, section}) => ({
        id: (level + term).replaceAll("-", ""), section
      }));
      sections = data.sections;
      render();
    } catch {
      status.textContent = "Could not load routines. Reopen to retry or use a picture below.";
    } finally {
      loading = false;
    }
  }

  panel.addEventListener("toggle", load);
  window.RoutinePicker = { sync(term, empty) {
    if (term === active) return;
    active = term;
    reset(term);
    panel.open = empty;
    if (sections) render();
    else load();
  }};
})();
