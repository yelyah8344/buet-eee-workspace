/* Shared plots and numeric tables for Engineering Tools and Laboratory. */
(function () {
  "use strict";
  const { ask, create } = window.PlannerView;
  const screen = (part, data) => ask("plannerPlots", { part, ...data });
  const format = value => typeof value === "number"
    ? screen("format", { value: Number.isFinite(value) ? value : String(value) })
    : value;
  const charts = new WeakMap();
  const plots = () => document.querySelectorAll(".planner-plot canvas");

  function table(caption, headers, rows) {
    return create(screen("table", { caption, headers, rows }));
  }

  // All canvas users share this interpreter. Coordinates are CSS pixels.
  function replay(canvas, spec, measurements) {
    const width = canvas.clientWidth;
    if (!width) return;
    const style = getComputedStyle(canvas);
    const { ratio: scale, xDrawn, ...input } = spec;
    const customTick = typeof spec.xTick === "function";
    const plan = window.PlannerBlood.ask("screen_tool", "canvas", {
      width, spec: customTick ? { ...input, customTick } : input, ...measurements,
      ink: style.color, grid: style.getPropertyValue("--c-line").trim(),
      trace: style.getPropertyValue("--c-link").trim(),
      surface: style.getPropertyValue("--c-surface").trim(),
      bg: spec.kind === "fieldmap" && document.body ? getComputedStyle(document.body).backgroundColor : undefined,
    });
    if (!plan) return;
    const ratio = scale || Math.min(2, window.devicePixelRatio || 1);
    if (plan.css) canvas.style.height = plan.height + "px";
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(plan.height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    if (plan.xDrawn) spec.xDrawn = plan.xDrawn;
    for (const [op, ...args] of plan.commands) {
      // CT Archive supplies its own public tick formatter.
      if (op === "customTick") ctx.fillText(spec.xTick(args[0]), args[1], args[2]);
      else if (typeof ctx[op] === "function") ctx[op](...args);
      else ctx[op] = args[0];
    }
  }

  function draw(canvas) {
    const spec = charts.get(canvas);
    if (spec) replay(canvas, spec);
  }

  function chart(title, points, options) {
    const figure = create(screen("chart", { title: title == null ? "" : String(title) }));
    const canvas = figure.childNodes?.[1] ?? figure.children[1];
    charts.set(canvas, { points, ...options });
    return figure;
  }

  const redraw = () => plots().forEach(draw);
  function setCursor(canvas, value) {
    const chart = charts.get(canvas);
    if (!chart) return;
    chart.cursor = value;
    draw(canvas);
  }
  function xAt(canvas, clientX) {
    const spec = charts.get(canvas);
    const domain = spec?.xDrawn || spec?.xDomain;
    const rect = canvas.getBoundingClientRect();
    return screen("xAt", { domain, width: rect.width, offset: clientX - rect.left });
  }
  window.addEventListener("resize", redraw);
  document.addEventListener("planner:view", redraw);
  window.PlannerPlots = Object.freeze({ chart, draw, format, table, setCursor, xAt, replay, attach: (canvas, spec) => charts.set(canvas, { ...spec }) });
})();
