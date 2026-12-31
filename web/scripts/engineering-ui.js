/* Planner UI for the offline engineering models. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const el = (tag, text = "") => Object.assign(document.createElement(tag), { textContent: text });
  const { draw, format, table } = window.PlannerPlots;
  const chart = (title, points, options) => window.PlannerPlots.chart(title, points, { ...options, height: 180 });

  const timingCharts = new WeakMap();

  function drawTiming(canvas) {
    const waveform = timingCharts.get(canvas);
    const width = canvas.clientWidth;
    if (!waveform || width < 1) return;
    const channels = [{ name: "CLK", kind: "clk", values: null }, ...waveform.signals];
    const rowHeight = 36, top = 16, bottom = 26, left = 86, right = width - 16;
    if (right <= left) return;
    const cssHeight = top + channels.length * rowHeight + bottom;
    canvas.style.height = cssHeight + "px";
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(cssHeight * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);

    const style = getComputedStyle(canvas);
    const colors = {
      ink: style.color,
      grid: style.getPropertyValue("--c-line").trim(),
      trace: style.getPropertyValue("--c-link").trim() || style.color
    };

    const slots = waveform.cycles + 1;
    const xAt = t => left + (right - left) * (t / slots);

    ctx.font = "11px system-ui";
    ctx.save();
    ctx.strokeStyle = colors.grid;
    ctx.setLineDash([4, 4]);
    for (let k = 1; k <= waveform.cycles; k++) {
      const px = xAt(k);
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, top + channels.length * rowHeight);
      ctx.stroke();
    }
    ctx.restore();

    const stride = Math.max(1, Math.ceil(slots / 12));
    ctx.fillStyle = colors.ink;
    ctx.textAlign = "center";
    for (let k = 0; k < slots; k += stride) {
      const label = k < waveform.cycles ? "t" + k : "Final";
      ctx.fillText(label, xAt(k + 0.5), top + channels.length * rowHeight + 16);
    }
    if ((slots - 1) % stride !== 0) {
      ctx.fillText("Final", xAt(waveform.cycles + 0.5), top + channels.length * rowHeight + 16);
    }

    channels.forEach((ch, rowIdx) => {
      const yTop = top + rowIdx * rowHeight;
      const yHigh = yTop + 7;
      const yLow = yTop + rowHeight - 9;

      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, yTop + rowHeight);
      ctx.lineTo(right, yTop + rowHeight);
      ctx.stroke();

      ctx.fillStyle = ch.kind === "state" ? colors.trace : colors.ink;
      ctx.textAlign = "right";
      ctx.fillText(ch.name, left - 8, (yHigh + yLow) / 2 + 4);

      ctx.strokeStyle = ch.kind === "state" || ch.kind === "output" ? colors.trace : colors.ink;
      ctx.lineWidth = ch.kind === "state" ? 2.2 : 1.7;
      ctx.beginPath();

      if (ch.kind === "clk") {
        ctx.moveTo(xAt(0), yHigh);
        for (let k = 0; k < slots; k++) {
          ctx.lineTo(xAt(k + 0.5), yHigh);
          ctx.lineTo(xAt(k + 0.5), yLow);
          ctx.lineTo(xAt(k + 1), yLow);
          if (k + 1 < slots) ctx.lineTo(xAt(k + 1), yHigh);
        }
      } else {
        const vals = ch.values;
        for (let k = 0; k < vals.length; k++) {
          const y = vals[k] ? yHigh : yLow;
          const x0 = xAt(k);
          const x1 = xAt(k + 1);
          if (k === 0) ctx.moveTo(x0, y);
          else ctx.lineTo(x0, y);
          ctx.lineTo(x1, y);
        }
      }
      ctx.stroke();
    });
  }

  function timingDiagram(title, waveform) {
    const figure = document.createElement("figure");
    figure.className = "planner-plot";
    const canvas = document.createElement("canvas");
    canvas.className = "digital-timing-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", title);
    timingCharts.set(canvas, waveform);
    figure.append(el("figcaption", title), canvas);
    return figure;
  }

  function renderKmap(kmap) {
    const wrapper = document.createElement("div");
    wrapper.className = "engineering-table digital-kmap";
    const tbl = document.createElement("table");
    tbl.createCaption().textContent = "Karnaugh map (" + kmap.rowLabel + " \\ " + kmap.colLabel + ")";
    const headRow = tbl.createTHead().insertRow();
    const corner = el("th", kmap.rowLabel + " \\ " + kmap.colLabel);
    corner.scope = "col";
    headRow.append(corner);
    for (const colHdr of kmap.colHeaders) {
      const th = el("th", colHdr);
      th.scope = "col";
      headRow.append(th);
    }
    const body = tbl.createTBody();
    kmap.rowHeaders.forEach((rowHdr, r) => {
      const tr = body.insertRow();
      const th = el("th", rowHdr);
      th.scope = "row";
      tr.append(th);
      kmap.cells[r].forEach(cell => {
        const td = document.createElement("td");
        if (cell.value === "1") td.className = "is-one";
        else if (cell.value === "X") td.className = "is-dontcare";
        td.append(document.createTextNode(cell.value), el("small", "m" + cell.index));
        tr.append(td);
      });
    });
    wrapper.append(tbl);
    return wrapper;
  }

  const fieldMapCharts = new WeakMap();

  function drawFieldMap(canvas) {
    const data = fieldMapCharts.get(canvas);
    const width = canvas.clientWidth;
    if (!data || width < 1) return;
    const cssHeight = Math.min(width, 340);
    canvas.style.height = cssHeight + "px";
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(cssHeight * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);

    const style = getComputedStyle(canvas);
    const bodyBg = getComputedStyle(document.body).backgroundColor || "#fff";
    const colors = {
      ink: style.color,
      bg: bodyBg,
      grid: style.getPropertyValue("--c-line").trim() || "rgba(128,128,128,0.25)",
      trace: style.getPropertyValue("--c-link").trim() || style.color
    };

    const padTop = 18, padBottom = 30, padSide = 44;
    const side = Math.max(40, Math.min(width - 2 * padSide, cssHeight - padTop - padBottom));
    const cx0 = width / 2;
    const cy0 = padTop + side / 2;
    const half = side / 2;
    const xAt = x => cx0 + (x / data.span) * half;
    const yAt = y => cy0 - (y / data.span) * half;

    ctx.font = "11px system-ui";
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx0 - half, cy0 - half, side, side);

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx0, cy0 - half); ctx.lineTo(cx0, cy0 + half);
    ctx.moveTo(cx0 - half, cy0); ctx.lineTo(cx0 + half, cy0);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = colors.ink;
    ctx.textAlign = "center";
    ctx.fillText("-" + format(data.span) + " m", cx0 - half, cy0 + half + 16);
    ctx.fillText("0", cx0, cy0 + half + 16);
    ctx.fillText("+" + format(data.span) + " m", cx0 + half, cy0 + half + 16);
    ctx.textAlign = "right";
    ctx.fillText("+" + format(data.span), cx0 - half - 6, cy0 - half + 8);
    ctx.fillText("0", cx0 - half - 6, cy0 + 4);
    ctx.fillText("-" + format(data.span), cx0 - half - 6, cy0 + half + 4);

    const mags = data.grid.map(pt => pt.mag).filter(m => m > 0).sort((a, b) => a - b);
    const refMag = mags.length ? mags[Math.floor(mags.length * 0.5)] : 1;
    const cellStep = side / Math.max(4, data.gridN - 1);
    const maxArrow = Math.min(18, cellStep * 0.72);

    ctx.strokeStyle = colors.trace;
    ctx.fillStyle = colors.trace;
    ctx.lineWidth = 1.4;
    for (const pt of data.grid) {
      if (!(pt.mag > 0)) continue;
      const ux = pt.vx / pt.mag;
      const uy = -pt.vy / pt.mag;
      const len = maxArrow * (0.28 + 0.72 * Math.tanh(pt.mag / (2 * refMag)));
      const sx = xAt(pt.x);
      const sy = yAt(pt.y);
      const x1 = sx - 0.45 * len * ux;
      const y1 = sy - 0.45 * len * uy;
      const x2 = sx + 0.55 * len * ux;
      const y2 = sy + 0.55 * len * uy;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      const head = 4;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.lineTo(x2 - head * Math.cos(ang - 0.55), y2 - head * Math.sin(ang - 0.55));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(ang + 0.55), y2 - head * Math.sin(ang + 0.55));
      ctx.stroke();
    }

    for (const s of data.sources) {
      if (Math.abs(s.x) > data.span || Math.abs(s.y) > data.span) continue;
      const px = xAt(s.x);
      const py = yAt(s.y);
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, 2 * Math.PI);
      ctx.fillStyle = colors.ink;
      ctx.fill();
      ctx.strokeStyle = colors.trace;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = colors.bg;
      ctx.textAlign = "center";
      ctx.fillText(s.value >= 0 ? "+" : "-", px, py + 3.5);
    }

    if (Math.abs(data.probe.x) <= data.span && Math.abs(data.probe.y) <= data.span) {
      const px = xAt(data.probe.x);
      const py = yAt(data.probe.y);
      ctx.strokeStyle = colors.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }

  function fieldMapDiagram(title, data) {
    const figure = document.createElement("figure");
    figure.className = "planner-plot";
    const canvas = document.createElement("canvas");
    canvas.className = "field-map-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", title);
    fieldMapCharts.set(canvas, data);
    figure.append(el("figcaption", title), canvas);
    return figure;
  }

  const polarCharts = new WeakMap();

  function drawPolarPattern(canvas) {
    const data = polarCharts.get(canvas);
    const width = canvas.clientWidth;
    if (!data || width < 1) return;
    const cssHeight = Math.min(width, 320);
    canvas.style.height = cssHeight + "px";
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(cssHeight * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);

    const style = getComputedStyle(canvas);
    const bodyBg = getComputedStyle(document.body).backgroundColor || "#fff";
    const colors = {
      ink: style.color,
      bg: bodyBg,
      grid: style.getPropertyValue("--c-line").trim() || "rgba(128,128,128,0.25)",
      trace: style.getPropertyValue("--c-link").trim() || style.color
    };

    const cx = width / 2;
    const cy = cssHeight / 2;
    const radius = Math.max(30, Math.min(width, cssHeight) / 2 - 28);

    ctx.font = "11px system-ui";
    ctx.strokeStyle = colors.grid;
    ctx.fillStyle = colors.ink;
    ctx.lineWidth = 1;

    for (const [frac, label] of [[1, "0 dB"], [2 / 3, "-10"], [1 / 3, "-20"]]) {
      ctx.save();
      if (frac < 1) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius * frac, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
      ctx.textAlign = "left";
      ctx.fillText(label, cx + 4, cy - radius * frac + 12);
    }

    for (const deg of [0, 90, 180, 270]) {
      const rad = deg * Math.PI / 180;
      const xEnd = cx + radius * Math.sin(rad);
      const yEnd = cy - radius * Math.cos(rad);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(xEnd, yEnd);
      ctx.stroke();
      const lx = cx + (radius + 14) * Math.sin(rad);
      const ly = cy - (radius + 14) * Math.cos(rad);
      ctx.textAlign = "center";
      ctx.fillText(deg + " deg", lx, ly + 4);
    }

    ctx.strokeStyle = colors.trace;
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.polarPoints.forEach((pt, idx) => {
      const rNorm = Math.max(0, (Math.max(-30, pt.db) + 30) / 30);
      const rad = pt.deg * Math.PI / 180;
      const px = cx + radius * rNorm * Math.sin(rad);
      const py = cy - radius * rNorm * Math.cos(rad);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
  }

  function polarDiagram(title, data) {
    const figure = document.createElement("figure");
    figure.className = "planner-plot";
    const canvas = document.createElement("canvas");
    canvas.className = "antenna-polar-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", title);
    polarCharts.set(canvas, data);
    figure.append(el("figcaption", title), canvas);
    return figure;
  }

  const answer = text => Object.assign(el("p", text), { className: "engineering-answer" });

  // Shows a matrix textarea as boxes. The textarea stays the value the form sends.
  function matrixGrid(source, readCell) {
    const name = source.dataset.matrix;
    const [maxRows, maxCols] = source.dataset.max.split(" ").map(Number);
    const cells = source.value.trim().split("\n").map(row => row.trim().split(/\s+/)); // keeps values hidden by a smaller size
    let rows = cells.length, cols = cells[0].length;
    const lock = { rows: false, cols: false, square: false };
    const head = el("div"), grid = el("div"), note = el("p");
    head.className = "matrix-head";
    grid.className = "matrix-grid";
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", name);
    note.className = "cgpa-hint matrix-note";
    note.setAttribute("aria-live", "polite");
    head.append(el("strong", name));
    source.after(head, grid, note);

    const steppers = ["rows", "cols"].map(side => {
      const box = el("span"), count = el("span"), word = el("span");
      box.className = "matrix-size";
      const button = (text, by) => {
        const node = el("button", text);
        node.type = "button";
        node.addEventListener("click", () => {
          api.resize(side === "rows" || lock.square ? rows + by : rows, side === "cols" || lock.square ? cols + by : cols);
          changed();
        });
        return node;
      };
      const less = button("−", -1), more = button("+", 1);
      box.append(word, less, count, more);
      head.append(box);
      return () => {
        const square = lock.square && side === "rows";
        const value = side === "rows" ? rows : cols, max = square ? Math.min(maxRows, maxCols) : side === "rows" ? maxRows : maxCols;
        box.hidden = lock[side] || (lock.square && side === "cols");
        word.textContent = square ? "Size" : side === "rows" ? "Rows" : "Columns";
        count.textContent = value;
        less.disabled = value <= 1;
        more.disabled = value >= max;
        less.setAttribute("aria-label", name + ": fewer " + (square ? "rows and columns" : side === "rows" ? "rows" : "columns"));
        more.setAttribute("aria-label", name + ": more " + (square ? "rows and columns" : side === "rows" ? "rows" : "columns"));
      };
    });

    function write() {
      source.value = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) =>
        readCell(cells[i]?.[j] ?? "")).join(" ")).join("\n");
    }
    function changed() {
      write();
      source.dispatchEvent(new Event("input", { bubbles: true }));
    }
    function render() {
      const focused = grid.contains(document.activeElement) ? document.activeElement.dataset.at : "";
      grid.style.setProperty("--cols", cols);
      grid.replaceChildren(...Array.from({ length: rows * cols }, (_, n) => {
        const i = Math.floor(n / cols), j = n % cols, input = el("input");
        input.dataset.at = i + " " + j;
        input.value = cells[i]?.[j] ?? "";
        input.placeholder = "0";
        input.maxLength = 30;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.setAttribute("aria-label", name + " row " + (i + 1) + (maxCols > 1 ? ", column " + (j + 1) : ""));
        return input;
      }));
      steppers.forEach(update => update());
      if (focused) at(...focused.split(" ").map(Number))?.focus();
    }
    const at = (i, j) => i >= 0 && j >= 0 && i < rows && j < cols ? grid.children[i * cols + j] : null;
    const place = input => input.dataset.at.split(" ").map(Number);

    grid.addEventListener("input", event => {
      const [i, j] = place(event.target);
      (cells[i] ??= [])[j] = event.target.value;
      write();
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
      const text = event.clipboardData.getData("text").trim();
      if (!/[\s,;]/.test(text)) return;
      event.preventDefault();
      const block = text.split(/\r?\n|;/).map(row => row.includes("\t") ? row.split("\t").map(cell => cell.trim()) : row.trim().split(/[\s,]+/));
      const [i, j] = place(event.target);
      const wide = Math.max(...block.map(row => row.length));
      let r = lock.rows ? rows : Math.min(maxRows, Math.max(rows, i + block.length));
      let c = lock.cols ? cols : Math.min(maxCols, Math.max(cols, j + wide));
      if (lock.square) r = c = Math.max(r, c);
      block.slice(0, r - i).forEach((row, y) => row.slice(0, c - j).forEach((cell, x) => { (cells[i + y] ??= [])[j + x] = cell; }));
      api.resize(r, c);
      note.textContent = i + block.length > r || j + wide > c ? "Some pasted values did not fit in " + name + " and were left out." : "";
      changed();
    });

    const api = {
      load(values) {
        cells.splice(0, cells.length, ...values.map(row => row.map(String)));
        api.resize(values.length, values[0].length);
      },
      get rows() { return rows; },
      get cols() { return cols; },
      resize(r, c, locks = {}) {
        Object.assign(lock, locks);
        rows = Math.min(maxRows, Math.max(1, r));
        cols = Math.min(maxCols, Math.max(1, c));
        note.textContent = "";
        write();
        render();
      },
      // shortcut: sizes only, compare before resizing so typing keeps its box
      fit(r, c, locks) {
        if (r === rows && c === cols && Object.keys(locks).every(key => lock[key] === locks[key])) return;
        api.resize(r, c, locks);
      }
    };
    api.resize(rows, cols);
    return api;
  }

  function matrixView(caption, rows) {
    const view = table(caption, [], rows);
    view.classList.add("matrix-view");
    view.firstChild.deleteTHead();
    return view;
  }

  // Show simple rational results when the computed value agrees to roundoff.
  function matrixNumber(value) {
    if (!value || Number.isInteger(value)) return String(value);
    return window.PlannerBlood.ask("pages_tool", "fraction", { value }) || format(value);
  }

  function solutionSteps(steps) {
    const details = el("details"), controls = el("div"), host = el("div"), label = el("p");
    details.className = "matrix-steps";
    label.setAttribute("aria-live", "polite");
    const count = steps.length - 1;
    const seek = el("input");
    seek.type = "range";
    seek.min = 0;
    seek.max = count;
    seek.setAttribute("aria-label", "Solution step");
    details.append(el("summary", "Step-by-step solution (" + steps.length + ")"), controls, label, host);
    const prev = el("button", "Previous"), next = el("button", "Next"), counter = el("strong");
    prev.type = next.type = "button";
    controls.append(prev, counter, next);
    if (steps.length > 5) controls.append(seek);
    seek.oninput = () => show(Number(seek.value));
    let at = 0;
    function show(i) {
      at = i;
      const step = steps[i];
      label.textContent = step.text;
      counter.textContent = (i + 1) + " / " + steps.length;
      seek.value = i;
      seek.setAttribute("aria-valuetext", counter.textContent);
      prev.disabled = i === 0;
      next.disabled = i === count;
      if (!step.rows?.length) {
        host.replaceChildren();
        return;
      }
      const view = matrixView("Step " + (i + 1), step.rows.map(line => line.map(matrixNumber)));
      for (const tr of view.firstChild.rows) {
        if (tr.cells[step.width]) tr.cells[step.width].classList.add("matrix-divider");
        if (step.changed.includes(tr.rowIndex)) tr.classList.add("matrix-changed");
      }
      host.replaceChildren(view);
    }
    prev.onclick = () => show(at - 1);
    next.onclick = () => show(at + 1);
    details.open = true;
    show(0);
    return details;
  }

  const formatComplexText = (re, im) => {
    const sign = im < 0 ? " - j" : " + j";
    return format(re) + sign + format(Math.abs(im));
  };

  function matrixResult(op, out, result) {
    const num = matrixNumber;
    const line = text => result.append(el("p", text));
    const headline = text => result.append(answer(text));
    const display = (caption, rows) => result.append(matrixView(caption, rows.map(row => row.map(num))));
    const vector = v => "(" + v.map(num).join(", ") + ")ᵀ";
    const columns = rows => rows[0].map((_, j) => rows.map(row => row[j]));
    const indices = list => list.map(x => x + 1).join(", ") || "none";
    function family(v, basis) {
      headline("x = " + vector(v));
      if (basis.length) {
        line("Add any linear combination of these directions to x.");
        display("Free directions · columns", columns(basis));
      }
    }
    if (out.kind === "system") {
      if (out.solution === "none") headline("No solution");
      else family(out.value, out.basis);
      line(out.solution === "none" ? "A row has zero coefficients and a nonzero right-hand side." :
        out.solution === "unique" ? "Unique solution" : "Infinitely many solutions · free columns " + indices(out.free));
      const augmented = matrixView("Reduced [A | b]", out.rows.map(row => row.map(num)));
      for (const tr of augmented.firstChild.rows) tr.cells[out.width].classList.add("matrix-divider");
      result.append(augmented);
    } else if (out.kind === "reduction") {
      headline("Rank " + out.pivots.length + " · Nullity " + out.free.length);
      line("Pivot columns " + indices(out.pivots) + " · Free columns " + indices(out.free));
      if (op === "bases") {
        if (out.pivots.length) {
          display("Row space · basis rows", out.rows.slice(0, out.pivots.length));
          display("Range · original pivot columns", out.columns);
        } else line("The row and column spaces contain only zero.");
        if (out.basis.length) display("Kernel · basis columns", columns(out.basis));
        else line("The null space contains only zero.");
      } else display(op === "ref" ? "Row echelon form" : "Reduced row echelon form", out.rows);
    } else if (out.kind === "characteristic") {
      headline("p(λ) = " + out.polynomial);
      line("Cayley–Hamilton gives " + out.matrixPolynomial + " = 0.");
      display("Computed p(A)", out.residual);
      line("Largest absolute residual ≈ " + format(out.residualSize));
      if (out.inverse) {
        line("A⁻¹ = " + out.inverseFormula);
        display("Inverse from p(A)", out.inverse);
      } else line("No reliable inverse from this polynomial. Check the rank of A.");
    } else if (out.kind === "polynomial") {
      headline("p(A) = " + out.matrixPolynomial);
      display("Evaluated matrix", out.value);
    } else if (out.kind === "lu") {
      headline("PA = LU");
      display("Permutation P", out.p); display("Lower L", out.l); display("Upper U", out.u);
    } else if (out.kind === "qr") {
      headline("A = QR");
      display("Gram–Schmidt · orthogonal columns", out.orthogonal);
      display("Orthonormal Q", out.q); display("Upper triangular R", out.r);
    } else if (out.kind === "adjugate") {
      headline("det A = " + num(out.det));
      display("Minors", out.minors); display("Cofactors", out.signed); display("Adjugate", out.value);
    } else if (out.kind === "cramer") {
      headline("det A = " + num(out.det));
      result.append(table("Cramer’s rule", ["Variable", "det Aᵢ", "det Aᵢ / det A"], out.value.map((v, i) =>
        ["x" + (i + 1), num(out.determinants[i]), num(v)])));
    } else if (out.kind === "diagonal") {
      headline(out.p ? "A = PDP⁻¹" : "Not diagonalizable over ℝ");
      for (const g of out.groups) display("λ = " + num(g.lambda) + " · multiplicity " + g.count + " · eigenvectors", columns(g.basis));
      if (out.p) { display("P", out.p); display("D", out.d); display("P⁻¹", out.inverse); }
    } else if (out.kind === "quadratic") {
      headline(out.classification + " · bᵀAb = " + num(out.value));
      line("Positive " + out.pos + " · Negative " + out.neg + " · Zero " + (out.values.length - out.pos - out.neg));
      line("On the unit sphere, minimum ≈ " + num(Math.min(...out.values)) + " and maximum ≈ " + num(Math.max(...out.values)) + ".");
      display("Symmetric part S", out.symmetric); display("Orthogonal axes Q", out.q); display("D = QᵀSQ", out.d);
    } else if (out.kind === "least") {
      family(out.x, out.basis);
      line("Residual norm ‖b − Ax‖₂ ≈ " + num(out.residualSize));
      result.append(table("Projection onto Col(A)", ["Row", "Ax", "b − Ax"], out.projection.map((x, i) => [i + 1, num(x), num(out.residual[i])])));
    } else if (out.kind === "geometry") {
      headline("Angle ≈ " + format(out.angle) + "°" + (out.orthogonal ? " · Orthogonal" : ""));
      line("A · b = " + num(out.dot) + "   ·   ‖A‖ = " + num(out.length) + "   ·   ‖b‖ = " + num(out.other));
      line("Distance = " + num(out.distance));
      line("Projection of b onto A = " + vector(out.projection));
    } else if (out.kind === "transform") {
      headline("T(b) = " + vector(out.value));
      line("Rank " + out.rank + " · Nullity " + out.nullity);
      line((out.injective ? "One-to-one" : "Not one-to-one") + " · " + (out.onto ? "Onto" : "Not onto"));
    } else if (out.kind === "scalar") {
      headline((op === "trace" ? "tr A" : op === "rank" ? "Rank of A" : "det A") + " = " + num(out.value));
      if (op === "rank") line("Nullity = " + out.nullity);
      if (op === "determinant" && out.value === 0) line("A has no inverse.");
    } else if (out.kind === "eigenvalues") {
      result.append(table("Eigenvalues of A", ["", "Value", "Magnitude"], out.value.map((e, i) =>
        ["λ" + (i + 1), e.im ? formatComplexText(e.re, e.im) : num(e.re), Math.hypot(e.re, e.im)])));
    } else {
      display({ add: "A + B", subtract: "A − B", multiply: "AB", inverse: "A⁻¹", transpose: "Aᵀ",
        similarity: "B⁻¹AB", power: "A^(" + out.degree + ")" }[op], out.value);
    }
    result.prepend(solutionSteps(out.walkthrough));
  }

  function init() {
    const root = $("view-engineering");
    if (!root) return;
    const solver = window.EngineeringTools;
    const mathTools = window.MathTools;
    const controlTools = window.ControlTools;
    const digitalTools = window.DigitalTools;
    const powerTools = window.PowerTools;
    const commTools = window.CommTools;
    const fieldTools = window.FieldTools;
    const signalTools = window.SignalTools;
    const utilityTools = window.UtilityTools;
    const tool = $("engineering-tool");
    const panels = [...root.querySelectorAll("[data-engineering-panel]")];
    const syncPicker = window.EngineeringPicker.init(tool, root);

    const smithLoad = $("engineering-smith-load");
    const smithR = $("engineering-smith-resistance"), smithX = $("engineering-smith-reactance");
    let smithParts = { re: Number(smithR.value), im: Number(smithX.value) };
    const updateSmithLoad = (range, part) => {
      smithParts[part] = Number(range.value);
      const { re, im } = smithParts;
      smithLoad.value = re + (im < 0 ? " - j" : " + j") + Math.abs(im);
      smithLoad.dispatchEvent(new Event("input", { bubbles: true }));
    };
    smithR.addEventListener("input", () => updateSmithLoad(smithR, "re"));
    smithX.addEventListener("input", () => updateSmithLoad(smithX, "im"));

    // One box for every maths question. Keys either insert at the cursor or wrap what is already typed.
    const ask = $("engineering-ask");
    const topic = $("math-topic"), guided = $("math-guided");
    const savedFields = new Map();
    let group, activeTopic;
    for (const [id, [course, title]] of Object.entries(window.MathAsk.topics)) {
      if (group?.label !== course) {
        group = el("optgroup");
        group.label = course;
        topic.append(group);
      }
      const option = el("option",title);
      option.value = id;
      group.append(option);
    }
    topic.addEventListener("change", () => {
      if (activeTopic) savedFields.set(activeTopic, Array.from(guided.querySelectorAll("input"), input => input.value));
      activeTopic = topic.value;
      ask.disabled = !!activeTopic;
      for (const box of ask.form.querySelectorAll(".ask-box, .ask-keys, .ask-examples")) box.hidden = !!activeTopic;
      guided.replaceChildren();
      guided.hidden = !activeTopic;
      if (!activeTopic) return;
      const [, , hint, fields] = window.MathAsk.topics[activeTopic];
      const note = el("p",hint), grid = el("div");
      note.className = "cgpa-hint";
      grid.className = "math-inputs";
      fields.forEach(([name, example], i) => {
        const label = el("label"), input = el("input");
        input.name = "courseField";
        input.required = true;
        input.maxLength = 110;
        input.spellcheck = false;
        input.value = savedFields.get(activeTopic)?.[i] ?? example;
        label.append(el("span",name),input);
        grid.append(label);
      });
      guided.append(note,grid);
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

    // An entry that is not a number goes through as typed, so the tool can say which entry is wrong.
    const readCell = text => {
      if (!text.trim()) return "0";
      try { return String(solver.constant(text, "Entry")); } catch { return text.replace(/[\s,;]+/g, "_"); }
    };
    function matrixForm(panel, fit) {
      const form = root.querySelector('[data-engineering-panel="' + panel + '"]');
      const grids = Object.fromEntries([...form.querySelectorAll("textarea[data-matrix]")].map(source => [source.name, matrixGrid(source, readCell)]));
      if (panel === "matrix") {
        const examples = {
          network: ["system", [[3,-1],[-1,4]], [[5],[10]],
            "Two meshes share 1 Ω, with separate 2 Ω and 3 Ω resistors. Solve for clockwise currents with 5 V and 10 V sources."],
          scan: ["least", [[1,1,0,0],[0,0,1,1],[1,0,1,0],[0,1,0,1],[1,0,0,1]], [[3],[7],[4],[6],[5]],
            "Reconstruct four pixels in row order from two row sums, two column sums and the main diagonal sum."],
          free: ["system", [[1,2,1],[2,4,2],[0,1,1]], [[4],[8],[2]],
            "One equation repeats another. Look for the free variable in the reduced system."],
          cayley: ["cayley", [[2,1,0],[1,2,0],[0,0,4]], null,
            "Use the cubic characteristic equation to express the inverse as a quadratic in A."],
          fit: ["least", [[1,0],[1,1],[1,2],[1,3]], [[1],[2],[2],[4]],
            "Fit a straight line. The first coefficient is the intercept and the second is the slope."],
        };
        const selector = form.querySelector("[data-matrix-example]");
        const description = form.querySelector("[data-matrix-description]");
        selector.addEventListener("change", () => {
          const example = examples[selector.value];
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
      const update = () => fit(grids, form);
      form.addEventListener("input", update);
      form.addEventListener("change", update);
      update();
    }
    const free = { rows: false, cols: false, square: false };
    const square = { ...free, square: true }, fixed = { ...free, rows: true, cols: true };
    matrixForm("matrix", ({ matrixA: a, matrixB: b, vectorB: vector }, form) => {
      const op = form.elements.operation.value;
      const needs = { matrixB: ["add", "subtract", "multiply", "similarity"].includes(op),
        vectorB: ["system", "cramer", "least", "geometry", "quadratic", "transform"].includes(op) };
      form.querySelector("[data-matrix-hint]").textContent = form.elements.operation.selectedOptions[0].dataset.hint || "";
      for (const [name, needed] of Object.entries(needs)) {
        form.elements[name].disabled = !needed;
        form.elements[name].closest(".matrix-field").hidden = !needed;
      }
      for (const [name, mode] of [["matrixPower", "power"], ["coefficients", "polynomial"]]) {
        const input = form.elements[name];
        input.disabled = input.closest("label").hidden = op !== mode;
      }
      const isSquare = ["cramer", "inverse", "determinant", "eigenvalues", "diagonal", "power", "trace",
        "polynomial", "cayley", "lu", "adjugate", "quadratic", "similarity"].includes(op);
      if (isSquare) a.fit(a.rows, a.rows, square);
      else if (op === "geometry") a.fit(a.rows, 1, { ...free, cols: true });
      else a.fit(a.rows, a.cols, free);
      if (needs.vectorB) vector.fit(op === "transform" ? a.cols : a.rows, 1, fixed);
      if (["add", "subtract", "similarity"].includes(op)) b.fit(a.rows, a.cols, fixed);
      if (op === "multiply") b.fit(a.cols, b.cols, { ...free, rows: true });
    });
    matrixForm("statespace", ({ matrixA: a, matrixB: b, matrixC: c, matrixD: d }) => {
      a.fit(a.rows, a.rows, square);
      b.fit(a.rows, b.cols, { ...free, rows: true });
      c.fit(c.rows, a.rows, { ...free, cols: true });
      d.fit(c.rows, b.cols, fixed);
    });

    const complexForm = root.querySelector('[data-engineering-panel="complex"]');
    const complexFields = [...complexForm.querySelectorAll("[data-complex]")];
    const complexParts = (name, form, unit) => {
      const a = String(solver.constant(complexForm.elements[name + "a"].value, "The first box"));
      const b = String(solver.constant(complexForm.elements[name + "b"].value, "The second box"));
      return mathTools.complex("convert", form === "rect" ? { re: a, im: b } : a + "<" + b, "", unit);
    };
    let complexShown = { unit: "deg", z1: "rect", z2: "rect" };
    function updateComplexFields() {
      const unit = complexForm.elements.angleUnit.value, now = { unit };
      for (const field of complexFields) {
        const name = field.dataset.complex, [first, second] = field.querySelectorAll(".complex-row input");
        const form = now[name] = complexForm.elements[name + "form"].value, polar = form === "polar";
        // Changing the form or the angle unit keeps the same number.
        if (form !== complexShown[name] || (polar && unit !== complexShown.unit)) {
          try {
            const z = complexParts(name, complexShown[name], complexShown.unit);
            first.value = format(polar ? z.magnitude : z.re);
            second.value = format(polar ? (unit === "deg" ? z.angleDeg : z.angleRad) ?? 0 : z.im);
          } catch {} // not a number yet, so there is nothing to convert
        }
        const label = field.querySelector("legend").textContent;
        first.setAttribute("aria-label", label + (polar ? ", size" : ", real part"));
        second.setAttribute("aria-label", label + (polar ? ", angle" : ", imaginary part"));
        field.querySelector(".complex-join").textContent = polar ? "∠" : "+ j";
        field.querySelector(".complex-unit").textContent = !polar ? "" : unit === "deg" ? "°" : "rad";
      }
      complexShown = now;
      const alone = complexForm.elements.operation.value === "convert";
      complexFields[1].hidden = alone;
      complexFields[1].disabled = alone;
    }
    complexForm.addEventListener("change", updateComplexFields);
    updateComplexFields();

    const rectifierForm = root.querySelector('[data-engineering-panel="rectifier"]');
    rectifierForm.addEventListener("change", () => {
      $("engineering-rectifier-supply").textContent = rectifierForm.elements.circuit.value === "three-phase"
        ? "Line-to-line voltage (V RMS)" : "Supply voltage (V RMS)";
    });

    const statsMode = $("engineering-stats-mode");
    const statsSections = [...root.querySelectorAll("[data-stats-mode]")];
    function updateStatsFields() {
      if (!statsMode) return;
      for (const section of statsSections) {
        const active = section.dataset.statsMode === statsMode.value;
        section.hidden = !active;
        section.querySelectorAll("input, textarea, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
    }
    if (statsMode) {
      statsMode.addEventListener("change", updateStatsFields);
      updateStatsFields();
    }

    const dcMode = $("engineering-dc-mode");
    function updateDcFields() {
      if (!dcMode) return;
      const separate = dcMode.value === "separately";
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
      const changeBase = puMode.value === "change_base";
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
      const threePh = pfcSys.value === "three-phase";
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
      const isAnalog = modMode.value === "am" || modMode.value === "fm";
      for (const grp of modGroups) {
        const active = grp.dataset.modGroup === (isAnalog ? "analog" : "digital");
        grp.hidden = !active;
        grp.querySelectorAll("input, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
      for (const sub of modAnalogSubs) {
        const active = isAnalog && sub.dataset.modAnalog === modMode.value;
        sub.hidden = !active;
        sub.querySelectorAll("input, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
    }
    if (modMode) {
      modMode.addEventListener("change", updateModFields);
      updateModFields();
    }

    const infoMode = $("engineering-info-mode");
    const infoSections = [...root.querySelectorAll("[data-info-mode]")];
    function updateInfoFields() {
      if (!infoMode) return;
      for (const section of infoSections) {
        const active = section.dataset.infoMode === infoMode.value;
        section.hidden = !active;
        section.querySelectorAll("input, textarea, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
    }
    if (infoMode) {
      infoMode.addEventListener("change", updateInfoFields);
      updateInfoFields();
    }

    const antMode = $("engineering-ant-mode");
    const antSections = [...root.querySelectorAll("[data-antenna-mode]")];
    function updateAntennaFields() {
      if (!antMode) return;
      for (const section of antSections) {
        const active = section.dataset.antennaMode === antMode.value;
        section.hidden = !active;
        section.querySelectorAll("input, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
    }
    if (antMode) {
      antMode.addEventListener("change", updateAntennaFields);
      updateAntennaFields();
    }

    const firType = $("engineering-fir-type");
    function updateFirFields() {
      if (!firType) return;
      const dual = firType.value === "bandpass" || firType.value === "bandstop";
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
      if (!unitCat || !unitFrom || !unitTo || !utilityTools) return;
      const units = utilityTools.unitNames(unitCat.value);
      const fill = (sel, selectedIdx) => {
        sel.replaceChildren();
        units.forEach((u, idx) => {
          const opt = document.createElement("option");
          opt.value = u.id;
          opt.textContent = u.name;
          if (idx === selectedIdx) opt.selected = true;
          sel.append(opt);
        });
      };
      fill(unitFrom, 0);
      fill(unitTo, 1);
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
      const isDecode = resDir.value === "decode";
      const bandCount = Number(resBands.value);
      for (const section of resSections) {
        const active = section.dataset.resistorDir === resDir.value;
        section.hidden = !active;
        section.querySelectorAll("input, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
      const needB3 = isDecode && bandCount >= 5;
      $("engineering-res-b3-wrap").hidden = !needB3;
      $("engineering-res-b3").disabled = !needB3;
      const needTcDecode = isDecode && bandCount === 6;
      $("engineering-res-tc-wrap").hidden = !needTcDecode;
      $("engineering-res-tc").disabled = !needTcDecode;
      const needTcEncode = !isDecode && bandCount === 6;
      $("engineering-res-tcval-wrap").hidden = !needTcEncode;
      $("engineering-res-tcval").disabled = !needTcEncode;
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
      for (const section of eseriesSections) {
        const active = section.dataset.eseriesMode === eseriesMode.value;
        section.hidden = !active;
        section.querySelectorAll("input, select").forEach(ctrl => { ctrl.disabled = !active; });
      }
    }
    if (eseriesMode) {
      eseriesMode.addEventListener("change", updateEseriesFields);
      updateEseriesFields();
    }

    const actions = {
      math(fields, result) {
        const { read, solutions } = window.MathAsk;
        if (fields.get("mathTopic")) {
          const solved = window.MathAsk.courseSolution(fields.get("mathTopic"), fields.getAll("courseField"));
          const line = el("p",solved.answer);
          line.className = "math-answer";
          result.append(line,solutionSteps(solved.steps));
          return "";
        }
        const question = fields.get("query"), q = read(question);
        const pod = (title, ...content) => {
          const section = el("section");
          section.className = "ask-pod";
          section.append(el("h4", title), ...content);
          result.append(section);
        };
        const maths = source => {
          const line = el("p");
          line.className = "ask-maths";
          if (window.katex) window.katex.render("\\displaystyle " + source, line, { throwOnError: false });
          else line.textContent = source;
          return line;
        };
        const plot = (tree, from, to, options = {}) => chart("", solver.graph(tree.text, from, to).shown,
          { xLabel: q.letter, yLabel: "", zeroLines: true, ...options });
        const plotPod = (title, ...args) => {
          try { pod(title, plot(...args)); } catch { /* nothing defined to draw here */ }
        };
        const at = (tree, x) => solver.math(tree.text, "value", x);
        pod(q.kind === "value" || q.kind === "function" ? "Input" : "Your question", maths(q.tex));

        if (q.kind === "value") {
          pod("Result", answer(format(at(q.tree, 0))));
          return "";
        }
        if (q.kind === "ode") {
          const out = mathTools.ode({ order: q.order, expression: q.expression, x0: q.x0, x1: q.x1, y0: q.y0, dy0: q.dy0, steps: 1000 });
          pod("Solution at the end", answer("y(" + format(out.finalX) + ") = " + format(out.finalY)));
          pod("Plot of y", chart("", out.points, { xLabel: "x", yLabel: "y" }));
          if (out.order === 2) pod("Plot of y'", chart("", out.derivativePoints, { xLabel: "x", yLabel: "y'" }));
          pod("Values", table("Values along the solution", out.order === 2 ? ["x", "y", "y'"] : ["x", "y"],
            out.points.map(([x, y], i) => out.order === 2 ? [x, y, out.derivativePoints[i][1]] : [x, y]).filter((_, i) => i % 50 === 0)));
          return "Solved numerically." + (q.ranged ? "" : " Add \"from 0 to 20\" to change the range.");
        }
        if (q.kind === "integral") {
          const { whole } = q;
          if (!q.from) {
            if (!whole) throw new Error("I can only write out simple integrals. Add a range, such as \"from 0 to 1\", to get a number.");
            pod("Result", maths(whole.tex + " + C"));
            plotPod("Plot", q.tree, -5, 5);
            return "Add a range, such as \"from 0 to 1\", to get a number.";
          }
          const a = q.from.value, b = q.to.value, pad = (b - a) * .15;
          pod("Result", answer(format(solver.math(q.tree.text, "integral", a, b))));
          plotPod("The area", q.tree, a - pad, b + pad, { area: [a, b] });
          if (whole) pod("Without the range", maths(whole.tex + " + C"));
          return "Worked out numerically. Parts below the axis count as negative.";
        }
        if (q.kind === "derivative") {
          const { slope } = q;
          pod("Result", maths(slope.tex));
          if (!q.at) {
            plotPod("The derivative", slope, -5, 5);
            plotPod("The function", q.tree, -5, 5);
            return "Add \"at " + q.letter + " = 2\" to get a number.";
          }
          const x = q.at.value, y = at(q.tree, x), value = at(slope, x), reach = Math.max(5, Math.abs(x) / 2);
          pod("At " + q.letter + " = " + format(x), answer(format(value)));
          plotPod("The slope on the curve", q.tree, x - reach, x + reach,
            { markers: [{ x, y }], fit: [[x - reach / 2, y - value * reach / 2], [x + reach / 2, y + value * reach / 2]] });
          return "";
        }

        // Two close solutions that round to the same text are written out in full.
        const written = roots => roots.map(format).map((x, i, all) => x === all[i - 1] || x === all[i + 1] ? String(roots[i]) : x);
        const rootsText = roots => written(roots).map(x => q.letter + " = " + x.replace(/e\+?(-?\d+)$/, " \\cdot 10^{$1}")).join(",\\quad ");
        if (q.kind === "solve") {
          const found = solutions(question), { roots, lines, note } = found;
          const low = found.from ?? -10, high = found.to ?? 10;
          const list = !roots.length ? [] : [roots.length > 8 ? table(roots.length + " solutions" + (found.many ? " shown" : ""), ["", q.letter], written(roots).map((x, i) => [i + 1, x])) : maths(rootsText(roots))];
          pod(roots.length > 1 ? "Results" : "Result", ...lines.map(answer), ...list);
          const first = roots[0] ?? low, last = roots.at(-1) ?? high, pad = roots.length ? Math.max(2, (last - first) / 2) : 0;
          const from = q.from ? low : first - pad, to = q.from ? high : last + pad;
          const marks = roots.flatMap(x => { try { return [{ x, y: at(q.left, x) }]; } catch { return []; } }); // rounding can put an edge just outside
          let other;
          try { other = solver.graph(q.right.text, from, to).shown; } catch {}
          plotPod("Where the two sides meet", q.left, from, to, { markers: marks, fit: other?.filter(([, y]) => y !== null) });
          return note;
        }

        const a = q.from?.value ?? (q.at ? q.at.value - Math.max(5, Math.abs(q.at.value) / 2) : -5);
        const b = q.to?.value ?? (q.at ? q.at.value + Math.max(5, Math.abs(q.at.value) / 2) : 5);
        const y = q.at && at(q.tree, q.at.value);
        if (q.at) pod("Result", answer(format(y)));
        pod("Plot", plot(q.tree, a, b, q.at ? { markers: [{ x: q.at.value, y }] } : {}));
        if (q.at) return "";
        const { roots, complete } = solutions(question, a, b), { whole, slope } = q;
        if (roots.length && roots.length <= 8) {
          pod("Zeros between " + format(a) + " and " + format(b), maths(rootsText(roots)), ...(complete ? [] : [el("p", "Found by searching. There may be others.")]));
        }
        pod("Derivative", maths(slope.tex));
        if (whole) pod("Integral", maths(whole.tex + " + C"));
        return "";
      },
      rectifier(fields, result) {
        const out = powerTools.rectifier(Object.fromEntries(fields));
        const percent = value => format(value * 100) + " %";
        result.append(answer("Vdc = " + format(out.dc) + " V"),
          chart("Load voltage over two supply cycles", out.waveform, { xLabel: "Time (ms)", yLabel: "V" }),
          table("Rectifier results", ["Quantity", "Value"], [
            ["Average load voltage Vdc (V)", out.dc],
            ["RMS load voltage (V)", out.rms],
            ["Average load current Idc (A)", out.idc],
            ["RMS load current (A)", out.irms],
            ["Load power (W)", out.power],
            ["Ripple factor of the voltage", out.ripple],
            ["Form factor of the voltage", out.formFactor],
            ...(out.efficiency === null ? [] : [["Rectification efficiency", percent(out.efficiency)]]),
            ["RMS supply current (A)", out.supplyCurrent],
            ["Supply power factor", out.powerFactor],
            ["Peak supply voltage across a blocking switch (V)", out.peakInverse]
          ]));
        return "Average load current " + format(out.idc) + " A.";
      },
      converter(fields, result) {
        const out = powerTools.converter(Object.fromEntries(fields));
        result.append(answer("Vo = " + (out.inverted ? "−" : "") + format(out.vo) + " V"),
          chart("Inductor current over three switching periods", out.current, { xLabel: "Time (µs)", yLabel: "A" }),
          table("Converter results", ["Quantity", "Value"], [
            ["Load current (A)", out.io],
            ["Load power (W)", out.vo * out.io],
            ["Average inductor current (A)", out.inductorAverage],
            ["Inductor current ripple, peak to peak (A)", out.ripple],
            ["Peak inductor current (A)", out.inductorPeak],
            ["Output voltage ripple, peak to peak (V)", out.voltageRipple ?? "Not worked out in discontinuous mode"],
            ["Smallest inductance for continuous current (H)", out.criticalL]
          ]));
        return (out.continuous ? "Continuous conduction: the inductor current never reaches zero."
          : "Discontinuous conduction: the inductor current falls to zero in every period.")
          + (out.inverted ? " The output polarity is reversed." : "");
      },
      dsp(fields, result) {
        const { signal, spectrum } = solver.dsp(fields.get("samples"), fields.get("rate"), fields.get("window"));
        result.append(chart("Sampled waveform", signal, { xLabel: "Time (s)", yLabel: "Amplitude" }),
          chart("One-sided amplitude spectrum", spectrum, { xLabel: "Frequency (Hz)", yLabel: "Amplitude", bars: true }));
        const strongest = [...spectrum].sort((a, b) => b[1] - a[1]).slice(0, 8);
        result.append(table("Strongest frequency bins", ["Frequency (Hz)", "Amplitude"], strongest));
        return signal.length + " samples · " + format(spectrum[1][0]) + " Hz bin spacing.";
      },
      control(fields, result) {
        const { poles, stable, step, frequency } = solver.control(fields.get("gain"), fields.get("frequency"), fields.get("damping"));
        result.append(table("System poles", ["Real part (rad/s)", "Imaginary part (rad/s)"], poles),
          chart("Unit step response", step, { xLabel: "Time (s)", yLabel: "Output" }));
        if (frequency.some(([, y]) => y !== null)) {
          result.append(chart("Frequency response magnitude", frequency, {
            xLabel: "Frequency (rad/s, log scale)", yLabel: "Magnitude (dB)",
            xTick: x => Number((10 ** x).toPrecision(3)).toString()
          }));
        }
        const status = stable ? "Asymptotically stable." : "Undamped. The poles lie on the imaginary axis.";
        return status + (frequency.every(([, y]) => y === null) ? " Zero gain has no finite dB magnitude." : "");
      },
      tf(fields, result) {
        const out = controlTools.transferFunction({
          num: fields.get("num"),
          den: fields.get("den"),
          kp: fields.get("kp"),
          ki: fields.get("ki"),
          kd: fields.get("kd")
        });
        result.append(
          el("p", "Open-loop G(s) = (" + out.numText + ") / (" + out.denText + ")"),
          el("p", "PID closed-loop T(s) = (" + out.pid.numText + ") / (" + out.pid.denText + ")")
        );

        const bode = out.bode;
        const sm = out.stepMetrics;
        const summaryRows = [
          ["Open-loop stability", out.stability],
          ["RHP poles (Routh sign changes)", out.routh.signChanges],
          ["DC gain G(0)", out.dcGain ?? "Infinite (pole at s = 0)"],
          ["Gain margin (linear)", bode.gainMargin === null ? "Infinite" : bode.gainMargin],
          ["Gain margin (dB)", bode.gainMarginDb === null ? "Infinite" : bode.gainMarginDb],
          ["Phase crossover w_pc (rad/s)", bode.wpc ?? "None"],
          ["Phase margin (deg)", bode.phaseMargin === null ? "Infinite" : bode.phaseMargin],
          ["Gain crossover w_gc (rad/s)", bode.wgc ?? "None"],
          ["Open-loop step final value", sm.finalValue ?? "Undefined"],
          ["Open-loop overshoot (%)", sm.overshootPct ?? "N/A"],
          ["Open-loop peak time (s)", sm.peakTime ?? "N/A"],
          ["Open-loop rise time 10%-90% (s)", sm.riseTime ?? "N/A"],
          ["Open-loop settling time 2% (s)", sm.settlingTime ?? "N/A"],
          ["PID closed-loop stability", out.pid.stability],
          ["PID closed-loop final value", out.pid.metrics.finalValue ?? "Undefined"],
          ["PID closed-loop overshoot (%)", out.pid.metrics.overshootPct ?? "N/A"],
          ["PID closed-loop settling time 2% (s)", out.pid.metrics.settlingTime ?? "N/A"]
        ];
        result.append(table("Transfer function summary", ["Metric", "Value"], summaryRows));

        const pzRows = [
          ...out.poles.map((p, i) => ["Pole", "p" + (i + 1), p.re, p.im, formatComplexText(p.re, p.im)]),
          ...out.zeros.map((z, i) => ["Zero", "z" + (i + 1), z.re, z.im, formatComplexText(z.re, z.im)])
        ];
        result.append(table("Open-loop poles and zeros", ["Kind", "Index", "Real (rad/s)", "Imaginary (rad/s)", "Form"], pzRows));

        const routhCols = out.routh.rows[0].values.length;
        const routhHeaders = ["Power", ...Array.from({ length: routhCols }, (_, i) => "Col " + (i + 1)), "Note"];
        const routhRows = out.routh.rows.map(r => [r.power, ...r.values, r.note || "-"]);
        result.append(table("Routh-Hurwitz array", routhHeaders, routhRows));

        const bodeTick = x => Number((10 ** x).toPrecision(3)).toString();
        result.append(
          chart("Open-loop unit step response", out.step, { xLabel: "Time (s)", yLabel: "Output y(t)" }),
          chart("Open-loop impulse response" + (out.hasImpulseDelta ? " (plus " + format(out.impulseDelta) + "*delta(t) at t = 0)" : ""),
            out.impulse, { xLabel: "Time (s)", yLabel: "Output h(t)" })
        );
        if (bode.magnitudePoints.some(([, y]) => y !== null)) {
          result.append(chart("Bode magnitude", bode.magnitudePoints, {
            xLabel: "Frequency (rad/s, log scale)", yLabel: "Magnitude (dB)", xTick: bodeTick
          }));
        }
        if (bode.phasePoints.some(([, y]) => y !== null)) {
          result.append(chart("Bode phase", bode.phasePoints, {
            xLabel: "Frequency (rad/s, log scale)", yLabel: "Phase (deg)", xTick: bodeTick
          }));
        }

        const nyqMaxMag = out.nyquist.positivePoints.reduce((m, [re, im]) => (re === null ? m : Math.max(m, Math.hypot(re, im))), 0);
        const nyqMarkers = nyqMaxMag >= 0.05 ? [{ x: -1, y: 0, kind: "cross", muted: true }] : [];
        result.append(chart("Nyquist plot (solid: w >= 0, dashed: w <= 0)", out.nyquist.positivePoints, {
          xLabel: "Re(G(jw))", yLabel: "Im(G(jw))", xy: true, zeroLines: true,
          extraTraces: [{ points: out.nyquist.negativePoints, dashed: true }],
          markers: nyqMarkers
        }));

        const locusMarkers = [
          ...out.poles.map(p => ({ x: p.re, y: p.im, kind: "cross" })),
          ...out.zeros.map(z => ({ x: z.re, y: z.im, kind: "circle" })),
          ...out.rootLocus.nominalClosedLoopPoles.map(p => ({ x: p.re, y: p.im, kind: "dot", muted: true }))
        ];
        result.append(chart("Root locus (x: poles, o: zeros, dot: K = 1)", out.rootLocus.plotPoints, {
          xLabel: "Real axis (rad/s)", yLabel: "Imaginary axis (rad/s)", xy: true, zeroLines: true, markers: locusMarkers
        }));

        result.append(
          table("PID closed-loop poles", ["Index", "Real (rad/s)", "Imaginary (rad/s)", "Form"],
            out.pid.poles.map((p, i) => ["s" + (i + 1), p.re, p.im, formatComplexText(p.re, p.im)])),
          chart("Unity-feedback PID closed-loop step response", out.pid.step, { xLabel: "Time (s)", yLabel: "Output y_cl(t)" })
        );

        return "Open-loop: " + out.stability + ". PID closed-loop: " + out.pid.stability + ".";
      },
      statespace(fields, result) {
        const out = controlTools.stateSpace({
          a: fields.get("matrixA"),
          b: fields.get("matrixB"),
          c: fields.get("matrixC"),
          d: fields.get("matrixD")
        });
        result.append(table("State-space properties", ["Property", "Value"], [
          ["Dimensions", out.n + " states, " + out.m + " input(s), " + out.p + " output(s)"],
          ["Stability", out.stability],
          ["Controllability rank", out.controllabilityRank + " / " + out.n + (out.controllable ? " (Controllable)" : " (Not controllable)")],
          ["Observability rank", out.observabilityRank + " / " + out.n + (out.observable ? " (Observable)" : " (Not observable)")]
        ]));
        result.append(table("Eigenvalues of A", ["Index", "Real (1/s)", "Imaginary (1/s)", "Magnitude", "Form"],
          out.eigenvalues.map((e, i) => ["lambda " + (i + 1), e.re, e.im, Math.hypot(e.re, e.im), formatComplexText(e.re, e.im)])));
        result.append(table("Transfer function G(s) = C(sI - A)^(-1)B + D",
          ["Channel", "Numerator N(s)", "Denominator D(s)", "Expression"],
          out.channels.map(ch => [ch.label, ch.numText, ch.denText, "(" + ch.numText + ") / (" + ch.denText + ")"])));

        if (out.controllabilityMatrix[0].length <= 8) {
          const cols = out.controllabilityMatrix[0].map((_, j) => "Col " + (j + 1));
          result.append(table("Controllability matrix [B, AB, ...]", ["Row", ...cols],
            out.controllabilityMatrix.map((row, i) => ["Row " + (i + 1), ...row])));
        }
        if (out.observabilityMatrix.length <= 8) {
          const cols = out.observabilityMatrix[0].map((_, j) => "Col " + (j + 1));
          result.append(table("Observability matrix [C; CA; ...]", ["Row", ...cols],
            out.observabilityMatrix.map((row, i) => ["Row " + (i + 1), ...row])));
        }
        return out.stability + ". Controllability rank " + out.controllabilityRank + "/" + out.n + ", observability rank " + out.observabilityRank + "/" + out.n + ".";
      },
      logic(fields, result) {
        const { labels, rows } = solver.logic(fields.get("inputs"), fields.get("outputs"), fields.get("gates"));
        result.append(table("Truth table", labels, rows));
        return rows.length + " input combinations.";
      },
      numconv(fields, result) {
        const out = digitalTools.convertNumber(fields.get("value"), fields.get("format"), fields.get("width"));
        const rows = [
          ["Decimal (base 10)", out.decimal],
          ["Binary (base 2)", out.binary],
          ["Octal (base 8)", out.octal],
          ["Hexadecimal (base 16)", out.hex],
          ["Two's complement (" + out.width + "-bit signed, " + out.twosRange.min + " to " + out.twosRange.max + ")", out.twosComplement ?? "Out of signed " + out.width + "-bit range"],
          ["Unsigned (" + out.width + "-bit, 0 to " + out.unsignedRange.max + ")", out.unsignedBinary ?? "Out of unsigned " + out.width + "-bit range"],
          ["8421 BCD", out.bcd ?? "Not defined for negative integers"],
          ["Gray code", out.gray ?? "Not defined for negative integers"]
        ];
        result.append(table("Number conversions (width W = " + out.width + " bits)", ["Representation", "Value"], rows));
        return "Converted " + out.decimal + " across bases and codes.";
      },
      kmap(fields, result) {
        const out = digitalTools.minimiseBoolean(fields.get("variables"), fields.get("minterms"), fields.get("dontCares"));
        result.append(
          el("p", "Minimal SOP: F(" + out.variables.join(", ") + ") = " + out.sop),
          el("p", "Minimal POS: F(" + out.variables.join(", ") + ") = " + out.pos)
        );
        if (out.kmap) {
          result.append(renderKmap(out.kmap));
        } else {
          const note = el("p", "Karnaugh map grid is displayed for 2 to 4 variables; exact Quine-McCluskey SOP and POS are shown above.");
          note.className = "cgpa-hint";
          result.append(note);
        }
        if (out.primeImplicants.length) {
          result.append(table("Prime implicants (SOP)", ["Pattern", "Term", "Covered minterms", "Essential", "Selected"],
            out.primeImplicants.map(pi => [pi.pattern, pi.term, pi.minterms.join(", "), pi.essential ? "Yes" : "No", pi.selected ? "Yes" : "No"])));
        }
        return "Minimised " + out.variables.length + "-variable function (" + out.sopTerms.length + " SOP term(s), " + out.posTerms.length + " POS factor(s)).";
      },
      sequential(fields, result) {
        const out = digitalTools.simulateSequential(Object.fromEntries(fields));
        const ffDesc = out.flipFlops.map(f => f.name + " (" + f.type + ")").join(", ");
        result.append(
          el("p", "Flip-flops: " + ffDesc + ". Initial state Q(0) = " + out.initialState.join("") + ", final state Q(" + out.waveform.cycles + ") = " + out.finalState.join("") + "."),
          timingDiagram("Clocked timing diagram (rising-edge triggered)", out.waveform),
          table("Clocked simulation trace", out.traceTable.headers, out.traceTable.rows),
          table("State transition table", out.stateTable.headers, out.stateTable.rows)
        );
        return "Simulated " + out.waveform.cycles + " clock cycle(s); final state = " + out.finalState.join("") + ".";
      },
      matrix(fields, result) {
        const op = fields.get("operation");
        const other = fields.get("vectorB") ?? fields.get("matrixB") ?? fields.get("matrixPower") ?? fields.get("coefficients");
        matrixResult(op, mathTools.matrix(op, fields.get("matrixA"), other), result);
        return "";
      },
      complex(fields, result) {
        const op = fields.get("operation"), unit = fields.get("angleUnit");
        const read = name => {
          const { re, im } = complexParts(name, fields.get(name + "form"), unit);
          return { re, im };
        };
        const out = mathTools.complex(op, read("z1"), op === "convert" ? "" : read("z2"), unit);
        const mark = unit === "deg" ? "°" : " rad";
        const polar = format(out.magnitude) + " ∠ " + (out.angle === null || out.angle === undefined ? "undefined" : format(out.angle) + mark);
        result.append(answer(formatComplexText(out.re, out.im)), answer(polar), table("More about this number", ["Property", "Value"], [
          ["Real part", out.re],
          ["Imaginary part", out.im],
          ["Size |z|", out.magnitude],
          ["Angle (degrees)", out.angleDeg ?? "Undefined"],
          ["Angle (radians)", out.angleRad ?? "Undefined"],
          ["Conjugate", formatComplexText(out.conjugate.re, out.conjugate.im)]
        ]));
        return "The same answer in both forms.";
      },
      stats(fields, result) {
        const m = fields.get("mode");
        if (m === "summary") {
          const s = mathTools.statsSummary(fields.get("values"));
          const rows = [
            ["Count (n)", s.count],
            ["Sum", s.sum],
            ["Mean", s.mean],
            ["Median", s.median],
            ["Minimum", s.min],
            ["Maximum", s.max],
            ["Range", s.range],
            ["First quartile (Q1)", s.q1],
            ["Third quartile (Q3)", s.q3],
            ["Interquartile range (IQR)", s.iqr],
            ["Sample std dev (n - 1)", s.sampleStdDev ?? "Undefined for n < 2"],
            ["Population std dev (n)", s.populationStdDev],
            ["Sample variance (n - 1)", s.sampleVariance ?? "Undefined for n < 2"],
            ["Population variance (n)", s.populationVariance],
            ["Standard error of mean", s.standardError ?? "Undefined for n < 2"]
          ];
          result.append(table("Summary statistics", ["Statistic", "Value"], rows));
          return "Summary computed for " + s.count + " values.";
        }
        if (m === "normal") {
          const n = mathTools.normalProb(fields.get("mean"), fields.get("stddev"), fields.get("x"), fields.get("upper"));
          const rows = [
            ["z-score", n.z],
            ["PDF f(x)", n.pdf],
            ["Lower tail P(X <= x)", n.cdf],
            ["Upper tail P(X > x)", n.upperTail],
            ["Two-tailed P(|X - mu| >= |x - mu|)", n.twoTailed]
          ];
          if (n.interval !== null) rows.push(["Interval P(x <= X <= b)", n.interval]);
          result.append(table("Normal distribution N(" + format(n.mean) + ", " + format(n.stddev * n.stddev) + ")", ["Metric", "Value"], rows));
          return "Normal probabilities computed.";
        }
        if (m === "binomial") {
          const b = mathTools.binomialProb(fields.get("trials"), fields.get("prob"), fields.get("k"));
          const rows = [
            ["Exact P(X = k)", b.pmf],
            ["P(X <= k)", b.cdf],
            ["P(X < k)", b.less],
            ["P(X >= k)", b.atLeast],
            ["P(X > k)", b.greater],
            ["Mean (np)", b.mean],
            ["Variance (np(1 - p))", b.variance],
            ["Std dev", b.stddev]
          ];
          result.append(chart("Binomial PMF", b.distribution, { xLabel: "k", yLabel: "P(X = k)", bars: true }),
            table("Binomial distribution B(" + b.n + ", " + format(b.p) + ")", ["Metric", "Value"], rows));
          return "Binomial probabilities computed.";
        }
        if (m === "poisson") {
          const p = mathTools.poissonProb(fields.get("lambda"), fields.get("k"));
          const rows = [
            ["Exact P(X = k)", p.pmf],
            ["P(X <= k)", p.cdf],
            ["P(X < k)", p.less],
            ["P(X >= k)", p.atLeast],
            ["P(X > k)", p.greater],
            ["Mean (lambda)", p.mean],
            ["Variance (lambda)", p.variance],
            ["Std dev", p.stddev]
          ];
          result.append(chart("Poisson PMF", p.distribution, { xLabel: "k", yLabel: "P(X = k)", bars: true }),
            table("Poisson distribution Pois(" + format(p.lambda) + ")", ["Metric", "Value"], rows));
          return "Poisson probabilities computed.";
        }
        throw new Error("Choose a valid statistics mode.");
      },
      transformer(fields, result) {
        const out = powerTools.transformer(Object.fromEntries(fields));
        const fmtOpt = val => val === null ? "Infinite" : val;
        result.append(
          table("Equivalent circuit parameters", ["Parameter", "Primary-referred (V1)", "Secondary-referred (V2)"], [
            ["Core-loss resistance Rc (Ohm)", fmtOpt(out.primary.rc), fmtOpt(out.secondary.rc)],
            ["Magnetizing reactance Xm (Ohm)", fmtOpt(out.primary.xm), fmtOpt(out.secondary.xm)],
            ["Equivalent resistance Req (Ohm)", out.primary.req, out.secondary.req],
            ["Equivalent reactance Xeq (Ohm)", out.primary.xeq, out.secondary.xeq],
            ["Equivalent impedance |Zeq| (Ohm)", out.primary.zeq, out.secondary.zeq]
          ]),
          table("Operating performance", ["Metric", "Value"], [
            ["Turns ratio a = V1 / V2", out.turnsRatio],
            ["Secondary load current I2 (A RMS)", out.i2Mag],
            ["Referred primary voltage |V1/a| (V RMS)", out.v1Ref2.mag],
            ["Voltage regulation (%)", out.voltageRegulationPct],
            ["Output active power Pout (W)", out.pOut],
            ["Core loss Pcore (W)", out.pCore],
            ["Copper loss Pcu (W)", out.pCu],
            ["Efficiency (%)", out.efficiencyPct],
            ["Max efficiency load fraction", out.maxEffLoadFraction ?? "N/A (Req = 0)"],
            ["Max efficiency at this pf (%)", out.maxEfficiencyPct ?? "N/A"]
          ]),
          chart("Transformer efficiency vs load (dot: operating point)", out.efficiencyCurve, {
            xLabel: "Load (% of rated kVA)",
            yLabel: "Efficiency (%)",
            xy: true,
            markers: [{ x: out.loadFraction * 100, y: out.efficiencyPct, kind: "dot" }]
          })
        );
        return "Efficiency = " + format(out.efficiencyPct) + "%, VR = " + format(out.voltageRegulationPct) + "%.";
      },
      dcmachine(fields, result) {
        const out = powerTools.dcMachine(Object.fromEntries(fields));
        result.append(
          table("DC machine operating point (" + out.mode + ")", ["Metric", "Value"], [
            ["No-load speed n0 (RPM)", out.n0Rpm],
            ["Operating speed n (RPM)", out.nRpm],
            ["Angular speed omega (rad/s)", out.omega],
            ["Speed regulation (%)", out.speedRegulationPct],
            ["Back EMF Ea (V)", out.ea],
            ["Armature current Ia (A)", out.ia],
            ["Field current If (A)", out.ifield],
            ["Line current IL (A)", out.iLine],
            ["Induced torque Tind (N*m)", out.tauInd],
            ["Starting torque Tstart (N*m)", out.tauStart],
            ["Starting current Istart (A)", out.iaStart],
            ["Converted power Pconv (W)", out.pConv],
            ["Shaft output power Pout (W)", out.pOut],
            ["Electrical input power Pin (W)", out.pIn],
            ["Efficiency (%)", out.efficiencyPct]
          ]),
          chart("Torque-speed characteristic (dot: operating point)", out.torqueSpeedCurve, {
            xLabel: "Induced torque (N*m)",
            yLabel: "Speed (RPM)",
            xy: true,
            zeroLines: true,
            markers: [{ x: out.tauInd, y: out.nRpm, kind: "dot" }]
          })
        );
        return "Speed = " + format(out.nRpm) + " RPM, Ia = " + format(out.ia) + " A, efficiency = " + format(out.efficiencyPct) + "%.";
      },
      induction(fields, result) {
        const out = powerTools.inductionMotor(Object.fromEntries(fields));
        result.append(
          table("Thevenin equivalent and operating point", ["Metric", "Value"], [
            ["Synchronous speed n_sync (RPM)", out.nSync],
            ["Rotor speed n_m (RPM)", out.nRpm],
            ["Thevenin voltage Vth (V RMS/ph)", out.zTh.vThMag],
            ["Thevenin impedance Rth + jXth (Ohm)", formatComplexText(out.zTh.rTh, out.zTh.xTh)],
            ["Stator current I1 (A RMS)", out.i1.mag],
            ["Power factor (lagging)", out.pf],
            ["Induced torque Tind (N*m)", out.tauInd],
            ["Starting torque Tstart (N*m)", out.tauStart],
            ["Pullout (max) torque Tmax (N*m)", out.tauMax],
            ["Pullout slip s_max", out.sMax],
            ["Input power Pin (W)", out.pIn],
            ["Air-gap power Pag (W)", out.pAg],
            ["Converted power Pconv (W)", out.pConv],
            ["Shaft output power Pout (W)", out.pOut],
            ["Efficiency (%)", out.efficiencyPct]
          ]),
          chart("Induction motor torque-speed curve (dot: operating point)", out.torqueSpeedCurve, {
            xLabel: "Rotor speed (RPM)",
            yLabel: "Induced torque (N*m)",
            xy: true,
            zeroLines: true,
            markers: [{ x: out.nRpm, y: out.tauInd, kind: "dot" }]
          })
        );
        return "Speed = " + format(out.nRpm) + " RPM, Tind = " + format(out.tauInd) + " N*m, efficiency = " + format(out.efficiencyPct) + "%.";
      },
      syncmachine(fields, result) {
        const out = powerTools.synchronousMachine(Object.fromEntries(fields));
        result.append(
          table("Synchronous " + out.mode + " operating point", ["Metric", "Value"], [
            ["Phase terminal voltage Vph (V RMS)", out.vPh],
            ["Armature current |Ia| (A RMS)", out.ia.mag],
            ["Armature current angle (deg)", out.ia.deg],
            ["Internal EMF |Ef| (V RMS/ph)", out.ef.mag],
            ["Internal EMF line eq sqrt(3)*|Ef| (V)", out.efLineEq],
            ["Power angle delta (deg)", out.deltaDeg],
            ["Three-phase active power P (W)", out.p3ph],
            ["Three-phase reactive power Q (VAR)", out.q3ph],
            ["Pullout active power Pmax (W)", out.pMax],
            ["Pullout angle delta_max (deg)", out.deltaPulloutDeg],
            ["Synchronous speed (RPM)", out.nSync],
            ["Torque (N*m)", out.torque],
            ["Voltage regulation (%)", out.voltageRegulationPct]
          ]),
          chart("Round-rotor power-angle curve P(delta) (dot: operating point)", out.powerAngleCurve, {
            xLabel: "Power angle delta (deg)",
            yLabel: "Three-phase power P (W)",
            xy: true,
            zeroLines: true,
            markers: [{ x: out.deltaDeg, y: out.p3ph, kind: "dot" }]
          })
        );
        return "Ef = " + format(out.ef.mag) + " V/ph at delta = " + format(out.deltaDeg) + " deg, Pmax = " + format(out.pMax / 1000) + " kW.";
      },
      perunit(fields, result) {
        const out = powerTools.perUnit(Object.fromEntries(fields));
        const rows = [];
        if (out.zBaseOld !== null) {
          rows.push(["Old base impedance Z_base,old (Ohm)", out.zBaseOld]);
          rows.push(["Old base current I_base,old (A)", out.iBaseOld]);
          rows.push(["Old per-unit Z_pu,old (pu)", formatComplexText(out.zPuOld.re, out.zPuOld.im)]);
        }
        rows.push(
          ["New base impedance Z_base,new (Ohm)", out.zBaseNew],
          ["New base current I_base,new (A)", out.iBaseNew],
          ["New base admittance Y_base,new (S)", out.yBaseNew],
          ["Actual impedance Z (Ohm)", formatComplexText(out.zActual.re, out.zActual.im)],
          ["Actual magnitude |Z| (Ohm)", out.zActual.mag],
          ["New per-unit Z_pu,new (pu)", formatComplexText(out.zPuNew.re, out.zPuNew.im)],
          ["New per-unit magnitude |Z_pu,new| (pu)", out.zPuNew.mag],
          ["New per-unit angle (deg)", out.zPuNew.deg]
        );
        result.append(table("Per-unit conversion (" + out.systemType + ")", ["Metric", "Value"], rows));
        return "Z_pu,new = " + formatComplexText(out.zPuNew.re, out.zPuNew.im) + " pu.";
      },
      threephase(fields, result) {
        const out = powerTools.threePhase(Object.fromEntries(fields));
        result.append(
          table("Three-phase " + out.connection + " load phasors", ["Quantity", "Rectangular", "Magnitude", "Angle (deg)"], [
            ["Load line voltage V_AB (V)", formatComplexText(out.vLineLoad.re, out.vLineLoad.im), out.vLineLoad.mag, out.vLineLoad.deg],
            ["Load phase voltage V_ph (V)", formatComplexText(out.vPhaseLoad.re, out.vPhaseLoad.im), out.vPhaseLoad.mag, out.vPhaseLoad.deg],
            ["Line current I_a (A)", formatComplexText(out.iLine.re, out.iLine.im), out.iLine.mag, out.iLine.deg],
            ["Load phase current I_ph (A)", formatComplexText(out.iPhase.re, out.iPhase.im), out.iPhase.mag, out.iPhase.deg]
          ]),
          table("Power and equivalent impedances", ["Metric", "Value"], [
            ["Load active power P (W)", out.pLoad],
            ["Load reactive power Q (VAR)", out.qLoad],
            ["Load apparent power |S| (VA)", out.sLoad],
            ["Load power factor", out.pf + " (" + out.pfType + ")"],
            ["Source active power P_src (W)", out.pSource],
            ["Line active loss P_line (W)", out.pLineLoss],
            ["Equivalent Wye Z_Y (Ohm)", formatComplexText(out.zYEquiv.re, out.zYEquiv.im)],
            ["Equivalent Delta Z_Delta (Ohm)", formatComplexText(out.zDeltaEquiv.re, out.zDeltaEquiv.im)]
          ])
        );
        return "I_line = " + format(out.iLine.mag) + " A, P_load = " + format(out.pLoad) + " W, pf = " + format(out.pf) + " " + out.pfType + ".";
      },
      pfcorrection(fields, result) {
        const out = powerTools.pfCorrection(Object.fromEntries(fields));
        const rows = [
          ["Existing reactive power Q_old (VAR)", out.qOld],
          ["Target reactive power Q_new (VAR)", out.qNew],
          ["Required compensation Q_c (VAR)", out.qComp],
          ["Compensation type", out.compensationKind],
          ["Old apparent power S_old (VA)", out.sOld],
          ["New apparent power S_new (VA)", out.sNew],
          ["Old line current I_old (A)", out.iOld],
          ["New line current I_new (A)", out.iNew],
          ["Line current reduction (%)", out.currentReductionPct],
          ["Feeder I^2*R loss reduction (%)", out.lossReductionPct]
        ];
        if (out.compensationKind === "capacitive") {
          rows.splice(4, 0,
            ["Capacitance per phase (" + out.bankConnection + ") (F)", out.cPerPhase],
            ["Capacitance per phase (uF)", out.cPerPhase * 1e6]
          );
        } else if (out.compensationKind === "inductive") {
          rows.splice(4, 0, ["Inductance per phase (" + out.bankConnection + ") (H)", out.lPerPhase]);
        }
        result.append(table("Power factor correction summary", ["Metric", "Value"], rows));
        return "Q_comp = " + format(out.qComp / 1000) + " kVAR; current reduced by " + format(out.currentReductionPct) + "%.";
      },
      txline(fields, result) {
        const out = powerTools.transmissionLine(Object.fromEntries(fields));
        result.append(
          table("ABCD parameters (" + out.model + " line, " + format(out.lengthKm) + " km)", ["Parameter", "Rectangular", "Magnitude", "Angle (deg)"], [
            ["A (dimensionless)", formatComplexText(out.A.re, out.A.im), out.A.mag, out.A.deg],
            ["B (Ohm)", formatComplexText(out.B.re, out.B.im), out.B.mag, out.B.deg],
            ["C (S)", formatComplexText(out.C.re, out.C.im), out.C.mag, out.C.deg],
            ["D (dimensionless)", formatComplexText(out.D.re, out.D.im), out.D.mag, out.D.deg]
          ]),
          table("Sending and receiving performance", ["Metric", "Value"], [
            ["Sending L-L voltage |Vs| (V RMS)", out.vsLine],
            ["Sending phase voltage angle (deg)", out.vsPh.deg],
            ["Sending current |Is| (A RMS)", out.is.mag],
            ["Receiving current |Ir| (A RMS)", out.ir.mag],
            ["Sending active power Ps (W)", out.pSend],
            ["Sending reactive power Qs (VAR)", out.qSend],
            ["Real power loss P_loss (W)", out.pLoss],
            ["Voltage regulation (%)", out.voltageRegulationPct],
            ["Transmission efficiency (%)", out.efficiencyPct],
            ["Lossless surge impedance Z0 (Ohm)", out.z0Lossless ?? "N/A (Y neglected)"],
            ["Surge impedance loading SIL (W)", out.sil ?? "N/A"],
            ["|AD - BC - 1| check", out.reciprocityError]
          ])
        );
        return "|Vs| = " + format(out.vsLine / 1000) + " kV, VR = " + format(out.voltageRegulationPct) + "%, efficiency = " + format(out.efficiencyPct) + "%.";
      },
      fault(fields, result) {
        const out = powerTools.faultAnalysis(Object.fromEntries(fields));
        result.append(
          table("Fault summary (" + out.faultType.toUpperCase() + ")", ["Metric", "Value"], [
            ["Base current I_base (A)", out.iBase],
            ["Peak fault current (pu)", out.faultCurrentPu],
            ["Peak fault current (A)", out.faultCurrentA],
            ["Ground return current |3*Ia0| (pu)", out.groundCurrent.mag],
            ["Ground return current (A)", out.groundCurrent.mag * out.iBase],
            ["Fault level (MVA)", out.faultMva]
          ]),
          table("Sequence currents and voltages at fault bus (pu)", ["Sequence", "Current (pu)", "|I| (pu)", "Voltage (pu)", "|V| (pu)"], [
            ["Zero (0)", formatComplexText(out.sequenceCurrents.i0.re, out.sequenceCurrents.i0.im), out.sequenceCurrents.i0.mag, formatComplexText(out.sequenceVoltages.v0.re, out.sequenceVoltages.v0.im), out.sequenceVoltages.v0.mag],
            ["Positive (1)", formatComplexText(out.sequenceCurrents.i1.re, out.sequenceCurrents.i1.im), out.sequenceCurrents.i1.mag, formatComplexText(out.sequenceVoltages.v1.re, out.sequenceVoltages.v1.im), out.sequenceVoltages.v1.mag],
            ["Negative (2)", formatComplexText(out.sequenceCurrents.i2.re, out.sequenceCurrents.i2.im), out.sequenceCurrents.i2.mag, formatComplexText(out.sequenceVoltages.v2.re, out.sequenceVoltages.v2.im), out.sequenceVoltages.v2.mag]
          ]),
          table("Phase currents and voltages", ["Phase", "Current (pu)", "|I| (A)", "Voltage (pu)", "|V_ph| (V)"], [
            ["Phase a", formatComplexText(out.phaseCurrents.a.re, out.phaseCurrents.a.im), out.phaseCurrents.a.mag * out.iBase, formatComplexText(out.phaseVoltages.a.re, out.phaseVoltages.a.im), out.phaseVoltages.a.mag * out.vBasePh],
            ["Phase b", formatComplexText(out.phaseCurrents.b.re, out.phaseCurrents.b.im), out.phaseCurrents.b.mag * out.iBase, formatComplexText(out.phaseVoltages.b.re, out.phaseVoltages.b.im), out.phaseVoltages.b.mag * out.vBasePh],
            ["Phase c", formatComplexText(out.phaseCurrents.c.re, out.phaseCurrents.c.im), out.phaseCurrents.c.mag * out.iBase, formatComplexText(out.phaseVoltages.c.re, out.phaseVoltages.c.im), out.phaseVoltages.c.mag * out.vBasePh]
          ])
        );
        return out.faultType.toUpperCase() + " fault current = " + format(out.faultCurrentPu) + " pu (" + format(out.faultCurrentA) + " A).";
      },
      loadflow(fields, result) {
        const out = powerTools.loadFlow(Object.fromEntries(fields));
        result.append(
          table("Bus solution (" + out.iterations + " NR iterations, max mismatch = " + out.maxMismatch.toExponential(2) + " pu)",
            ["Bus", "Type", "|V| (pu)", "Angle (deg)", "P_calc (pu)", "Q_calc (pu)"],
            out.buses.map(b => [b.id, b.type, b.vMag, b.angleDeg, b.pCalc, b.qCalc])),
          table("Branch power flows and losses (pu)",
            ["From", "To", "P_ij (pu)", "Q_ij (pu)", "P_ji (pu)", "Q_ji (pu)", "P_loss (pu)", "Q_loss (pu)"],
            out.branches.map(br => [br.from, br.to, br.pFromTo, br.qFromTo, br.pToFrom, br.qToFrom, br.pLoss, br.qLoss])),
          el("p", "Total network loss: P_loss = " + format(out.totalLoss.p) + " pu, Q_loss = " + format(out.totalLoss.q) + " pu.")
        );
        return "Converged in " + out.iterations + " Newton-Raphson iterations across " + out.buses.length + " buses.";
      },
      modulation(fields, result) {
        const out = commTools.modulation(Object.fromEntries(fields));
        if (out.mode === "am") {
          result.append(
            chart("AM waveform and envelope (1 Ohm load)", out.waveformPoints, {
              xLabel: "Time (s)",
              yLabel: "Amplitude (V)",
              extraTraces: [
                { points: out.upperEnvelopePoints, dashed: true },
                { points: out.lowerEnvelopePoints, dashed: true }
              ]
            }),
            table("AM modulation metrics", ["Metric", "Value"], [
              ["Modulation index mu", out.mu],
              ["Envelope state", out.overmodulated ? "Overmodulated (mu > 1)" : "Linear envelope (mu <= 1)"],
              ["Carrier power Pc (W, 1 Ohm)", out.pc],
              ["Total sideband power Psb (W, 1 Ohm)", out.psb],
              ["Total power Pt (W, 1 Ohm)", out.pTotal],
              ["Power efficiency (%)", out.efficiencyPct],
              ["Transmission bandwidth (Hz)", out.bandwidth],
              ["Peak / trough envelope (V)", format(out.aMax) + " / " + format(out.aMin)]
            ])
          );
          return "AM waveform: mu = " + format(out.mu) + ", efficiency = " + format(out.efficiencyPct) + "%, BW = " + format(out.bandwidth) + " Hz.";
        }
        if (out.mode === "fm") {
          result.append(
            chart("FM waveform s(t)", out.waveformPoints, {
              xLabel: "Time (s)",
              yLabel: "Amplitude (V)"
            }),
            chart("Instantaneous frequency fi(t)", out.instFreqPoints, {
              xLabel: "Time (s)",
              yLabel: "Frequency (Hz)"
            }),
            table("FM modulation metrics", ["Metric", "Value"], [
              ["Frequency deviation delta_f (Hz)", out.deltaF],
              ["Modulation index beta = delta_f / fm", out.beta],
              ["Regime", out.regime],
              ["Carson bandwidth 2*(delta_f + fm) (Hz)", out.carsonBw],
              ["Average power Pt (W, 1 Ohm)", out.pTotal]
            ])
          );
          return "FM waveform: beta = " + format(out.beta) + " (" + out.regime + "), Carson BW = " + format(out.carsonBw) + " Hz.";
        }
        const idealMarkers = out.idealPoints.map(pt => ({ x: pt.i, y: pt.q, kind: "cross" }));
        result.append(
          chart(out.mode.toUpperCase() + " noisy constellation (cross: ideal, Es = 1)", out.receivedPoints, {
            xLabel: "In-phase I",
            yLabel: "Quadrature Q",
            xy: true,
            scatter: true,
            zeroLines: true,
            markers: idealMarkers
          }),
          table(out.mode.toUpperCase() + " AWGN simulation summary", ["Metric", "Value"], [
            ["Modulation order M", out.m + " (" + out.bitsPerSymbol + " bits/symbol)"],
            ["Eb/N0 (dB)", out.ebN0Db],
            ["Es/N0 (dB)", out.esN0Db],
            ["Noise std dev per axis sigma", out.sigma],
            ["Simulated symbols / bits", out.symbols + " / " + out.totalBits],
            ["Symbol errors / bit errors", out.symbolErrors + " / " + out.bitErrors],
            ["Simulated SER", out.serSim],
            ["Theoretical SER", out.serTheory],
            ["Simulated BER", out.berSim],
            ["Theoretical BER", out.berTheory]
          ])
        );
        return out.mode.toUpperCase() + ": simulated BER = " + format(out.berSim) + " (theory " + format(out.berTheory) + ").";
      },
      ber(fields, result) {
        const out = commTools.ber(Object.fromEntries(fields));
        const theoryPts = out.rows.map(r => [r.ebN0Db, r.logBerTheory]);
        const simPts = out.rows.map(r => [r.ebN0Db, r.logBerSim]);
        result.append(
          chart("BER comparison (solid: seeded sim, dashed: theory)", simPts, {
            xLabel: "Eb/N0 (dB)",
            yLabel: "log10(BER)",
            extraTraces: [{ points: theoryPts, dashed: true }]
          }),
          table("BER vs Eb/N0 (" + out.scheme.toUpperCase() + ", seed = " + out.seed + ")",
            ["Eb/N0 (dB)", "Theory BER", "Simulated BER", "Bit errors", "Bits"],
            out.rows.map(r => [r.ebN0Db, r.berTheory, r.berSim, r.bitErrors, r.simulatedBits]))
        );
        return "Simulated " + out.rows.length + " Eb/N0 points for " + out.scheme.toUpperCase() + " (seed " + out.seed + ").";
      },
      infotheory(fields, result) {
        const out = commTools.infoTheory(Object.fromEntries(fields));
        if (out.mode === "source") {
          result.append(
            table("Huffman coding summary", ["Metric", "Value"], [
              ["Source entropy H(X) (bits/symbol)", out.entropy],
              ["Max entropy log2(N) (bits/symbol)", out.maxEntropy],
              ["Average Huffman length L_avg (bits/symbol)", out.avgLength],
              ["Coding efficiency H(X) / L_avg (%)", out.efficiencyPct],
              ["Redundancy L_avg - H(X) (bits/symbol)", out.redundancy],
              ["Length variance", out.variance],
              ["Kraft sum sum(2^-li)", out.kraftSum]
            ]),
            table("Huffman codebook", ["Symbol", "Probability", "Codeword", "Length (bits)", "Self-info (bits)"],
              out.symbols.map(s => [s.symbol, s.prob, s.code, s.length, s.selfInfo]))
          );
          return "H(X) = " + format(out.entropy) + " bits/symbol, L_avg = " + format(out.avgLength) + " bits/symbol (" + format(out.efficiencyPct) + "% efficient).";
        }
        if (out.mode === "bsc") {
          result.append(
            chart("BSC capacity C(p) = 1 - H2(p) (dot: operating point)", out.curve, {
              xLabel: "Crossover probability p",
              yLabel: "Capacity (bits/use)",
              xy: true,
              markers: [{ x: out.p, y: out.capacity, kind: "dot" }]
            }),
            table("Binary Symmetric Channel metrics", ["Metric", "Value"], [
              ["Crossover probability p", out.p],
              ["Channel capacity C (bits/use)", out.capacity],
              ["Equivocation H(Y|X) = H2(p) (bits/use)", out.conditionalEntropy],
              ["Input P(X = 1)", out.px1],
              ["Output P(Y = 1)", out.py1],
              ["Output entropy H(Y) (bits/use)", out.outputEntropy],
              ["Mutual information I(X; Y) (bits/use)", out.mutualInfo]
            ])
          );
          return "BSC capacity C = " + format(out.capacity) + " bits/use at p = " + format(out.p) + ".";
        }
        result.append(
          chart("Shannon-Hartley capacity C(SNR) (dot: operating point)", out.curve, {
            xLabel: "SNR (dB)",
            yLabel: "Capacity (bps)",
            xy: true,
            markers: [{ x: out.snrDb, y: out.capacity, kind: "dot" }]
          }),
          table("AWGN Shannon-Hartley capacity", ["Metric", "Value"], [
            ["Bandwidth B (Hz)", out.bandwidth],
            ["SNR (linear / dB)", format(out.snrLinear) + " / " + format(out.snrDb) + " dB"],
            ["Channel capacity C (bps)", out.capacity],
            ["Spectral efficiency C / B (bps/Hz)", out.spectralEfficiency],
            ["Minimum Eb/N0 for this C/B (linear)", out.ebN0MinLinear],
            ["Minimum Eb/N0 for this C/B (dB)", out.ebN0MinDb],
            ["Ultimate Shannon limit (dB)", out.shannonLimitDb]
          ])
        );
        return "Shannon capacity C = " + format(out.capacity) + " bps (" + format(out.spectralEfficiency) + " bps/Hz).";
      },
      smith(fields, result) {
        const out = fieldTools.smithChart(Object.fromEntries(fields));
        smithParts = out.zl;
        smithR.value = out.zl.re;
        smithX.value = out.zl.im;
        const g = out.geometry;
        const markers = [
          { x: 0, y: 0, kind: "cross", muted: true },
          { x: out.gammaL.re, y: out.gammaL.im, kind: "dot" },
          { x: out.gammaIn.re, y: out.gammaIn.im, kind: "circle" }
        ];
        result.append(
          chart("Smith chart (dot: Gamma_L, circle: Gamma_in(d), cross: matched)", g.swrCircle, {
            xLabel: "Re(Gamma)",
            yLabel: "Im(Gamma)",
            xy: true,
            zeroLines: true,
            extraTraces: [
              { points: g.unitCircle, dashed: true },
              { points: g.r1Circle, dashed: true },
              { points: g.xPosArc, dashed: true },
              { points: g.xNegArc, dashed: true }
            ],
            markers
          }),
          table("Transmission line and reflection metrics", ["Metric", "Value"], [
            ["Normalized load zL = ZL / Z0", formatComplexText(out.zNorm.re, out.zNorm.im)],
            ["Normalized admittance yL = 1 / zL", out.yNorm ? formatComplexText(out.yNorm.re, out.yNorm.im) : "Infinite (short circuit)"],
            ["Load reflection Gamma_L", formatComplexText(out.gammaL.re, out.gammaL.im) + " (|G| = " + format(out.gammaL.mag) + " < " + format(out.gammaL.deg) + " deg)"],
            ["VSWR", out.vswr ?? "Infinite (|Gamma| = 1)"],
            ["Return loss (dB)", out.returnLossDb ?? "Infinite (matched)"],
            ["Mismatch loss (dB)", out.mismatchLossDb ?? "Infinite (total reflection)"],
            ["Input impedance Z_in at d/lambda = " + format(out.distanceLambda), out.zIn ? formatComplexText(out.zIn.re, out.zIn.im) + " Ohm" : "Infinite (open)"],
            ["First Vmax / Vmin from load (lambda)", format(out.dVmaxLambda) + " / " + format(out.dVminLambda)]
          ])
        );
        if (out.qwMatch) {
          const qw = out.qwMatch;
          result.append(table("Quarter-wave transformer match", ["Parameter", "Value"], [
            ["Direct real match possible", qw.direct ? "Yes (load is purely real)" : "No (insert line section first)"],
            ["Shortest distance to real Z_in (lambda)", qw.dToMatchLambda],
            ["Real resistance at match plane (Ohm)", qw.rReal],
            ["Quarter-wave Z_qw = sqrt(Z0 * R) (Ohm)", qw.zQuarterWave],
            ["At Vmin (d = " + format(qw.dVminLambda) + " lambda): R_min / Z_qw (Ohm)", format(qw.rMin) + " / " + format(qw.zQwMin)],
            ["At Vmax (d = " + format(qw.dVmaxLambda) + " lambda): R_max / Z_qw (Ohm)", format(qw.rMax) + " / " + format(qw.zQwMax)]
          ]));
        } else {
          result.append(el("p", "Quarter-wave matching requires a nonzero real load resistance R_L > 0."));
        }
        if (out.stubSolutions.length) {
          result.append(table("Single-stub match (" + out.stubType + ", " + out.stubTermination + "-circuited)",
            ["Solution", "Distance d / lambda", "Stub length l / lambda", "Line imag part", "Required stub imag"],
            out.stubSolutions.map(s => ["Sol " + s.index, s.dLambda, s.lLambda, s.normImagAtStub, s.stubImag])));
        } else {
          result.append(el("p", "Single-stub matching is not possible when R_L = 0."));
        }
        return "|Gamma_L| = " + format(out.gammaL.mag) + ", VSWR = " + (out.vswr === null ? "Infinite" : format(out.vswr)) + ".";
      },
      fieldmap(fields, result) {
        const out = fieldTools.fieldMap(Object.fromEntries(fields));
        const title = out.mode === "charge"
          ? "2D electrostatic E-field map (+ / - sources, circle: probe)"
          : "2D magnetostatic B-field map (+ / - z-currents, circle: probe)";
        result.append(fieldMapDiagram(title, out));
        if (out.mode === "charge") {
          result.append(table("Electrostatic probe at (" + format(out.probe.x) + ", " + format(out.probe.y) + ") m", ["Quantity", "Value"], [
            ["Ex (V/m)", out.probe.ex],
            ["Ey (V/m)", out.probe.ey],
            ["|E| (V/m)", out.probe.eMag],
            ["Direction (deg from +x)", out.probe.angleDeg],
            ["Electric potential V (V)", out.probe.potential]
          ]));
          return "|E| = " + format(out.probe.eMag) + " V/m, V = " + format(out.probe.potential) + " V at probe.";
        }
        result.append(table("Magnetostatic probe at (" + format(out.probe.x) + ", " + format(out.probe.y) + ") m", ["Quantity", "Value"], [
          ["Bx (T)", out.probe.bx],
          ["By (T)", out.probe.by],
          ["|B| (T)", out.probe.bMag],
          ["Hx (A/m)", out.probe.hx],
          ["Hy (A/m)", out.probe.hy],
          ["|H| (A/m)", out.probe.hMag],
          ["Direction (deg from +x)", out.probe.angleDeg],
          ["Vector potential Az (Wb/m)", out.probe.az]
        ]));
        return "|B| = " + format(out.probe.bMag) + " T, |H| = " + format(out.probe.hMag) + " A/m at probe.";
      },
      antenna(fields, result) {
        const out = fieldTools.antennaPattern(Object.fromEntries(fields));
        const rows = [
          ["Peak direction theta_max (deg)", out.peakAngleDeg],
          ["Directivity D0 (linear)", out.directivity],
          ["Directivity D0 (dBi)", out.directivityDbi],
          ["Half-power beamwidth HPBW (deg)", out.hpbwDeg ?? "N/A"],
          ["First-null beamwidth FNBW (deg)", out.fnbwDeg ?? "N/A"],
          ["First sidelobe level (dB)", out.sidelobeLevelDb ?? "None"]
        ];
        if (out.mode === "dipole") {
          rows.push(["Radiation resistance R_rad (current max, Ohm)", out.rRad]);
          rows.push(["Input resistance R_in (Ohm)", out.rIn ?? "Very large (near current node)"]);
        } else {
          rows.push(["Elements N / spacing (d/lambda) / beta (deg)", out.elements + " / " + format(out.spacingLambda) + " / " + format(out.phaseDeg)]);
          rows.push(["Visible principal maxima", out.principalMaximaCount + (out.gratingLobes ? " (grating lobes present)" : " (single main beam)")]);
        }
        result.append(
          polarDiagram("Normalized polar radiation pattern (0 to -30 dB)", out),
          chart("Normalized pattern vs theta (dB, floored at -40 dB)", out.cartesianDbPoints, {
            xLabel: "Angle theta from axis (deg)",
            yLabel: "Normalized gain (dB)"
          }),
          table("Antenna radiation metrics", ["Metric", "Value"], rows)
        );
        return "Directivity D0 = " + format(out.directivity) + " (" + format(out.directivityDbi) + " dBi), peak at " + format(out.peakAngleDeg) + " deg.";
      },
      pnjunction(fields, result) {
        const out = fieldTools.pnJunction(Object.fromEntries(fields));
        const rows = [
          ["Material (300 K)", out.materialName],
          ["Thermal voltage Vt (V)", out.vt],
          ["Built-in potential Vbi (V)", out.vbi],
          ["Total depletion width W (um)", out.wUm ?? "N/A (Va >= Vbi)"],
          ["Total depletion width W (cm)", out.wCm ?? "N/A (Va >= Vbi)"],
          ["P-side width xp (um)", out.xpUm ?? "N/A"],
          ["N-side width xn (um)", out.xnUm ?? "N/A"],
          ["Peak electric field |E_max| (V/cm)", out.eMax ?? "N/A"],
          ["Junction capacitance Cj (pF)", out.cjPf ?? "N/A"],
          ["Diode current I at Va (A)", out.current],
          ["Diode current I at Va (mA)", out.currentMa],
          ["Dynamic resistance rd (Ohm)", out.rd]
        ];
        result.append(
          chart("Shockley I-V curve", out.ivCurve, {
            xLabel: "Applied voltage Va (V)",
            yLabel: "Current I (mA)",
            xy: true,
            zeroLines: true
          }),
          table("PN junction parameters at 300 K", ["Parameter", "Value"], rows)
        );
        return out.material + " PN junction: Vbi = " + format(out.vbi) + " V, " +
          (out.wUm === null ? "Va >= Vbi" : "W = " + format(out.wUm) + " um") + ", I = " + format(out.currentMa) + " mA.";
      },
      semiconductor(fields, result) {
        const out = fieldTools.semiconductor(Object.fromEntries(fields));
        const rows = [
          ["Material (300 K)", out.materialName],
          ["Classification", out.type + (out.degenerate ? " (degenerate doping warning)" : "")],
          ["Bandgap Eg (eV)", out.eg],
          ["Intrinsic concentration ni (cm^-3)", out.ni],
          ["Effective density Nc / Nv (cm^-3)", format(out.nc) + " / " + format(out.nv)],
          ["Net doping Nd - Na (cm^-3)", out.netDoping],
          ["Electron concentration n0 (cm^-3)", out.n0],
          ["Hole concentration p0 (cm^-3)", out.p0],
          ["Mass-action check n0 * p0 (cm^-6)", out.massActionProduct],
          ["Fermi shift Ef - Ei (eV)", out.efMinusEi],
          ["Conduction margin Ec - Ef (eV)", out.ecMinusEf],
          ["Valence margin Ef - Ev (eV)", out.efMinusEv]
        ];
        const markerDoping = Math.abs(out.netDoping) >= 1e10
          ? [{ x: Math.log10(Math.abs(out.netDoping)), y: out.efMinusEi, kind: "dot" }]
          : [];
        result.append(
          chart("Fermi level shift Ef - Ei vs doping (solid: n-type, dashed: p-type)", out.sweepN, {
            xLabel: "log10(|Nd - Na| in cm^-3)",
            yLabel: "Ef - Ei (eV)",
            xy: true,
            zeroLines: true,
            extraTraces: [{ points: out.sweepP, dashed: true }],
            markers: markerDoping
          }),
          table("Equilibrium carrier and Fermi level summary (300 K)", ["Parameter", "Value"], rows)
        );
        return out.material + " (" + out.type + "): n0 = " + format(out.n0) + " cm^-3, Ef - Ei = " + format(out.efMinusEi) + " eV.";
      },
      convolution(fields, result) {
        const out = signalTools.convolve(Object.fromEntries(fields));
        result.append(
          chart("Input sequence x[n]", out.xPoints, { xLabel: "Sample index n", yLabel: "x[n]", bars: true }),
          chart("Impulse response h[n]", out.hPoints, { xLabel: "Sample index n", yLabel: "h[n]", bars: true }),
          chart("Output sequence y[n] (" + out.mode + " convolution)", out.yPoints, { xLabel: "Sample index n", yLabel: "y[n]", bars: true }),
          table("Convolution summary", ["Metric", "Value"], [
            ["Mode", out.mode === "linear" ? "Linear convolution" : "Circular convolution (N = " + out.y.length + ")"],
            ["Input length Lx / start n_x0", out.x.length + " / " + out.nx0],
            ["Impulse length Lh / start n_h0", out.h.length + " / " + out.nh0],
            ["Output length Ly / start n_y0", out.y.length + " / " + out.ny0],
            ["Sum check sum(x) * sum(h) / sum(y)", format(out.sumX * out.sumH) + " / " + format(out.sumY)],
            ["Energy sum(y[n]^2)", out.energyY],
            ["Peak sample", "y[" + out.peak.n + "] = " + format(out.peak.value)]
          ]),
          table("Output values y[n]", ["Index n", "y[n]"], out.rows.map(r => [r.n, r.y]))
        );
        return out.mode + " convolution computed (" + out.y.length + " samples, starting at n = " + out.ny0 + ").";
      },
      sampling(fields, result) {
        const out = signalTools.sampling(Object.fromEntries(fields));
        const extraTraces = out.originalPoints ? [{ points: out.originalPoints, dashed: true }] : [];
        result.append(
          chart("Sampled waveform (solid: reconstructed x_rec(t)" + (out.originalPoints ? ", dashed: original x(t)" : "") + ", dots: samples)", out.reconstructedPoints, {
            xLabel: "Time (s)",
            yLabel: "Amplitude",
            xy: true,
            zeroLines: true,
            extraTraces,
            markers: out.samplePoints.map(([t, y]) => ({ x: t, y, kind: "dot" }))
          })
        );
        if (!out.originalPoints) {
          const note = el("p", "Original waveform omitted because more than 30 cycles fall in the sampled window (" + format(out.cyclesInWindow) + " cycles).");
          note.className = "cgpa-hint";
          result.append(note);
        }
        result.append(
          table("Sampling and aliasing summary", ["Metric", "Value"], [
            ["Status", out.status],
            ["Signal frequency f0 (Hz)", out.f0],
            ["Sample rate fs (Hz)", out.fs],
            ["Nyquist frequency fs / 2 (Hz)", out.fNyquist],
            ["Nyquist zone", out.nyquistZone],
            ["Aliased frequency f_alias (Hz)", out.fAlias],
            ["Aliased phase (deg)", out.aliasPhaseDeg],
            ["Spectral inversion (phase flipped)", out.inverted ? "Yes" : "No"],
            ["Normalized omega0 = 2*pi*f0/fs (rad/sample)", out.omegaNorm],
            ["Folded omega_alias (rad/sample)", out.omegaAlias],
            ["Sample period Ts (s)", out.ts]
          ]),
          table("Discrete samples x[n] = x(n*Ts)", ["n", "t (s)", "x[n]"],
            out.sampleRows.map(r => [r.n, r.t, r.value]))
        );
        return out.status + ": f_alias = " + format(out.fAlias) + " Hz (phase " + format(out.aliasPhaseDeg) + " deg).";
      },
      fir(fields, result) {
        const out = signalTools.firDesign(Object.fromEntries(fields));
        const summaryRows = [
          ["Filter type", out.type],
          ["Window function", out.windowSpec.label],
          ["Tap count N / Order M", out.taps + " / " + out.order],
          ["Group delay (samples / s)", format(out.groupDelaySamples) + " / " + format(out.groupDelaySeconds)],
          ["Sample rate fs / Nyquist (Hz)", format(out.fs) + " / " + format(out.nyquist)],
          ["Cutoff fc (Hz)", out.fc],
          ["DC gain |H(0)| (linear / dB)", format(out.dcGain) + " / " + format(out.dcGainDb) + " dB"],
          ["Nyquist gain |H(fs/2)| (linear / dB)", format(out.nyquistGain) + " / " + format(out.nyquistGainDb) + " dB"],
          ["Gain at fc (dB)", out.fcGainDb],
          ["Noise gain sum(h[n]^2)", out.energySum],
          ["Window theoretical stopband attenuation (dB)", out.windowSpec.stopbandAttenDb]
        ];
        if (out.fc2 !== null) {
          summaryRows.splice(6, 0, ["Upper cutoff fc2 (Hz)", out.fc2]);
          summaryRows.splice(10, 0, ["Gain at fc2 (dB)", out.fc2GainDb]);
        }
        result.append(
          chart("FIR magnitude response |H(f)| (dB, floored at -100 dB)", out.magnitudeDbPoints, {
            xLabel: "Frequency (Hz)",
            yLabel: "Magnitude (dB)",
            zeroLines: true
          }),
          chart("FIR linear magnitude |H(f)|", out.magnitudePoints, {
            xLabel: "Frequency (Hz)",
            yLabel: "|H(f)|"
          }),
          chart("Windowed impulse response h[n]", out.impulsePoints, {
            xLabel: "Sample index n",
            yLabel: "h[n]",
            bars: true
          }),
          table("FIR filter summary", ["Metric", "Value"], summaryRows),
          table("FIR impulse response coefficients", ["n", "Ideal hd[n]", "Window w[n]", "Coefficient h[n]"],
            out.coefficients.map((h, i) => [i, out.ideal[i], out.windowWeights[i], h]))
        );
        return out.taps + "-tap " + out.windowSpec.label + " " + out.type + " FIR filter designed (fc = " + format(out.fc) + " Hz).";
      },
      unitconv(fields, result) {
        const out = utilityTools.convertUnit(Object.fromEntries(fields));
        result.append(
          el("p", format(out.inputValue) + " " + out.fromUnit + " = " + format(out.result) + " " + out.toUnit),
          table(out.categoryLabel + " equivalents", ["Unit", "Name", "Value"],
            out.allConversions.map(c => [c.unit, c.name, c.value ?? "Undefined (requires positive power)"]))
        );
        return format(out.inputValue) + " " + out.fromUnit + " = " + format(out.result) + " " + out.toUnit + ".";
      },
      constants(fields, result) {
        const out = utilityTools.searchConstants(fields.get("query"), fields.get("category"));
        if (!out.items.length) {
          result.append(el("p", "No CODATA 2022 constants matched your search."));
          return "0 of " + out.totalCount + " constants matched.";
        }
        result.append(table("CODATA 2022 physical constants (" + out.matchCount + " of " + out.totalCount + ")",
          ["Symbol", "Name", "Value", "Unit", "Category", "Note"],
          out.items.map(c => [c.symbol, c.name, c.value, c.unit, c.category, c.note])));
        return "Showing " + out.matchCount + " of " + out.totalCount + " CODATA 2022 constants.";
      },
      resistor(fields, result) {
        const data = Object.fromEntries(fields);
        const out = data.direction === "encode"
          ? utilityTools.encodeResistor(data)
          : utilityTools.decodeResistor(data);

        const summaryRows = [
          ["Band count", out.bands + "-band"],
          ["Nominal resistance", out.formattedResistance + " (" + format(out.resistanceOhms ?? out.encodedOhms) + " Ohm)"],
          ["Tolerance", "+/- " + out.tolerancePct + "%"]
        ];
        if (out.direction === "decode") {
          summaryRows.push(["Tolerance range (Ohm)", format(out.minOhms) + " to " + format(out.maxOhms)]);
        } else {
          summaryRows.push(["Requested resistance (Ohm)", out.exactInputOhms]);
          summaryRows.push(["Rounding error (%)", out.quantizationErrorPct]);
        }
        if (out.tempcoPpm !== null) {
          summaryRows.push(["Temperature coefficient (TCR)", out.tempcoPpm + " ppm/K"]);
        }

        const bandWrapper = document.createElement("div");
        bandWrapper.className = "engineering-table";
        const bandTable = document.createElement("table");
        bandTable.createCaption().textContent = "Resistor colour bands";
        const thead = bandTable.createTHead().insertRow();
        for (const h of ["Band", "Colour", "Meaning"]) {
          const th = el("th", h);
          th.scope = "col";
          thead.append(th);
        }
        const tbody = bandTable.createTBody();
        for (const b of out.bandEntries) {
          const tr = tbody.insertRow();
          tr.append(el("td", b.role));
          const colourCell = document.createElement("td");
          const swatch = document.createElement("span");
          swatch.style.display = "inline-block";
          swatch.style.width = "14px";
          swatch.style.height = "14px";
          swatch.style.borderRadius = "3px";
          swatch.style.border = "1px solid var(--c-line)";
          swatch.style.verticalAlign = "middle";
          swatch.style.marginRight = "6px";
          swatch.style.backgroundColor = b.hex;
          colourCell.append(swatch, document.createTextNode(b.colour));
          tr.append(colourCell, el("td", b.meaning));
        }
        bandWrapper.append(bandTable);

        result.append(table("Resistor summary", ["Metric", "Value"], summaryRows), bandWrapper);
        return out.formattedResistance + " +/- " + out.tolerancePct + "%" + (out.tempcoPpm !== null ? ", " + out.tempcoPpm + " ppm/K" : "") + ".";
      },
      eseries(fields, result) {
        const data = Object.fromEntries(fields);
        if (data.mode === "divider") {
          const out = utilityTools.dividerPairs(data);
          result.append(table("Top " + out.pairs.length + " " + out.series + " voltage divider pairs (Vin = " + format(out.vin) + " V, target = " + format(out.targetVout) + " V)",
            ["Top R1", "Bottom R2", "Vout (V)", "Error (V)", "Error (%)", "Current (mA)", "Power (mW)"],
            out.pairs.map(p => [p.formattedR1, p.formattedR2, p.vout, p.errorV, p.errorPct, p.currentMa, p.powerMw])));
          const best = out.pairs[0];
          return "Best " + out.series + " pair: R1 = " + best.formattedR1 + ", R2 = " + best.formattedR2 + " -> Vout = " + format(best.vout) + " V (" + format(best.errorPct) + "%).";
        }
        const out = utilityTools.nearestEValue(data);
        result.append(table("Nearest " + out.series + " standard value", ["Metric", "Value"], [
          ["Series", out.series],
          ["Target resistance (Ohm)", out.target],
          ["Nearest standard value", out.formattedNearest + " (" + format(out.nearest) + " Ohm)"],
          ["Signed error (Ohm)", out.errorOhms],
          ["Relative error (%)", out.errorPct],
          ["Lower standard neighbor (Ohm)", out.lowerNeighbor ?? "N/A"],
          ["Upper standard neighbor (Ohm)", out.upperNeighbor ?? "N/A"]
        ]));
        return "Nearest " + out.series + " value: " + out.formattedNearest + " (" + format(out.errorPct) + "% error).";
      },
      formulas(fields, result) {
        const out = utilityTools.searchFormulas(fields.get("query"), fields.get("subject"));
        if (!out.items.length) {
          result.append(el("p", "No EEE formulas matched your search."));
          return "0 of " + out.totalCount + " formulas matched.";
        }
        const grouped = new Map();
        for (const item of out.items) {
          if (!grouped.has(item.subject)) grouped.set(item.subject, []);
          grouped.get(item.subject).push(item);
        }
        for (const [subj, items] of grouped) {
          result.append(table(subj + " (" + items.length + ")",
            ["Formula", "Expression", "Variables and units", "Notes"],
            items.map(f => [f.name, f.expression, f.variables, f.notes])));
        }
        return "Showing " + out.matchCount + " of " + out.totalCount + " standard EEE formulas.";
      }
    };

    const redrawTimings = () => root.querySelectorAll("canvas.digital-timing-canvas").forEach(drawTiming);
    const redrawFieldMaps = () => root.querySelectorAll("canvas.field-map-canvas").forEach(drawFieldMap);
    const redrawPolars = () => root.querySelectorAll("canvas.antenna-polar-canvas").forEach(drawPolarPattern);

    function drawResults(result) {
      result.querySelectorAll("canvas").forEach(draw);
      result.querySelectorAll("canvas.digital-timing-canvas").forEach(drawTiming);
      result.querySelectorAll("canvas.field-map-canvas").forEach(drawFieldMap);
      result.querySelectorAll("canvas.antenna-polar-canvas").forEach(drawPolarPattern);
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
        if (invalid) {
          const label = invalid.labels?.[0]?.querySelector("span")?.textContent || invalid.name;
          throw new Error(label + ": " + invalid.validationMessage);
        }
        const message = actions[form.dataset.engineeringPanel](new FormData(form), next);
        for (const table of next.querySelectorAll(".engineering-table > table")) {
          const copy = el("button", "Copy");
          copy.type = "button";
          copy.className = "engineering-copy";
          copy.setAttribute("aria-label", "Copy " + table.caption.textContent + " as TSV");
          copy.addEventListener("click", async () => {
            const tsv = Array.from(table.rows, row =>
              Array.from(row.cells, cell => cell.textContent.replace(/[\t\r\n]+/g, " ")).join("\t")
            ).join("\n");
            try {
              await navigator.clipboard.writeText(tsv);
              copy.textContent = "Copied";
            } catch {
              copy.textContent = "Copy failed";
            }
          });
          table.before(copy);
        }
        result.replaceChildren(next);
        result.classList.remove("is-stale");
        status.classList.remove("is-error");
        status.textContent = message;
      } catch (error) {
        if (form.dataset.engineeringPanel === "matrix") result.replaceChildren();
        result.classList.add("is-stale"); // the last answer, not this input's
        status.classList.add("is-error");
        status.textContent = error.message || "Could not calculate a result.";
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
        const range = el("input");
        range.type = "range";
        range.className = "engineering-slider";
        [range.min, range.max, range.step] = input.dataset.slider.trim().split(/\s+/);
        const label = input.closest("label");
        range.setAttribute("aria-label", label.querySelector("span").textContent + " slider");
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
      form.querySelector('button[type="submit"]').textContent = "Recalculate";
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
      const partsOf = () => (tool.selectedOptions[0]?.dataset.parts || "").split(";").filter(Boolean).map(part => part.split(":"));
      if (!partsOf().length && !panels.some(panel => panel.dataset.engineeringPanel === tool.value)) tool.value = "";
      const parts = partsOf();
      const wanted = tool.dataset.part || lastPart.get(tool.value);
      delete tool.dataset.part;
      const current = !parts.length ? tool.value : parts.some(([id]) => id === wanted) ? wanted : parts[0][0];
      lastPart.set(tool.value, current);
      partRow.hidden = !parts.length;
      partRow.replaceChildren(...parts.map(([id, label]) => {
        const button = el("button", label);
        button.type = "button";
        button.setAttribute("aria-pressed", String(id === current));
        button.addEventListener("click", () => {
          tool.dataset.part = id;
          showPanel();
          partRow.querySelector('[aria-pressed="true"]').focus();
        });
        return button;
      }));
      for (const panel of panels) {
        panel.hidden = panel.dataset.engineeringPanel !== current;
        if (panel.hidden || panel.tagName !== "FORM") continue;
        if (panel.hasAttribute("data-manual")) drawResults(panel.querySelector(".engineering-result"));
        else run(panel);
      }
      syncPicker();
    };
    tool.addEventListener("change", showPanel);
    showPanel();
    window.addEventListener("resize", redrawTimings);
    window.addEventListener("resize", redrawFieldMaps);
    window.addEventListener("resize", redrawPolars);
    document.addEventListener("planner:view", redrawTimings);
    document.addEventListener("planner:view", redrawFieldMaps);
    document.addEventListener("planner:view", redrawPolars);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
