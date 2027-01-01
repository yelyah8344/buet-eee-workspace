/* Planner UI for the offline engineering models. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, text = "") => Object.assign(document.createElement(tag), { textContent: text });
  const { draw, attach } = window.PlannerPlots;
  const { ask: askView, draw: drawView, create: createView } = window.PlannerView;
  const screen = (part, data) => askView("engineering", { part, ...data });

  function matrixGrid(source) {
    const name = source.dataset.matrix;
    const [maxRows, maxCols] = source.dataset.max.split(" ").map(Number);
    let rows, cols, cells;
    const lock = { rows: false, cols: false, square: false };
    const head = el("div"), grid = el("div"), note = el("p");
    head.className = "matrix-head";
    grid.className = "matrix-grid";
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", name);
    note.className = "cgpa-hint matrix-note";
    note.setAttribute("aria-live", "polite");
    source.after(head, grid, note);

    function update(change) {
      const reply = screen("gridEdit", { name, maxRows, maxCols, rows, cols, cells,
        lockRows: lock.rows, lockCols: lock.cols, lockSquare: lock.square, ...change });
      if (!reply) return false;
      ({ rows, cols, cells } = reply);
      source.value = reply.source;
      const view = reply.view;
      if (!view) return true;
      const focused = grid.contains(document.activeElement) ? document.activeElement.dataset.at : "";
      grid.style.setProperty("--cols", cols);
      drawView(head, view.head, ([, side, delta]) => {
        update({ side, delta: Number(delta) });
        source.dispatchEvent(new Event("input", { bubbles: true }));
      });
      drawView(grid, view.cells, () => {});
      note.textContent = view.note;
      if (focused) at(...focused.split(" ").map(Number))?.focus();
      return true;
    }
    const at = (i, j) => i >= 0 && j >= 0 && i < rows && j < cols ? grid.children[i * cols + j] : null;
    const place = input => input.dataset.at.split(" ").map(Number);

    grid.addEventListener("input", event => {
      const [i, j] = place(event.target);
      (cells[i] ??= [])[j] = event.target.value;
      update({ typing: true });
    });
    grid.addEventListener("focusin", event => event.target.select());
    grid.addEventListener("keydown", event => {
      const input = event.target, [i, j] = place(input);
      const all = input.selectionStart === 0 && input.selectionEnd === input.value.length;
      const next = event.key === "ArrowUp" ? at(i - 1, j) : event.key === "ArrowDown" ? at(i + 1, j)
        : event.key === "ArrowLeft" && (all || input.selectionEnd === 0) ? at(i, j - 1)
        : event.key === "ArrowRight" && (all || input.selectionStart === input.value.length) ? at(i, j + 1)
        : event.key === "Enter" ? at(i, j + 1) || at(i + 1, 0) || input : null;
      if (!next) return;
      event.preventDefault();
      next.focus();
    });
    grid.addEventListener("paste", event => {
      const [i, j] = place(event.target);
      if (!update({ paste: event.clipboardData.getData("text"), i, j })) return;
      event.preventDefault();
      source.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const api = {
      load(values) { update({ cells: values, load: true }); },
      get rows() { return rows; },
      get cols() { return cols; },
      resize(r, c, locks = {}) {
        Object.assign(lock, locks);
        update({ rows: r, cols: c });
      },
      // shortcut: sizes only, compare before resizing so typing keeps its box
      fit(r, c, locks) {
        if (r === rows && c === cols && Object.keys(locks).every(key => lock[key] === locks[key])) return;
        api.resize(r, c, locks);
      }
    };
    update({ initial: source.value });
    return api;
  }

  function init() {
    const root = $("view-engineering");
    if (!root) return;
    const tool = $("engineering-tool");
    const panels = [...root.querySelectorAll("[data-engineering-panel]")];
    const syncPicker = window.EngineeringPicker.init(tool, root);

    const smithLoad = $("engineering-smith-load");
    const smithR = $("engineering-smith-resistance"), smithX = $("engineering-smith-reactance");
    let smithParts = { re: Number(smithR.value), im: Number(smithX.value) };
    const updateSmithLoad = (range, part) => {
      smithParts[part] = Number(range.value);
      smithLoad.value = screen("smithLoad", smithParts);
      smithLoad.dispatchEvent(new Event("input", { bubbles: true }));
    };
    smithR.addEventListener("input", () => updateSmithLoad(smithR, "re"));
    smithX.addEventListener("input", () => updateSmithLoad(smithX, "im"));

    // One box for every maths question. Keys either insert at the cursor or wrap what is already typed.
    const ask = $("engineering-ask");
    const topic = $("math-topic"), guided = $("math-guided");
    const savedFields = new Map();
    let activeTopic;
    const topicItems = Object.entries(window.MathAsk.topics).map(([id, [course, title]]) => ({ id, course, title }));
    topic.append(...screen("mathTopics", { topics: topicItems }).map(createView));
    topic.addEventListener("change", () => {
      if (activeTopic) savedFields.set(activeTopic, Array.from(guided.querySelectorAll("input"), input => input.value));
      activeTopic = topic.value;
      const entry = activeTopic ? window.MathAsk.topics[activeTopic] : null;
      const view = screen("mathGuided", {
        active: !!activeTopic,
        hint: entry ? entry[2] : "",
        fields: entry ? entry[3].map(([name, example], i) => ({ name, value: savedFields.get(activeTopic)?.[i] ?? example })) : []
      });
      ask.disabled = view.disableAsk;
      for (const box of ask.form.querySelectorAll(".ask-box, .ask-keys, .ask-examples")) box.hidden = view.hideFree;
      guided.hidden = view.hideGuided;
      drawView(guided, view.view, () => {});
    });
    const setAsk = (value, start, end = start) => {
      ask.value = value.slice(0, ask.maxLength);
      ask.focus();
      ask.setSelectionRange(start, end);
      ask.dispatchEvent(new Event("input", { bubbles: true }));
    };
    root.querySelector('[data-engineering-panel="math"]').addEventListener("click", event => {
      const key = event.target.closest("button")?.dataset;
      if (!key) return;
      if (key.ask) setAsk(key.ask, key.ask.length);
      if (key.askInsert) {
        const at = ask.selectionStart, value = ask.value.slice(0, at) + key.askInsert + ask.value.slice(ask.selectionEnd);
        setAsk(value, at + key.askInsert.length);
      }
      if (key.askWrap) {
        const inside = ask.value.trim(), start = key.askWrap.indexOf("|");
        setAsk(key.askWrap.replace("|", () => inside), start + inside.length);
      }
    });
    $("engineering-ask-clear").addEventListener("click", () => setAsk("", 0));

    function matrixForm(panel, fit) {
      const form = root.querySelector('[data-engineering-panel="' + panel + '"]');
      const grids = Object.fromEntries([...form.querySelectorAll("textarea[data-matrix]")].map(source => [source.name, matrixGrid(source)]));
      if (panel === "matrix") {
        const selector = form.querySelector("[data-matrix-example]");
        const description = form.querySelector("[data-matrix-description]");
        selector.addEventListener("change", () => {
          const example = screen("matrixExample", { key: selector.value });
          if (!example) return;
          const [op, a, b, text] = example;
          form.elements.operation.value = op;
          grids.matrixA.load(a);
          if (b) grids.vectorB.load(b);
          description.textContent = text;
          selector.value = "";
        });
        form.addEventListener("input", event => {
          if (event.target !== selector) description.textContent = "";
        });
      }
      const update = event => {
        // Editing a cell does not change dimensions. Paste and resize dispatch on the source.
        if (event?.target.dataset.at != null) return;
        fit(grids, form);
      };
      form.addEventListener("input", update);
      form.addEventListener("change", update);
      update();
    }
    matrixForm("matrix", ({ matrixA: a, matrixB: b, vectorB: vector }, form) => {
      const op = form.elements.operation.value;
      const plan = screen("matrixForm", { operation: op, aRows: a.rows, aCols: a.cols, bCols: b.cols });
      form.querySelector("[data-matrix-hint]").textContent = form.elements.operation.selectedOptions[0].dataset.hint || "";
      for (const [name, needed] of [["matrixB", plan.needsB], ["vectorB", plan.needsVec]]) {
        form.elements[name].disabled = !needed;
        form.elements[name].closest(".matrix-field").hidden = !needed;
      }
      for (const [name, shown] of [["matrixPower", plan.showPower], ["coefficients", plan.showPoly]]) {
        const input = form.elements[name];
        input.disabled = input.closest("label").hidden = !shown;
      }
      a.fit(plan.aFit.rows, plan.aFit.cols, { rows: plan.aFit.lockRows, cols: plan.aFit.lockCols, square: plan.aFit.lockSquare });
      if (plan.needsVec) vector.fit(plan.vecFit.rows, plan.vecFit.cols, { rows: plan.vecFit.lockRows, cols: plan.vecFit.lockCols, square: plan.vecFit.lockSquare });
      if (plan.needsB) b.fit(plan.bFit.rows, plan.bFit.cols, { rows: plan.bFit.lockRows, cols: plan.bFit.lockCols, square: plan.bFit.lockSquare });
    });
    matrixForm("statespace", grids => {
      const plan = screen("stateFit", { aRows: grids.matrixA.rows, bCols: grids.matrixB.cols, cRows: grids.matrixC.rows });
      for (const [name, [r, c, rows, cols, square]] of Object.entries(plan)) grids[name].fit(r, c, { rows, cols, square });
    });

    const complexForm = root.querySelector('[data-engineering-panel="complex"]');
    const complexFields = [...complexForm.querySelectorAll("[data-complex]")];
    let complexShown = { unit: "deg", z1: "rect", z2: "rect" };
    function applySectionFlags(sections, activeFlags, selector) {
      sections.forEach((section, i) => {
        const active = !!activeFlags[i];
        section.hidden = !active;
        section.querySelectorAll(selector).forEach(ctrl => { ctrl.disabled = !active; });
      });
    }
    function updateComplexFields() {
      const unit = complexForm.elements.angleUnit.value, now = { unit };
      const meta = complexFields.map(field => {
        const name = field.dataset.complex;
        const form = now[name] = complexForm.elements[name + "form"].value;
        return { label: field.querySelector("legend").textContent, form, previous: complexShown[name],
          a: complexForm.elements[name + "a"].value, b: complexForm.elements[name + "b"].value };
      });
      const state = screen("panelFields", { panel: "complex", unit, previousUnit: complexShown.unit, operation: complexForm.elements.operation.value, fields: meta });
      complexFields.forEach((field, i) => {
        const [first, second] = field.querySelectorAll(".complex-row input");
        const info = state.fields[i];
        if (info.values) [first.value, second.value] = info.values;
        first.setAttribute("aria-label", info.firstLabel);
        second.setAttribute("aria-label", info.secondLabel);
        field.querySelector(".complex-join").textContent = info.join;
        field.querySelector(".complex-unit").textContent = info.unitText;
      });
      complexShown = now;
      complexFields[1].hidden = state.alone;
      complexFields[1].disabled = state.alone;
    }
    complexForm.addEventListener("change", updateComplexFields);
    updateComplexFields();

    const rectifierForm = root.querySelector('[data-engineering-panel="rectifier"]');
    rectifierForm.addEventListener("change", () => {
      $("engineering-rectifier-supply").textContent = screen("panelFields", { panel: "rectifier", circuit: rectifierForm.elements.circuit.value }).supplyLabel;
    });

    const statsMode = $("engineering-stats-mode");
    const statsSections = [...root.querySelectorAll("[data-stats-mode]")];
    function updateStatsFields() {
      if (!statsMode) return;
      const state = screen("panelFields", { panel: "stats", mode: statsMode.value, modes: statsSections.map(s => s.dataset.statsMode) });
      applySectionFlags(statsSections, state.active, "input, textarea, select");
    }
    if (statsMode) {
      statsMode.addEventListener("change", updateStatsFields);
      updateStatsFields();
    }

    const dcMode = $("engineering-dc-mode");
    function updateDcFields() {
      if (!dcMode) return;
      const { separate } = screen("panelFields", { panel: "dc", mode: dcMode.value });
      $("engineering-dc-vf-wrap").hidden = !separate;
      $("engineering-dc-vf").disabled = !separate;
    }
    if (dcMode) {
      dcMode.addEventListener("change", updateDcFields);
      updateDcFields();
    }

    const puMode = $("engineering-pu-mode");
    function updatePuFields() {
      if (!puMode) return;
      const { changeBase } = screen("panelFields", { panel: "pu", mode: puMode.value });
      $("engineering-pu-old-wrap").hidden = !changeBase;
      $("engineering-pu-sold").disabled = !changeBase;
      $("engineering-pu-vold").disabled = !changeBase;
    }
    if (puMode) {
      puMode.addEventListener("change", updatePuFields);
      updatePuFields();
    }

    const pfcSys = $("engineering-pfc-sys");
    function updatePfcFields() {
      if (!pfcSys) return;
      const { threePh } = screen("panelFields", { panel: "pfc", sys: pfcSys.value });
      $("engineering-pfc-conn-wrap").hidden = !threePh;
      $("engineering-pfc-conn").disabled = !threePh;
    }
    if (pfcSys) {
      pfcSys.addEventListener("change", updatePfcFields);
      updatePfcFields();
    }

    const modMode = $("engineering-mod-mode");
    const modGroups = [...root.querySelectorAll("[data-mod-group]")];
    const modAnalogSubs = [...root.querySelectorAll("[data-mod-analog]")];
    function updateModFields() {
      if (!modMode) return;
      const state = screen("panelFields", {
        panel: "mod", mode: modMode.value,
        groups: modGroups.map(g => g.dataset.modGroup),
        analogs: modAnalogSubs.map(s => s.dataset.modAnalog)
      });
      applySectionFlags(modGroups, state.activeGroups, "input, select");
      applySectionFlags(modAnalogSubs, state.activeAnalogs, "input, select");
    }
    if (modMode) {
      modMode.addEventListener("change", updateModFields);
      updateModFields();
    }

    const infoMode = $("engineering-info-mode");
    const infoSections = [...root.querySelectorAll("[data-info-mode]")];
    function updateInfoFields() {
      if (!infoMode) return;
      const state = screen("panelFields", { panel: "info", mode: infoMode.value, modes: infoSections.map(s => s.dataset.infoMode) });
      applySectionFlags(infoSections, state.active, "input, textarea, select");
    }
    if (infoMode) {
      infoMode.addEventListener("change", updateInfoFields);
      updateInfoFields();
    }

    const antMode = $("engineering-ant-mode");
    const antSections = [...root.querySelectorAll("[data-antenna-mode]")];
    function updateAntennaFields() {
      if (!antMode) return;
      const state = screen("panelFields", { panel: "antenna", mode: antMode.value, modes: antSections.map(s => s.dataset.antennaMode) });
      applySectionFlags(antSections, state.active, "input, select");
    }
    if (antMode) {
      antMode.addEventListener("change", updateAntennaFields);
      updateAntennaFields();
    }

    const firType = $("engineering-fir-type");
    function updateFirFields() {
      if (!firType) return;
      const { dual } = screen("panelFields", { panel: "fir", firType: firType.value });
      $("engineering-fir-fc2-wrap").hidden = !dual;
      $("engineering-fir-fc2").disabled = !dual;
    }
    if (firType) {
      firType.addEventListener("change", updateFirFields);
      updateFirFields();
    }

    const unitCat = $("engineering-unitconv-cat");
    const unitFrom = $("engineering-unitconv-from");
    const unitTo = $("engineering-unitconv-to");
    function updateUnitFields() {
      if (!unitCat || !unitFrom || !unitTo) return;
      const options = screen("unitFields", { category: unitCat.value });
      [unitFrom, unitTo].forEach((select, i) => {
        drawView(select, options[i].view, () => {});
        if (options[i].value != null) select.value = options[i].value;
      });
    }
    if (unitCat) {
      unitCat.addEventListener("change", updateUnitFields);
      updateUnitFields();
    }

    const resDir = $("engineering-res-dir");
    const resBands = $("engineering-res-bands");
    const resSections = [...root.querySelectorAll("[data-resistor-dir]")];
    function updateResistorFields() {
      if (!resDir || !resBands) return;
      const state = screen("panelFields", {
        panel: "resistor", dir: resDir.value, bands: Number(resBands.value),
        dirs: resSections.map(s => s.dataset.resistorDir)
      });
      applySectionFlags(resSections, state.activeDirs, "input, select");
      $("engineering-res-b3-wrap").hidden = !state.needB3;
      $("engineering-res-b3").disabled = !state.needB3;
      $("engineering-res-tc-wrap").hidden = !state.needTcDecode;
      $("engineering-res-tc").disabled = !state.needTcDecode;
      $("engineering-res-tcval-wrap").hidden = !state.needTcEncode;
      $("engineering-res-tcval").disabled = !state.needTcEncode;
    }
    if (resDir && resBands) {
      resDir.addEventListener("change", updateResistorFields);
      resBands.addEventListener("change", updateResistorFields);
      updateResistorFields();
    }

    const eseriesMode = $("engineering-eseries-mode");
    const eseriesSections = [...root.querySelectorAll("[data-eseries-mode]")];
    function updateEseriesFields() {
      if (!eseriesMode) return;
      const state = screen("panelFields", { panel: "eseries", mode: eseriesMode.value, modes: eseriesSections.map(s => s.dataset.eseriesMode) });
      applySectionFlags(eseriesSections, state.active, "input, select");
    }
    if (eseriesMode) {
      eseriesMode.addEventListener("change", updateEseriesFields);
      updateEseriesFields();
    }

    function present(next, reply) {
      next.append(...reply.view.map(createView));
      if (reply.smith) {
        smithParts = reply.smith;
        smithR.value = smithParts.re;
        smithX.value = smithParts.im;
      }
      if (reply.steps) {
        const details = next.querySelector(".matrix-steps");
        const show = ([action, to], event) => {
          const index = Number(action === "seek" ? event.target.value : to);
          drawView(details, screen("steps", { step: reply.steps[index], total: reply.steps.length, index }).view, show);
        };
        drawView(details, reply.view.find(node => node[0] === "details")[2], show);
      }
      if (window.katex) for (const line of next.querySelectorAll(".ask-maths")) {
        window.katex.render("\\displaystyle " + line.textContent, line, { throwOnError: false });
      }
      next.querySelectorAll("canvas").forEach((canvas, i) => attach(canvas, reply.charts[i]));
    }

    function drawResults(result) {
      result.querySelectorAll("canvas").forEach(draw);
    }

    const timers = new Map();
    function run(form) {
      clearTimeout(timers.get(form));
      timers.delete(form);
      const result = form.querySelector(".engineering-result");
      const status = form.querySelector("[role=status]");
      const next = document.createDocumentFragment();
      try {
        const invalid = Array.from(form.elements).find(input => input.willValidate && !input.validity.valid);
        const panel = form.dataset.engineeringPanel;
        const data = invalid ? null : new FormData(form);
        const fields = data && Object.fromEntries(data);
        if (data?.has("courseField")) fields.courseField = data.getAll("courseField");
        const reply = window.PlannerBlood.records(window.PlannerBlood.screen_tool, invalid
          ? { op: "engineeringResult", panel, label: invalid.labels?.[0]?.querySelector("span")?.textContent || invalid.name, invalid: invalid.validationMessage }
          : { op: "engineeringResult", panel, fields });
        if (reply.error) {
          if (reply.clear) result.replaceChildren();
          throw new Error(reply.error);
        }
        present(next, reply);
        let i = 0;
        for (const table of next.querySelectorAll(".engineering-table > table")) {
          const copy = createView(reply.copies[i++]);
          copy.addEventListener("click", async () => {
            const tsv = Array.from(table.rows, row =>
              Array.from(row.cells, cell => cell.textContent.replace(/[\t\r\n]+/g, " ")).join("\t")
            ).join("\n");
            try {
              await navigator.clipboard.writeText(tsv);
              copy.textContent = screen("message", { key: "copied" });
            } catch {
              copy.textContent = screen("message", { key: "copyFailed" });
            }
          });
          table.before(copy);
        }
        result.replaceChildren(next);
        result.classList.remove("is-stale");
        status.classList.remove("is-error");
        status.textContent = reply.status;
      } catch (error) {
        result.classList.add("is-stale"); // the last answer, not this input's
        status.classList.add("is-error");
        status.textContent = error.message || screen("message", { key: "error" });
      }
      drawResults(result);
    }

    for (const form of panels.filter(panel => panel.tagName === "FORM")) {
      const controls = el("div");
      controls.className = "engineering-controls";
      const output = el("div");
      output.className = "engineering-output";
      const status = form.querySelector("[role=status]");
      const result = form.querySelector(".engineering-result");
      output.append(status, result);
      controls.append(...form.children);
      form.append(controls, output);

      for (const input of controls.querySelectorAll("input[data-slider]")) {
        const [min, max, step] = input.dataset.slider.trim().split(/\s+/);
        const label = input.closest("label");
        const range = createView(screen("slider", { label: label.querySelector("span").textContent, min, max, step }));
        // Keep each label associated with one control, including for assistive technology.
        const sliderField = el("div");
        sliderField.className = "engineering-slider-field";
        sliderField.hidden = label.hidden;
        label.before(sliderField);
        sliderField.append(label, range);
        const syncRange = () => {
          const value = input.value.trim();
          if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))) {
            range.value = value;
          }
        };
        const syncState = () => {
          range.disabled = input.disabled;
          sliderField.hidden = label.hidden;
        };
        const observer = new MutationObserver(syncState);
        observer.observe(input, { attributeFilter: ["disabled"] });
        observer.observe(label, { attributeFilter: ["hidden"] });
        range.addEventListener("input", event => {
          event.stopPropagation();
          input.value = range.value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        input.addEventListener("input", syncRange);
        input.addEventListener("change", syncRange);
        syncRange();
        syncState();
      }

      form.noValidate = true;
      form.addEventListener("submit", event => {
        event.preventDefault();
        run(form);
      });
      if (form.hasAttribute("data-manual")) continue;
      form.querySelector('button[type="submit"]').textContent = screen("message", { key: "recalculate" });
      const schedule = () => {
        clearTimeout(timers.get(form));
        timers.set(form, setTimeout(() => run(form), 300));
      };
      form.addEventListener("input", schedule);
      form.addEventListener("change", schedule);
    }
    const partRow = el("div");
    partRow.className = "engineering-parts";
    partRow.setAttribute("role", "group");
    partRow.setAttribute("aria-label", "Calculation");
    panels[0].before(partRow);
    const lastPart = new Map();
    const showPanel = () => {
      const state = screen("parts", {
        tool: tool.value,
        rawParts: tool.selectedOptions[0]?.dataset.parts || "",
        wanted: tool.dataset.part || "",
        last: lastPart.get(tool.value) || "",
        panelIds: panels.map(panel => panel.dataset.engineeringPanel)
      });
      if (state.resetTool) tool.value = "";
      delete tool.dataset.part;
      lastPart.set(tool.value, state.current);
      partRow.hidden = state.hideRow;
      drawView(partRow, state.buttons, ([action, id]) => {
        if (action !== "part") return;
        tool.dataset.part = id;
        showPanel();
        partRow.querySelector('[aria-pressed="true"]')?.focus();
      });
      panels.forEach((panel, i) => {
        panel.hidden = state.hidden[i];
        if (panel.hidden || panel.tagName !== "FORM") return;
        if (panel.hasAttribute("data-manual")) drawResults(panel.querySelector(".engineering-result"));
        else run(panel);
      });
      syncPicker();
    };
    tool.addEventListener("change", showPanel);
    showPanel();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
