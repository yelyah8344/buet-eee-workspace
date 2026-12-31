/* Shared plots and numeric tables for Engineering Tools and Laboratory. */
(function () {
  "use strict";
  const el = (tag, text = "") => Object.assign(document.createElement(tag), { textContent: text });
  const format = value => typeof value === "number"
    ? String(Number(value.toPrecision(7)))
    : value;
  const charts = new WeakMap();
  const plots = () => document.querySelectorAll(".planner-plot canvas");

  function table(caption, headers, rows) {
    const node = document.createElement("table");
    node.createCaption().textContent = caption;
    const header = node.createTHead().insertRow();
    for (const label of headers) {
      const cell = el("th", label);
      cell.scope = "col";
      header.append(cell);
    }
    const body = node.createTBody();
    for (const values of rows) {
      const row = body.insertRow();
      for (const value of values) row.append(el("td", format(value)));
    }
    const wrapper = document.createElement("div");
    wrapper.className = "engineering-table";
    wrapper.append(node);
    return wrapper;
  }

  const tickPlan = (low, high) => window.PlannerBlood.ask("pages_tool", "plan", { low, high }); // blood/pages.blood

  function tickLabel(value, step) {
    if (Math.abs(value) < Math.abs(step) * 1e-6) return "0";
    return String(Number(value.toPrecision(12)));
  }

  function draw(canvas) {
    const chart = charts.get(canvas);
    const width = canvas.clientWidth;
    if (!chart || width < 1) return;
    const { points, xLabel, yLabel, bars, xTick, scatter, fit, xy, zeroLines, extraTraces, markers, xDomain, cursor, area, height = 216 } = chart;
    const ratio = chart.ratio || Math.min(2, window.devicePixelRatio || 1);
    const left = 60, right = width - 14, top = 26, bottom = height - 42;
    if (right <= left) return;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const style = getComputedStyle(canvas);
    const colors = {
      ink: style.color,
      grid: style.getPropertyValue("--c-line").trim(),
      trace: style.getPropertyValue("--c-link").trim() || style.color,
    };
    let first, last, low, high;
    if (xy) {
      const xs = [], ys = [];
      const collect = list => {
        for (const [x, y] of list || []) {
          if (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y)) {
            xs.push(x); ys.push(y);
          }
        }
      };
      collect(points);
      collect(fit);
      for (const extra of extraTraces || []) collect(extra.points);
      for (const m of markers || []) {
        if (Number.isFinite(m.x) && Number.isFinite(m.y)) { xs.push(m.x); ys.push(m.y); }
      }
      if (!xs.length) return;
      const rawMinX = Math.min(...xs), rawMaxX = Math.max(...xs);
      const rawMinY = Math.min(...ys), rawMaxY = Math.max(...ys);
      const padX = rawMaxX === rawMinX ? 0.5 : (rawMaxX - rawMinX) * 0.06;
      const padY = rawMaxY === rawMinY ? 0.5 : (rawMaxY - rawMinY) * 0.08;
      first = rawMinX - padX; last = rawMaxX + padX;
      low = rawMinY - padY; high = rawMaxY + padY;
    } else {
      first = points[0][0]; last = points.at(-1)[0];
      const values = points.concat(fit || []).map(([, y]) => y ?? 0);
      if (!scatter) values.push(0);
      low = Math.min(...values); high = Math.max(...values);
    }
    if (xDomain) [first, last] = xDomain;
    const xPlan = tickPlan(first, last);
    const yPlan = tickPlan(low, high);
    chart.xDrawn = [xPlan.min, xPlan.max];
    const xPos = x => left + (right - left) * (x - xPlan.min) / (xPlan.max - xPlan.min);
    const yPos = y => bottom - (bottom - top) * (y - yPlan.min) / (yPlan.max - yPlan.min);
    ctx.font = "11px system-ui";
    ctx.textAlign = "left";
    ctx.fillStyle = colors.ink;
    ctx.fillText(yLabel, left, 14);
    ctx.textAlign = "center";
    ctx.fillText(xLabel, left + (right - left) / 2, height - 5);
    ctx.textAlign = "right";
    for (const t of yPlan.ticks) {
      const py = yPos(t);
      ctx.strokeStyle = colors.grid;
      ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke();
      ctx.fillText(tickLabel(t, yPlan.step), left - 5, py + 4);
    }
    const xTicks = xPlan.ticks;
    xTicks.forEach((t, i) => {
      ctx.textAlign = i === 0 ? "left" : i === xTicks.length - 1 ? "right" : "center";
      ctx.fillText(xTick ? xTick(t) : tickLabel(t, xPlan.step), xPos(t), bottom + 16);
    });
    if (zeroLines) {
      ctx.save();
      ctx.strokeStyle = colors.ink;
      ctx.globalAlpha = 0.25;
      ctx.setLineDash([4, 4]);
      if (xPlan.min <= 0 && xPlan.max >= 0) {
        const zx = xPos(0);
        ctx.beginPath(); ctx.moveTo(zx, top); ctx.lineTo(zx, bottom); ctx.stroke();
      }
      if (yPlan.min <= 0 && yPlan.max >= 0) {
        const zy = yPos(0);
        ctx.beginPath(); ctx.moveTo(left, zy); ctx.lineTo(right, zy); ctx.stroke();
      }
      ctx.restore();
    }
    const drawTrace = (tracePoints, dashed, alpha) => {
      ctx.save();
      ctx.strokeStyle = dashed ? colors.ink : colors.trace;
      ctx.lineWidth = dashed ? 1.5 : 2;
      if (alpha !== undefined) ctx.globalAlpha = alpha;
      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let connected = false;
      for (const [x, y] of tracePoints) {
        if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) { connected = false; continue; }
        if (scatter) {
          ctx.moveTo(xPos(x) + 3, yPos(y));
          ctx.arc(xPos(x), yPos(y), 3, 0, 2 * Math.PI);
        } else if (bars) {
          ctx.moveTo(xPos(x), yPos(0));
          ctx.lineTo(xPos(x), yPos(y));
        } else {
          if (connected) ctx.lineTo(xPos(x), yPos(y));
          else ctx.moveTo(xPos(x), yPos(y));
          connected = true;
        }
      }
      ctx.stroke();
      ctx.restore();
    };
    if (fit) {
      ctx.strokeStyle = colors.ink;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      fit.forEach(([x, y], i) => {
        if (i) ctx.lineTo(xPos(x), yPos(y));
        else ctx.moveTo(xPos(x), yPos(y));
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const extra of extraTraces || []) {
      drawTrace(extra.points, !!extra.dashed, extra.dashed ? 0.55 : 0.85);
    }
    if (area) {
      ctx.save();
      ctx.fillStyle = colors.trace;
      ctx.globalAlpha = .2;
      const inside = points.filter(([x, y]) => y !== null && x >= area[0] && x <= area[1]);
      if (inside.length) {
        ctx.beginPath();
        ctx.moveTo(xPos(inside[0][0]), yPos(0));
        for (const [x, y] of inside) ctx.lineTo(xPos(x), yPos(y));
        ctx.lineTo(xPos(inside.at(-1)[0]), yPos(0));
        ctx.fill();
      }
      ctx.restore();
    }
    drawTrace(points, false);
    if (Number.isFinite(cursor)) {
      const x = xPos(cursor);
      ctx.strokeStyle = colors.ink;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
    }
    if (markers && markers.length) {
      ctx.save();
      ctx.lineWidth = 1.75;
      for (const m of markers) {
        if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
        const px = xPos(m.x), py = yPos(m.y);
        ctx.strokeStyle = m.muted ? colors.ink : colors.trace;
        ctx.fillStyle = m.muted ? colors.ink : colors.trace;
        if (m.kind === "cross") {
          ctx.beginPath();
          ctx.moveTo(px - 4, py - 4); ctx.lineTo(px + 4, py + 4);
          ctx.moveTo(px - 4, py + 4); ctx.lineTo(px + 4, py - 4);
          ctx.stroke();
        } else if (m.kind === "circle") {
          ctx.beginPath();
          ctx.arc(px, py, 4.2, 0, 2 * Math.PI);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function chart(title, points, options) {
    const figure = document.createElement("figure");
    figure.className = "planner-plot";
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", title);
    charts.set(canvas, { points, ...options });
    figure.append(el("figcaption", title), canvas);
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
    const [first, last] = spec?.xDrawn || spec?.xDomain || [0, 1];
    const rect = canvas.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left - 60) / Math.max(1, rect.width - 74)));
    return first + (last - first) * fraction;
  }
  window.addEventListener("resize", redraw);
  document.addEventListener("planner:view", redraw);
  window.PlannerPlots = Object.freeze({ chart, draw, format, table, setCursor, xAt });
})();
