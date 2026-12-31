(function () {
  "use strict";

  function groups(selectEl) {
    return Array.from(selectEl.querySelectorAll("optgroup"), group => ({
      label: group.label,
      tools: Array.from(group.querySelectorAll("option"), option => ({
        value: option.value,
        label: option.label,
        parts: (option.dataset.parts || "").split(";").filter(Boolean).map(part => {
          const [id, label] = part.split(":");
          return { id, label };
        }),
        courses: (option.dataset.courses || "").split(",").filter(Boolean),
        keywords: option.dataset.keywords || ""
      }))
    }));
  }

  function filter(toolGroups, query) {
    const tools = toolGroups.flatMap(group => group.tools.map(tool => [group, tool]));
    const texts = tools.map(([group, tool]) => [group.label, tool.label, tool.keywords, ...(tool.parts || []).map(part => part.label)].join(" "));
    const found = new Set(window.PlannerBlood.ask("pages_tool", "words", { query, texts }).map(at => tools[at][1]));
    return toolGroups.map(group => ({ label: group.label, tools: group.tools.filter(tool => found.has(tool)) }))
      .filter(group => group.tools.length);
  }

  // The active term's tools come first; the rest stay under their subjects.
  function termFirst(toolGroups, label, codes) {
    const mine = tool => tool.courses.some(code => codes.includes(code));
    const first = toolGroups.flatMap(group => group.tools.filter(mine));
    if (!first.length) return toolGroups;
    return [{ label, tools: first }, ...toolGroups
      .map(group => ({ label: group.label, tools: group.tools.filter(tool => !mine(tool)) }))
      .filter(group => group.tools.length)];
  }

  function activeTerm() {
    const catalog = window.BUET_CATALOG;
    const term = catalog?.SEMESTERS[catalog.active()];
    return term ? { label: "This term (" + term.label + ")", codes: term.courses.map(course => course.code) } : { label: "", codes: [] };
  }

  function init(select, view) {
    const toolGroups = groups(select);
    const tools = new Map(toolGroups.flatMap(group => group.tools.map(tool => [tool.value, tool])));

    const picker = document.createElement("div");
    picker.id = "engineering-picker";
    picker.innerHTML = `
      <div class="engineering-picker-bar">
        <strong class="engineering-current-tool"></strong>
        <button type="button" aria-controls="engineering-picker-list" aria-expanded="false">Change tool</button>
        <input type="search" aria-label="Search engineering tools" aria-controls="engineering-picker-list">
      </div>
      <div id="engineering-picker-list" hidden></div>`;
    const [current, change, search] = picker.firstElementChild.children;
    const list = picker.lastElementChild;
    search.placeholder = "Search " + tools.size + " tools…";
    const selectLabel = select.closest("label");
    selectLabel.before(picker);
    selectLabel.hidden = true;

    const collapsed = new Set();
    function chips(entries) {
      const row = document.createElement("div");
      row.className = "engineering-chips";
      for (const tool of entries) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.dataset.tool = tool.value;
        chip.textContent = tool.label;
        if (tool.parts.length) {
          const parts = document.createElement("small");
          parts.textContent = tool.parts.map(part => part.label).join(", ");
          chip.append(parts);
        }
        chip.setAttribute("aria-pressed", String(tool.value === select.value));
        row.append(chip);
      }
      return row;
    }

    function render() {
      const searching = Boolean(search.value.trim());
      const term = activeTerm();
      const matches = searching ? filter(toolGroups, search.value) : termFirst(toolGroups, term.label, term.codes);
      list.replaceChildren();
      for (const group of matches) {
        const section = document.createElement("details");
        const heading = document.createElement("summary");
        heading.textContent = group.label;
        section.open = searching || !collapsed.has(group.label);
        section.append(heading, chips(group.tools));
        heading.addEventListener("click", () => {
          if (section.open) collapsed.add(group.label);
          else collapsed.delete(group.label);
        });
        list.append(section);
      }
      if (!matches.length) {
        const empty = document.createElement("p");
        empty.setAttribute("role", "status");
        empty.textContent = "No matching tools.";
        list.append(empty);
      }
    }

    function setExpanded(expanded) {
      list.hidden = !expanded;
      change.setAttribute("aria-expanded", String(expanded));
      if (expanded) render();
    }

    // The page opens on the list; it folds away once a tool is chosen.
    function sync() {
      const chosen = tools.get(select.value);
      current.textContent = chosen?.label || "Choose a tool";
      change.hidden = !chosen;
      search.value = "";
      setExpanded(!chosen);
    }

    change.addEventListener("click", () => {
      setExpanded(list.hidden);
      if (!list.hidden) search.focus();
    });
    search.addEventListener("focus", () => { if (list.hidden) setExpanded(true); });
    search.addEventListener("click", () => { if (list.hidden) setExpanded(true); });
    search.addEventListener("input", () => setExpanded(true));
    list.addEventListener("click", event => {
      const chip = event.target.closest("button[data-tool]");
      if (!chip) return;
      // A search for one calculation inside a tool opens that calculation.
      const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const part = words.length && tools.get(chip.dataset.tool).parts.find(part => words.every(word => part.label.toLowerCase().includes(word)));
      if (part) select.dataset.part = part.id;
      select.value = chip.dataset.tool;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      change.focus();
    });
    picker.addEventListener("keydown", event => {
      if (event.key === "Enter" && event.target === search && search.value.trim()) {
        event.preventDefault();
        list.querySelector("button[data-tool]")?.click();
        return;
      }
      if (event.key === "Escape" && !list.hidden && !change.hidden) {
        event.preventDefault();
        setExpanded(false);
        change.focus();
        return;
      }
      const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!direction || list.hidden || event.target.closest("summary") || event.target === change) return;
      if (event.target === search && event.key !== "ArrowDown") return;
      const buttons = [...list.querySelectorAll(".engineering-chips > button")].filter(chip => chip.getClientRects().length);
      if (!buttons.length) return;
      const index = buttons.indexOf(event.target);
      event.preventDefault();
      buttons[(index + direction + buttons.length) % buttons.length].focus();
    });
    document.addEventListener("keydown", event => {
      if (event.defaultPrevented || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey
          || !view.classList.contains("active") || document.querySelector("dialog[open]")
          || event.target.closest?.("input, select, textarea, [contenteditable]")) return;
      event.preventDefault();
      setExpanded(true);
      search.focus();
    });
    // An open list follows the active term.
    const refresh = () => { if (!list.hidden) render(); };
    document.addEventListener("planner:view", refresh);
    document.getElementById("semester-select")?.addEventListener("change", refresh);
    return sync;
  }

  window.EngineeringPicker = { groups, filter, termFirst, init };
})();
