(function () {
  "use strict";
  const { numeric, el, editor, textDownload, download } = window.ProgrammingLabs;
  const byId = id => document.getElementById("num-" + id);
  const examples = {
    "RC step response": { code: `R = 1000;
C = 10e-6;
H = tf(1, [R*C 1]);
close all
step(H, linspace(0, .05, 300))
title('RC step response'); ylabel('Voltage (V)');` },
    "Second-order low-pass Bode plot": { code: `w0 = 2*pi*1000;
Q = 0.707;
H = tf(w0^2, [1 w0/Q w0^2]);
close all
bode(H)` },
    "Node-voltage matrix": { code: `% Conductance matrix (S) and injected node currents (A)
A = [0.003 -0.001; -0.001 0.005];
b = [0.010; 0.004];
v = A\\b
residual = A*v - b` },
    "FFT of a noisy sine": { code: `fs = 1024; N = 1024;
t = (0:N-1)/fs;
y = sin(2*pi*80*t) + 0.2*randn(1,N);
Y = fft(y);
f = (0:N/2-1)*fs/N;
close all
plot(f, abs(Y(1:N/2))*2/N);
title('Single-sided spectrum'); xlabel('Frequency (Hz)'); ylabel('Amplitude');
grid on` },
    "RLC transient with ode45": { code: `R = 12; L = .05; C = 100e-6;
f = @(t,y) [y(2)/C; (1 - y(1) - R*y(2))/L];
[t,y] = ode45(f, [0 .05], [0; 0]);
close all
plot(t, y(:,1), 'b-o');
title('Series RLC step'); xlabel('Time (s)'); ylabel('Capacitor voltage (V)');
grid on` },
    "Polynomial fit": { code: `x = 0:5;
y = [1 1.7 3.9 7.1 12.4 18.2];
p = polyfit(x, y, 2)
xx = linspace(0, 5, 200);
close all
plot(x, y, 'ro', xx, polyval(p,xx), 'b-');
legend('Samples','Quadratic fit');
xlabel('x'); ylabel('y');
grid on` }
  };
  const plotColors = { r: "#c04550", b: "#3778b9", g: "#358468", k: "#555555", m: "#ac559b", c: "#28869a", y: "#9e761f", w: "#aaaaaa" };
  const darkPlotColors = { r: "#ef8391", b: "#79b8f0", g: "#6cba9b", k: "#b7b2ac", m: "#db91cb", c: "#69becd", y: "#e2b76a", w: "#e5dfd8" };
  // Line order and colors students see in MATLAB: blue, orange, yellow, purple, green, light blue, dark red.
  const palette = ["#0072bd", "#d95319", "#edb120", "#7e2f8e", "#77ac30", "#4dbeee", "#a2142f"];
  const darkPalette = ["#268cdd", "#f56729", "#ffd04a", "#b678ff", "#8fce3f", "#4dbeee", "#ff6482"];

  // Round steps (1, 2 or 5 x 10^n) so labels read 0, 0.2, 0.4 ... instead of 0.6125.
  function tickStep(span, count) {
    const raw = span / Math.max(1, count);
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map(m => m * power).find(s => s >= raw * (1 - 1e-9));
  }
  function ticks(min, max, logarithmic, count) {
    const span = max - min;
    if (!Number.isFinite(span) || span <= 0) return [];
    if (logarithmic && span >= 1) {
      const step = Math.max(1, Math.ceil(span / count));
      const start = Math.ceil(min);
      const length = Math.min(count + 1, Math.floor((max - start) / step + 1e-9) + 1);
      return Array.from({ length }, (_, i) => start + i * step);
    }
    const step = tickStep(span, count);
    const out = [];
    for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-9; k++) {
      const t = Number((k * step).toPrecision(12));
      out.push(Math.abs(t) < step * 1e-6 ? 0 : t);
    }
    return out;
  }

  function renderFigure(canvas, figure, space) {
    const width = canvas.clientWidth;
    if (!width) return;
    const [nr, nc] = figure.grid;
    const rowHeight = Math.max(150, Math.floor(space / nr));
    const height = nr * rowHeight;
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    const style = getComputedStyle(canvas);
    const ink = style.color;
    const line = style.getPropertyValue("--c-line").trim();
    const dark = document.documentElement.dataset.theme === "dark";
    const colors = dark ? darkPlotColors : plotColors, order = dark ? darkPalette : palette;
    ctx.fillStyle = style.getPropertyValue("--c-surface").trim();
    ctx.fillRect(0, 0, width, height);
    ctx.font = "11px system-ui";
    for (const [index, axis] of Object.entries(figure.axes)) {
      const x0 = ((index - 1) % nc) * width / nc, y0 = Math.floor((index - 1) / nc) * rowHeight;
      const w = width / nc;
      const left = x0 + 68, right = x0 + w - 20, top = y0 + 30, bottom = y0 + rowHeight - 44;
      if (right <= left) continue;
      const xLog = axis.series.some(s => s.kind === "semilogx" || s.kind === "loglog");
      const yLog = axis.series.some(s => s.kind === "semilogy" || s.kind === "loglog");
      const tx = xLog ? Math.log10 : x => x;
      const ty = yLog ? Math.log10 : y => y;
      let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
      const series = axis.series.map(s => {
        const points = s.x.map((x, i) => [tx(x), ty(s.y[i])]);
        for (const [x, y] of points) if (Number.isFinite(x) && Number.isFinite(y)) {
          xmin = Math.min(xmin, x); xmax = Math.max(xmax, x);
          ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
        }
        if (!yLog && ["bar", "stem"].includes(s.kind)) { ymin = Math.min(0, ymin); ymax = Math.max(0, ymax); }
        return { ...s, points };
      });
      const bars = axis.series.filter(s => s.kind === "bar");
      if (bars.length && !xLog) {
        const room = .6 * (xmax - xmin || 1) / Math.max(1, Math.max(...bars.map(s => s.x.length)) - 1);
        xmin -= room; xmax += room;
      }
      const xCount = Math.min(8, Math.max(2, Math.floor((right - left) / 75)));
      const yCount = Math.min(8, Math.max(2, Math.floor((bottom - top) / 28)));
      // Automatic limits end on a tick, as in MATLAB.
      function domain(limits, a, b, convert, log, count) {
        const custom = limits?.map(convert);
        if (custom?.length === 2 && custom.every(Number.isFinite) && custom[0] < custom[1]) return custom;
        if (!Number.isFinite(a) || !Number.isFinite(b)) return [0, 1];
        if (a === b) return [a - 1, b + 1];
        const step = log ? 1 : tickStep(b - a, count);
        return [Math.floor(a / step + 1e-9), Math.ceil(b / step - 1e-9)].map(k => Number((k * step).toPrecision(12)));
      }
      [xmin, xmax] = domain(axis.xlim, xmin, xmax, tx, xLog, xCount);
      [ymin, ymax] = domain(axis.ylim, ymin, ymax, ty, yLog, yCount);
      const px = x => left + (x - xmin) / (xmax - xmin) * (right - left);
      const py = y => bottom - (y - ymin) / (ymax - ymin) * (bottom - top);
      const label = (x, log) => Number((log ? 10 ** x : x).toPrecision(4)).toString();
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.save();
      ctx.font = "bold 12px system-ui";
      ctx.fillText(axis.title || "", (left + right) / 2, y0 + 20, right - left);
      ctx.translate(x0 + 14, (top + bottom) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.font = "12px system-ui";
      ctx.fillText(axis.ylabel || "", 0, 0, bottom - top);
      ctx.restore();
      ctx.fillText(axis.xlabel || "", (left + right) / 2, y0 + rowHeight - 10, right - left);
      const mark = (x, y, dx, dy) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke(); };
      ctx.strokeStyle = line;
      for (const x of ticks(xmin, xmax, xLog, xCount)) {
        if (axis.grid) {
          mark(px(x), top, 0, bottom - top);
        }
        ctx.strokeStyle = ink;
        mark(px(x), bottom, 0, -5); mark(px(x), top, 0, 5);
        ctx.strokeStyle = line;
        ctx.textAlign = px(x) < left + 12 ? "left" : px(x) > right - 12 ? "right" : "center";
        ctx.fillText(label(x, xLog), px(x), bottom + 16);
      }
      for (const y of ticks(ymin, ymax, yLog, yCount)) {
        if (axis.grid) {
          mark(left, py(y), right - left, 0);
        }
        ctx.strokeStyle = ink;
        mark(left, py(y), 5, 0); mark(right, py(y), -5, 0);
        ctx.strokeStyle = line;
        ctx.textAlign = "right";
        ctx.fillText(label(y, yLog), left - 5, py(y) + 4, left - x0 - 24);
      }
      ctx.strokeStyle = ink;
      ctx.strokeRect(left, top, right - left, bottom - top);
      ctx.save();
      ctx.beginPath(); ctx.rect(left, top, right - left, bottom - top); ctx.clip();
      const traceColor = (s, i) => colors[s.spec.match(/[rbkmgcyw]/)?.[0]] || order[i % order.length];
      series.forEach((s, i) => {
        const marker = s.spec.match(/[o.+x*s^dv]/)?.[0];
        const dash = s.spec.includes("--") ? [6, 4] : s.spec.includes(":") ? [2, 4] : [];
        const connect = !marker || /[-:]/.test(s.spec);
        ctx.strokeStyle = ctx.fillStyle = traceColor(s, i);
        ctx.lineWidth = 1.6;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let previous = false;
        for (const [x, y] of s.points) {
          if (!Number.isFinite(x) || !Number.isFinite(y)) { previous = false; continue; }
          const a = px(x), b = py(y), zero = py(Math.max(ymin, Math.min(ymax, 0)));
          if (s.kind === "bar") {
            const bw = Math.min(28, Math.max(2, (right - left) / s.points.length * .7));
            ctx.fillRect(a - bw / 2, Math.min(b, zero), bw, Math.abs(b - zero));
          } else if (s.kind === "stem") {
            ctx.moveTo(a, zero); ctx.lineTo(a, b);
          } else if (connect) {
            if (previous) ctx.lineTo(a, b); else ctx.moveTo(a, b);
          }
          previous = true;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (marker || s.kind === "stem") for (const [x, y] of s.points) {
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          const a = px(x), b = py(y);
          ctx.beginPath();
          if (marker === "+" || marker === "x" || marker === "*") {
            const diagonal = marker === "x";
            ctx.moveTo(a - 3, b - (diagonal ? 3 : 0)); ctx.lineTo(a + 3, b + (diagonal ? 3 : 0));
            ctx.moveTo(a + (diagonal ? 3 : 0), b - 3); ctx.lineTo(a - (diagonal ? 3 : 0), b + 3);
          } else if (marker === "s") ctx.rect(a - 3, b - 3, 6, 6);
          else ctx.arc(a, b, marker === "." ? 1 : 3, 0, 2 * Math.PI);
          ctx.stroke();
        }
      });
      ctx.restore();
      const legend = (axis.legend || []).slice(0, series.length);
      if (legend.length) {
        const boxWidth = Math.min(right - left - 16, 40 + Math.max(...legend.map(text => ctx.measureText(text).width)));
        const boxLeft = right - boxWidth - 8;
        ctx.fillStyle = style.getPropertyValue("--c-surface").trim();
        ctx.fillRect(boxLeft, top + 8, boxWidth, legend.length * 16 + 6);
        ctx.strokeStyle = line;
        ctx.lineWidth = 1;
        ctx.strokeRect(boxLeft, top + 8, boxWidth, legend.length * 16 + 6);
        ctx.textAlign = "left";
        legend.forEach((text, i) => {
          const y = top + 19 + i * 16;
          ctx.fillStyle = traceColor(series[i], i);
          ctx.fillRect(boxLeft + 6, y - 1, 20, 2);
          ctx.fillStyle = ink;
          ctx.fillText(text, boxLeft + 32, y + 4, boxWidth - 36);
        });
      }
    }
  }

  const keywords = /^(?:break|case|catch|continue|else|elseif|end|for|function|global|if|otherwise|persistent|return|switch|try|while)$/;
  // Splits a script into [kind, text] runs that join back to the exact source.
  function highlight(code) {
    const out = [];
    const push = (kind, text) => {
      if (out.at(-1)?.[0] === kind) out.at(-1)[1] += text;
      else out.push([kind, text]);
    };
    let block = 0;
    code.split("\n").forEach((line, row) => {
      if (row) push("", "\n");
      const trimmed = line.trim();
      if (trimmed === "%{") block++;
      if (block) {
        push("comment", line);
        if (trimmed === "%}") block--;
        return;
      }
      let depth = 0, at = 0;
      while (at < line.length) {
        const rest = line.slice(at), char = rest[0];
        // A quote right after a value is a transpose, not the start of a string.
        const quote = char === '"' || char === "'" && !/[\w)\]}'.]/.test(line[at - 1] ?? "");
        let text = char, kind = "";
        if (char === "%" || rest.startsWith("...")) { text = rest; kind = "comment"; }
        else if (quote) { text = rest.match(char === '"' ? /^"(?:[^"]|"")*"?/ : /^'(?:[^']|'')*'?/)[0]; kind = "string"; }
        else if (/\w/.test(char)) {
          text = rest.match(/^\w+/)[0];
          if (keywords.test(text) && line[at - 1] !== "." && !(text === "end" && depth)) kind = "keyword";
        } else if ("({[".includes(char)) depth++;
        else if (")}]".includes(char)) depth = Math.max(0, depth - 1);
        push(kind, text);
        at += text.length;
      }
    });
    return out;
  }

  // The %% section that holds a character position. `line` counts the lines above it.
  function sectionAt(code, position) {
    const starts = [0, ...[...code.matchAll(/^[ \t]*%%(?=\s|$)/gm)].map(match => match.index).filter(Boolean)];
    const index = starts.findLastIndex(start => start <= position);
    const start = starts[index];
    return { start, end: starts[index + 1] ?? code.length, line: code.slice(0, start).split("\n").length - 1, starts };
  }

  const icons = {
    script: '<path class="paper" d="M3 1.5h7l3 3v10H3z"/><path d="M5 7h6M5 9.5h6M5 12h4"/>',
    folder: '<path class="gold" d="M1.5 3.5h5l1.5 2h6.500v8h-13z"/>',
    save: '<path class="paper" d="M2 2h10l2 2v10H2z"/><path d="M5 2v4h6V2M4.5 14V9h7v5"/>',
    import: '<path class="paper" d="M2 8v6h12V8"/><path class="green" d="M8 1.500v8M5 7l3 3 3-3"/>',
    export: '<path class="paper" d="M2 8v6h12V8"/><path class="green" d="M8 10V2M5 4.500l3-3 3 3"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.500l4 4"/>',
    grid: '<path class="paper" d="M2 2h12v12H2z"/><path class="blue" d="M8 2v12M2 8h12"/>',
    newvar: '<path class="paper" d="M2 4h10v10H2z"/><path class="blue" d="M7 4v10M2 9h10"/><path class="gold" d="M12 1v6M9 4h6"/>',
    clear: '<path class="gold" d="M9 7l5-5M4 8l5 4-2 2.500H2.500z"/><path d="M4 8l2-1.5 5 4-2 1.5"/>',
    star: '<path class="gold" d="M8 1.500l2 4.300 4.5.500-3.300 3.200.900 4.700L8 11.900l-4.100 2.300.900-4.700L1.5 6.300 6 5.800z"/>',
    timer: '<circle class="paper" cx="8" cy="9" r="5.5"/><path d="M8 9V5.500M6.5 1.500h3M8 1.500v2"/>',
    layout: '<path class="paper" d="M2 2h12v12H2z"/><path class="blue" d="M6.5 2v12M2 8h4.5"/>',
    gear: '<circle cx="8" cy="8" r="2.5"/><path d="M8 1.500v2.500M8 12v2.500M1.5 8H4M12 8h2.500M3.400 3.400l1.800 1.800M10.800 10.800l1.800 1.800M3.400 12.600l1.800-1.800M10.800 5.200l1.800-1.800"/>',
    help: '<circle class="blue" cx="8" cy="8" r="6.5"/><path d="M6 6.300C6 4 10 4 10 6.300 10 8 8 7.800 8 9.500M8 11.500v.500"/>',
    goto: '<path d="M2 3h7M2 6h4M2 10h4M2 13h7"/><path class="green" d="M8 8h6M11.5 5.500L14 8l-2.5 2.5"/>',
    comment: '<path class="green" d="M12.5 3l-9 10"/><circle class="green" cx="4.5" cy="4.5" r="2"/><circle class="green" cx="11.5" cy="11.5" r="2"/>',
    uncomment: '<path class="green" d="M12.5 3l-9 10"/><circle class="green" cx="4.5" cy="4.5" r="2"/><circle class="green" cx="11.5" cy="11.5" r="2"/><path class="red" d="M2 2l12 12"/>',
    indent: '<path d="M2 3h12M8 6.500h6M8 9.500h6M2 13h12"/><path class="blue" d="M2 6l3 2-3 2"/>',
    outdent: '<path d="M2 3h12M8 6.500h6M8 9.500h6M2 13h12"/><path class="blue" d="M5 6L2 8l3 2"/>',
    section: '<path class="paper" d="M2 2h12v5H2zM2 9h12v5H2z"/><path class="green fill" d="M6 9.700l4 1.800-4 1.800z"/>',
    advance: '<path class="paper" d="M2 2h12v5H2z"/><path class="green fill" d="M5.5 2.700l4 1.800-4 1.800z"/><path class="blue" d="M8 9v5M5.5 11.500L8 14l2.5-2.5"/>',
    break: '<path d="M2 3h12M2 13h12"/><path class="blue" d="M2 8h2M6 8h4M12 8h2"/>',
    toend: '<path class="green fill" d="M3 3l7 5-7 5z"/><path d="M12.5 3v10"/>',
    run: '<path class="green fill" d="M3.5 2l10 6-10 6z"/>',
    stop: '<path class="red fill" d="M3 3h10v10H3z"/>',
    undo: '<path d="M3 6h7a3.5 3.5 0 010 7H6M6 3L3 6l3 3"/>',
    redo: '<path d="M13 6H6a3.5 3.5 0 000 7h4M10 3l3 3-3 3"/>',
    history: '<path class="paper" d="M2 2h12v12H2z"/><path d="M4 5h5M4 8h3"/><circle class="blue" cx="10.5" cy="10.5" r="3"/><path d="M10.5 9v1.500h1.200"/>',
    files: '<path class="paper" d="M5 1.500h6l2.5 2.500v8H5z"/><path d="M5 4H2.500v10.500H11V12"/>',
    command: '<path class="paper" d="M1.5 2.500h13v11h-13z"/><path d="M4 6l2.5 2L4 10M8 10.500h4"/>',
    figure: '<path class="paper" d="M2 2h12v12H2z"/><path class="blue" d="M4 11c2-9 4 3 8-6"/>',
    plot: '<path d="M2.5 2v11.500H14"/><path class="blue" d="M4 11c2-9 4 3 9-7"/>',
    stem: '<path d="M2 13.500h12"/><path class="blue" d="M4 13V8M8 13V4M12 13V6.5"/><circle class="blue" cx="4" cy="7" r="1.200"/><circle class="blue" cx="8" cy="3" r="1.200"/><circle class="blue" cx="12" cy="5.5" r="1.200"/>',
    bar: '<path d="M2 13.500h12"/><path class="blue fill" d="M3 9h2.500v4.500H3zM7 4h2.500v9.500H7zM11 6.500h2.500v7H11z"/>',
    log: '<path d="M2.5 2v11.500H14M6 2v11.500M8.5 2v11.500M10 2v11.500M11 2v11.5"/><path class="blue" d="M3 12L13 3"/>'
  };
  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("class", "nl-icon");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = icons[name];
    return svg;
  }

  // Section title, then columns. A column with one entry is a large button. [action, label, icon, opens a menu]
  const strips = {
    Home: [
      ["File", [["new", "New Script", "script"]], [["openMenu", "Open", "folder", true]], [["save", "Save", "save"]],
        [["importFile", "Open from Computer", "import"], ["exportFile", "Export .m File", "export"], ["findFiles", "Find Files", "search"]]],
      ["Variable", [["newVariable", "New Variable", "newvar"]],
        [["openVariable", "Open Variable", "grid", true], ["clearWorkspace", "Clear Workspace", "clear", true]]],
      ["Code", [["examples", "Examples", "star", true]], [["runTime", "Run and Time", "timer"], ["clearCommands", "Clear Commands", "clear", true]]],
      ["Environment", [["layout", "Layout", "layout", true]], [["settings", "Settings", "gear"]]],
      ["Resources", [["help", "Help", "help"]]]
    ],
    Plots: [
      ["Selection", []],
      ["Plots", ...["plot", "bar", "semilogx", "semilogy", "loglog", "stem"].map(kind => [["plot:" + kind, kind, icons[kind] ? kind : "log"]])],
      ["Options", []]
    ],
    Editor: [
      ["File", [["new", "New", "script"]], [["openMenu", "Open", "folder", true]], [["saveMenu", "Save", "save", true]]],
      ["Navigate", [["goTo", "Go To", "goto"]], [["find", "Find", "search"]]],
      ["Code", [["comment", "Comment", "comment"], ["uncomment", "Uncomment", "uncomment"]], [["indent", "Indent", "indent"], ["outdent", "Decrease Indent", "outdent"]]],
      ["Section", [["runSection", "Run Section", "section"]],
        [["sectionBreak", "Section Break", "break"], ["runAdvance", "Run and Advance", "advance"], ["runToEnd", "Run to End", "toend"]]],
      ["Run", [["run", "Run", "run"]], [["stop", "Stop", "stop"]]]
    ]
  };
  const shortcuts = [
    ["F5", "run", "Run the script"], ["Shift+F5", "stop", "Stop the run"],
    ["Ctrl+Enter", "runSection", "Run the current section"], ["Ctrl+Shift+Enter", "runAdvance", "Run the section and advance"],
    ["F9", "evaluate", "Run the selected code"], ["Ctrl+Alt+Enter", "sectionBreak", "Insert a section break"],
    ["Ctrl+ArrowUp", "previousSection", "Go to the previous section"], ["Ctrl+ArrowDown", "nextSection", "Go to the next section"],
    ["Ctrl+N", "new", "New script"], ["Ctrl+O", "importFile", "Open a file from this computer"], ["Ctrl+S", "save", "Save"],
    ["Ctrl+W", "closeFile", "Close the file"], ["Ctrl+G", "goTo", "Go to a line"],
    ["Ctrl+F", "find", "Find and replace"], ["Ctrl+H", "find", ""], ["F3", "findNext", "Find next"], ["Shift+F3", "findPrevious", "Find previous"],
    ["Ctrl+R", "comment", "Comment lines"], ["Ctrl+Shift+R", "uncomment", "Uncomment lines"],
    ["Ctrl+]", "indent", "Increase indent"], ["Ctrl+[", "outdent", "Decrease indent"], ["Ctrl+Shift+C", "duplicate", "Duplicate the line"],
    ["Ctrl+Shift+ ", "search", "Search toolstrip actions"]
  ];
  const editorOnly = new Set(["evaluate", "previousSection", "nextSection", "comment", "uncomment", "indent", "outdent", "duplicate", "sectionBreak"]);

  let readyView = false;
  function init() {
    const panel = byId("panel");
    if (!panel) return;
    const log = byId("output"), consoleBox = byId("console"), prompt = byId("command"), marker = prompt.previousElementSibling;
    const status = byId("status"), progress = byId("progress"), canvas = byId("canvas");
    const pane = name => panel.querySelector(`[data-nl-pane="${name}"]`);
    const say = text => { byId("file-status").textContent = text; };
    const fileName = name => /\.m$/i.test(name) ? name : name + ".m";
    const button = (text, className, run) => {
      const node = el("button", text, className);
      node.type = "button";
      if (run) node.onclick = run;
      return node;
    };
    // Lists open on double-click, as in MATLAB. Enter and a tap open too.
    function opens(node, open, select) {
      node.onclick = event => { select?.(event); if (event.detail === 0 || event.pointerType === "touch") open(); };
      node.ondblclick = open;
    }

    /* Menus */
    let shown;
    function closeMenu() {
      shown?.box.remove();
      shown?.anchor.removeAttribute("aria-expanded");
      shown = null;
    }
    function menu(anchor, items, focus = true) {
      const again = focus && shown?.anchor === anchor;
      closeMenu();
      if (again || !items.length) return;
      const box = el("div", undefined, "nl-menu");
      box.setAttribute("role", "menu");
      for (const [label, run, checked] of items) {
        if (!run) { box.append(el("div", label, "nl-menu-title")); continue; }
        const item = button(label, "", () => { closeMenu(); run(); });
        item.setAttribute("role", checked === undefined ? "menuitem" : "menuitemcheckbox");
        if (checked !== undefined) item.setAttribute("aria-checked", String(checked));
        box.append(item);
      }
      box.onkeydown = event => {
        const all = [...box.querySelectorAll("button")], at = all.indexOf(document.activeElement);
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
        } else if (event.key === "Escape") { event.stopPropagation(); closeMenu(); anchor.focus(); }
        else if (event.key === "Tab") closeMenu();
      };
      panel.append(box);
      const from = anchor.getBoundingClientRect(), base = panel.getBoundingClientRect();
      box.style.left = Math.max(0, Math.min(from.left - base.left, base.width - box.offsetWidth - 4)) + "px";
      box.style.top = Math.max(0, Math.min(from.bottom - base.top, base.height - box.offsetHeight - 4)) + "px";
      anchor.setAttribute("aria-expanded", "true");
      shown = { box, anchor };
      if (focus) box.querySelector("button")?.focus();
    }
    document.addEventListener("pointerdown", event => {
      if (shown && !shown.box.contains(event.target) && !shown.anchor.contains(event.target)) closeMenu();
    });

    /* Saved files and open documents */
    const docs = [];
    let doc = null, fileChoice = null;
    function library() {
      try { return numeric.getBackup(); }
      catch (error) { say(error.message); return null; }
    }
    function update(change) {
      const state = library();
      if (!state) return false;
      try { change(state); numeric.restoreBackup(state); return true; }
      catch (error) {
        say(error.name === "QuotaExceededError" ? "Browser storage is full. Export the file to keep a copy." : error.message);
        return false;
      }
    }
    const dirty = item => item.code.value !== item.baseline;
    const freeNumber = () => { let n = 1; while (docs.some(item => item.name === null && item.number === n)) n++; return n; };
    const title = item => item.name === null ? "Untitled" + (item.number > 1 ? item.number : "") + ".m" : fileName(item.name);
    function showTabs() {
      byId("doc-tabs").replaceChildren(...docs.map(item => tab(title(item) + (dirty(item) ? "*" : ""), item === doc,
        () => activate(item), () => closeFile(item))), button("+", "nl-add", () => actions.new()));
      byId("doc-tabs").lastChild.setAttribute("aria-label", "New script");
      byId("editor-title").textContent = doc ? "Editor - " + title(doc) : "Editor";
      byId("path-file").textContent = doc ? "› " + title(doc) : "";
    }
    function tab(label, on, select, close) {
      const wrap = el("span", undefined, "nl-tab");
      const main = button(label, "", select);
      main.setAttribute("role", "tab");
      main.setAttribute("aria-selected", String(on));
      const x = button("×", "nl-x", close);
      x.setAttribute("aria-label", "Close " + label);
      wrap.append(main, x);
      return wrap;
    }
    function paint(item) {
      // shortcut: scripts over 60,000 characters stay uncolored, color only visible lines if students write longer ones.
      const plain = item.code.value.length > 60000;
      item.box.classList.toggle("nl-plain", plain);
      item.colors.replaceChildren(...plain ? [] : highlight(item.code.value).map(([kind, text]) => kind ? el("span", text, "nl-" + kind + (/^%%(\s|$)/.test(text) ? " nl-heading" : "")) : text), "\n");
    }
    function changed(item) {
      item.edit.sync();
      paint(item);
      if (item === doc) position();
      const text = title(item) + (dirty(item) ? "*" : "");
      const label = byId("doc-tabs").children[docs.indexOf(item)]?.firstChild;
      if (label && label.textContent !== text) label.textContent = text;
    }
    function position() {
      if (!doc) { byId("position").textContent = ""; return; }
      const before = doc.code.value.slice(0, doc.code.selectionStart).split("\n");
      const { start, end, line } = sectionAt(doc.code.value, doc.code.selectionStart);
      doc.box.style.setProperty("--from", line);
      doc.box.style.setProperty("--rows", /^\s*%%(\s|$)/m.test(doc.code.value) ? doc.code.value.slice(start, end).replace(/\n$/, "").split("\n").length : 0);
      byId("position").textContent = `Script   Ln ${before.length}  Col ${before.at(-1).length + 1}`;
    }
    function createDoc(name, code) {
      const box = el("div", undefined, "nl-doc"), gutter = el("pre", undefined, "nl-lines"), body = el("div", undefined, "nl-code");
      const colors = el("pre"), area = el("textarea");
      gutter.setAttribute("aria-hidden", "true");
      colors.setAttribute("aria-hidden", "true");
      Object.assign(area, { spellcheck: false, autocapitalize: "off", autocomplete: "off", wrap: "off", value: code });
      area.setAttribute("aria-label", "Script editor");
      body.append(colors, area);
      box.append(gutter, body);
      byId("docs").append(box);
      const item = { name, number: name === null ? freeNumber() : 0, baseline: name === null ? "" : code, box, colors, code: area };
      item.edit = editor(area, gutter);
      area.addEventListener("input", () => changed(item));
      area.addEventListener("scroll", () => { colors.scrollTop = area.scrollTop; colors.scrollLeft = area.scrollLeft; });
      // The shared Tab handler edits without an input event.
      area.addEventListener("keydown", event => { if (event.key === "Tab") changed(item); });
      for (const type of ["keyup", "click", "focus"]) area.addEventListener(type, position);
      docs.push(item);
      paint(item);
      return item;
    }
    function activate(item) {
      doc = item;
      for (const other of docs) other.box.hidden = other !== item;
      showTabs();
      position();
      layout();
      if (!item) return;
      item.edit.sync();
      showStrip("Editor");
      const name = item.name;
      if (library()?.lastOpen !== name) update(state => { state.lastOpen = name; });
    }
    function openFile(name) {
      const open = docs.find(item => item.name === name);
      const file = library()?.scripts.find(item => item.name === name);
      if (open) activate(open);
      else if (file) activate(createDoc(name, file.code));
      doc?.code.focus();
    }
    function openDraft(code) { activate(createDoc(null, code)); doc.code.focus(); }
    function dropDoc(item) {
      const index = docs.indexOf(item);
      docs.splice(index, 1);
      item.box.remove();
      if (doc === item) activate(docs[Math.min(index, docs.length - 1)] ?? null);
      else showTabs();
    }
    function closeFile(item = doc) {
      if (item && (!dirty(item) || confirm("Close " + title(item) + " without saving your changes?"))) dropDoc(item);
    }
    function askName(question, value) {
      const name = window.prompt(question, value)?.trim().replace(/\.m$/i, "");
      return name || null;
    }
    function saveFile(item = doc, as = false) {
      if (!item) return false;
      const name = !as && item.name !== null ? item.name : askName("Save file as", item.name ?? title(item));
      if (!name) return false;
      if (name !== item.name && library()?.scripts.some(file => file.name === name)) { say("A saved file already uses that name."); return false; }
      return storeFile(item, name);
    }
    function storeFile(item, name) {
      const code = item.code.value;
      const saved = update(state => {
        const entry = { name, code, updated: Date.now() }, index = state.scripts.findIndex(file => file.name === name);
        if (index < 0) state.scripts.push(entry); else state.scripts[index] = entry;
        if (item === doc) state.lastOpen = name;
      });
      if (!saved) return false;
      Object.assign(item, { name, baseline: code });
      showTabs(); showFiles();
      say("Saved " + fileName(name));
      return true;
    }
    function renameFile(name) {
      const next = askName("Rename file", name);
      if (!next || next === name) return;
      if (library()?.scripts.some(file => file.name === next)) { say("A saved file already uses that name."); return; }
      if (!update(state => {
        state.scripts.find(file => file.name === name).name = next;
        if (state.lastOpen === name) state.lastOpen = next;
      })) return;
      const open = docs.find(item => item.name === name);
      if (open) open.name = next;
      fileChoice = next;
      showTabs(); showFiles();
    }
    function deleteFile(name) {
      if (!confirm("Delete " + fileName(name) + "?")) return;
      if (!update(state => {
        state.scripts = state.scripts.filter(file => file.name !== name);
        if (state.lastOpen === name) state.lastOpen = null;
      })) return;
      const open = docs.find(item => item.name === name);
      if (open) dropDoc(open);
      fileChoice = null;
      showFiles();
      say("Deleted " + fileName(name));
    }
    function exportFile(name = doc?.name, code = doc?.code.value) {
      if (code !== undefined) textDownload(fileName(name ?? "script"), code);
    }
    const fileActions = name => [
      ["Open", () => openFile(name)], ["Rename", () => renameFile(name)], ["Delete", () => deleteFile(name)],
      ["Export .m File", () => { const file = library()?.scripts.find(item => item.name === name); if (file) exportFile(name, file.code); }]
    ];
    function showFiles() {
      const find = byId("find-files").value.trim().toLowerCase();
      const files = (library()?.scripts ?? []).filter(file => (file.name + "\n" + file.code).toLowerCase().includes(find))
        .sort((a, b) => a.name.localeCompare(b.name));
      if (!files.some(file => file.name === fileChoice)) fileChoice = null;
      const rows = files.map(file => {
        const row = button(undefined, "nl-row");
        row.append(icon("script"), fileName(file.name));
        row.setAttribute("aria-pressed", String(file.name === fileChoice));
        const select = () => {
          fileChoice = file.name;
          for (const other of rows) other.setAttribute("aria-pressed", String(other === row));
        };
        opens(row, () => openFile(file.name), select);
        row.oncontextmenu = event => { event.preventDefault(); select(); menu(row, fileActions(file.name)); };
        return row;
      });
      byId("files").replaceChildren(...rows.length ? rows : [el("p", find ? "No matching files" : "No saved scripts", "nl-empty")]);
    }
    byId("find-files").oninput = showFiles;
    byId("import").onchange = event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (!file) return;
      if (file.size > 200 * 1024) { say("Scripts can hold up to 200 KB."); return; }
      file.text().then(text => openDraft(text.replace(/\r\n?/g, "\n"))).catch(error => say(error.message));
    };
    document.addEventListener("planner:unsaved-work", event => {
      for (const item of docs.filter(dirty)) event.detail.unsaved.push("your Numeric Lab script " + title(item));
    });
    // Before the app restarts for an update: scripts without a name get a free one.
    document.addEventListener("planner:save-work", event => {
      for (const item of docs.filter(dirty)) {
        let name = item.name;
        for (let n = 1; name === null; n++) {
          const free = "Untitled" + (n > 1 ? n : "");
          if (!library()?.scripts.some(file => file.name === free)) name = free;
        }
        if (!storeFile(item, name)) event.detail.unsaved.push("your Numeric Lab script " + title(item));
      }
    });
    // A restored backup replaces the saved files. Unsaved edits stay open.
    document.addEventListener(numeric.key + "-restored", () => {
      const scripts = library()?.scripts;
      if (!scripts) return;
      for (const item of [...docs]) {
        if (item.name === null) continue;
        const file = scripts.find(file => file.name === item.name), edited = dirty(item);
        if (!file && !edited) dropDoc(item);
        else if (!file) Object.assign(item, { name: null, number: freeNumber(), baseline: "" });
        else {
          if (!edited) item.code.value = file.code;
          item.baseline = file.code;
          changed(item);
        }
      }
      showTabs(); showFiles();
    });

    /* Text editing. execCommand keeps the browser's undo history. */
    function insert(from, to, text) {
      doc.code.focus();
      doc.code.setSelectionRange(from, to);
      if (!document.execCommand(text ? "insertText" : "delete", false, text)) doc.code.setRangeText(text, from, to, "end");
      changed(doc);
    }
    function mapLines(change) {
      if (!doc) return;
      const { value, selectionStart, selectionEnd } = doc.code;
      const from = value.lastIndexOf("\n", selectionStart - 1) + 1;
      const last = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n" ? selectionEnd - 1 : selectionEnd;
      const next = value.indexOf("\n", last), to = next < 0 ? value.length : next;
      const text = value.slice(from, to).split("\n").map(change).join("\n");
      if (text === value.slice(from, to)) return;
      insert(from, to, text);
      doc.code.setSelectionRange(from, from + text.length);
    }
    function jump(offset) {
      if (!doc) return;
      const before = doc.code.value.slice(0, offset).split("\n");
      doc.edit.jump(before.length);
      doc.code.setSelectionRange(offset, offset);
      position();
    }
    const finder = byId("find"), findBox = finder.querySelector("[name=find]"), replaceBox = finder.querySelector("[name=replace]");
    function find(direction = 1) {
      const query = findBox.value.toLowerCase();
      if (!doc || !query) { actions.find(); return false; }
      const text = doc.code.value.toLowerCase();
      let at = direction > 0 ? text.indexOf(query, doc.code.selectionEnd)
        : doc.code.selectionStart > 0 ? text.lastIndexOf(query, doc.code.selectionStart - 1) : -1;
      if (at < 0) at = direction > 0 ? text.indexOf(query) : text.lastIndexOf(query);
      if (at < 0) { say("No matches found."); return false; }
      jump(at);
      doc.code.setSelectionRange(at, at + query.length);
      return true;
    }
    finder.onkeydown = event => {
      if (event.key === "Escape") { finder.hidden = true; doc?.code.focus(); }
      else if (event.key === "Enter" && event.target === findBox) { event.preventDefault(); find(); }
    };
    finder.onclick = event => {
      const kind = event.target.dataset.find;
      if (!kind || !doc) return;
      const query = findBox.value, replacement = replaceBox.value;
      const { value, selectionStart, selectionEnd } = doc.code;
      if (kind === "close") { finder.hidden = true; doc.code.focus(); }
      else if (kind === "next") find();
      else if (kind === "previous") find(-1);
      else if (!query) findBox.focus();
      else if (kind === "replace") {
        if (value.slice(selectionStart, selectionEnd).toLowerCase() === query.toLowerCase()) insert(selectionStart, selectionEnd, replacement);
        find();
      } else {
        const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        const count = value.match(pattern)?.length ?? 0;
        if (count) insert(0, value.length, value.replace(pattern, () => replacement));
        say(`Replaced ${count} match${count === 1 ? "" : "es"}.`);
      }
    };

    /* Engine */
    let worker, pending, timer, phase = "idle", plots = [], vars = [], currentFigure = 0, openVars = [], currentVar = null;
    let inputRequest, remaining, deadline, started;
    let selected = [];
    const history = [];
    let historyIndex = 0, typed = "";
    const busy = () => ["running", "loading", "input"].includes(phase);
    function append(text) {
      if (text.startsWith("\f")) { log.textContent = ""; text = text.slice(1); }
      log.textContent = (log.textContent + text).slice(-200000);
      consoleBox.scrollTop = consoleBox.scrollHeight;
    }
    function draw() {
      const fig = plots.find(item => item.id === currentFigure);
      if (!fig) return;
      canvas.setAttribute("aria-label", Object.values(fig.axes).map(axis => axis.title || axis.ylabel).filter(Boolean).join(", ") || "Figure " + fig.id);
      renderFigure(canvas, fig, canvas.parentElement.clientHeight);
    }
    function showPlots(next) {
      if (next.length > plots.length) currentFigure = next.at(-1).id;
      plots = next;
      if (!plots.some(fig => fig.id === currentFigure)) currentFigure = plots[0]?.id;
      byId("figures").replaceChildren(...plots.map(fig => tab("Figure " + fig.id, fig.id === currentFigure,
        () => { currentFigure = fig.id; showPlots(plots); }, () => execute(`close(${fig.id})`))));
      layout();
      draw();
    }
    function showVariables() {
      openVars = openVars.filter(name => vars.some(item => item.name === name));
      if (!openVars.includes(currentVar)) currentVar = openVars.at(-1) ?? null;
      byId("var-tabs").replaceChildren(...openVars.map(name => tab(name, name === currentVar,
        () => openVariable(name), () => { openVars = openVars.filter(other => other !== name); showVariables(); })));
      byId("value").textContent = vars.find(item => item.name === currentVar)?.display ?? "";
      layout();
    }
    function openVariable(name) {
      if (!openVars.includes(name)) openVars.push(name);
      currentVar = name;
      showVariables();
    }
    function showSelection() {
      panel.querySelector("[data-nl-selection]").textContent = selected.join(", ") || "No Variable Selected";
      refresh();
    }
    function showWorkspace(next) {
      vars = next;
      selected = selected.filter(name => vars.some(item => item.name === name));
      byId("vars").replaceChildren(...vars.map(variable => {
        const size = variable.size.replace(/ /g, "");
        const [rows, columns] = size.split(/\D/).map(Number), parts = variable.value.trim().split(/\s+/);
        // Short vectors show their elements, as in MATLAB.
        const vector = variable.class === "double" && (rows === 1 || columns === 1) && rows * columns > 1 && rows * columns <= 10
          && parts.length === rows * columns && parts.every(part => Number.isFinite(Number(part)));
        const long = variable.value.includes("\n") || variable.value.length > 24;
        const row = el("tr"), name = el("td"), open = button(undefined, "nl-row");
        open.append(icon("grid"), variable.name);
        open.setAttribute("aria-pressed", String(selected.includes(variable.name)));
        name.append(open);
        row.append(name, el("td", vector ? `[${parts.map(Number).join(rows === 1 ? "," : ";")}]` : long ? `${size} ${variable.class}` : variable.value), el("td", size), el("td", variable.class));
        opens(open, () => openVariable(variable.name), event => {
          const on = selected.includes(variable.name);
          selected = event.ctrlKey || event.metaKey ? on ? selected.filter(item => item !== variable.name) : [...selected, variable.name] : [variable.name];
          [...byId("vars").rows].forEach((other, i) => other.querySelector("button").setAttribute("aria-pressed", String(selected.includes(vars[i].name))));
          showSelection();
        });
        open.onkeydown = event => { if (event.key === "Delete") command("clear " + variable.name); };
        return row;
      }));
      showSelection();
      showVariables();
    }
    function refresh() {
      const running = busy();
      for (const node of panel.querySelectorAll("[data-nl]")) {
        const name = node.dataset.nl;
        node.disabled = name === "stop" ? !running
          : name.startsWith("plot:") ? running || !selected.length
          : ["run", "runTime", "runSection", "runAdvance", "runToEnd", "newVariable", "clearWorkspace"].includes(name) && running;
      }
    }
    function state(next, text) {
      phase = next;
      status.textContent = text;
      progress.hidden = next !== "loading";
      prompt.readOnly = next === "running";
      panel.classList.toggle("nl-busy", next === "running");
      refresh();
    }
    function resetPrompt() {
      prompt.value = inputRequest.draft;
      inputRequest = undefined;
      marker.textContent = ">>";
      prompt.setAttribute("aria-label", "Command");
    }
    function startRunTimer() {
      deadline = performance.now() + remaining;
      timer = setTimeout(() => shutdown("Time limit reached. The workspace was cleared."), remaining);
    }
    function shutdown(text) {
      clearTimeout(timer);
      if (inputRequest) { append("\n"); resetPrompt(); }
      worker?.terminate(); worker = null; pending = null;
      showWorkspace([]); showPlots([]);
      state("idle", text);
    }
    function start() {
      if (worker) return;
      state("loading", "Loading … (0.7 MB, first time only)");
      const current = new Worker("scripts/numlab-worker.js");
      worker = current;
      timer = setTimeout(() => shutdown("Numeric engine load timed out. Run again to retry."), 30000);
      current.onmessage = ({ data }) => {
        if (current !== worker) return;
        clearTimeout(timer);
        if (data.type === "ready") {
          state("ready", "Ready");
          if (pending) { const next = pending; pending = null; execute(...next); }
        } else if (data.type === "load-error") shutdown(data.message);
        else if (data.type === "input-request") {
          remaining = Math.max(0, deadline - performance.now());
          append(data.out + data.prompt);
          inputRequest = { id: data.id, draft: prompt.value };
          prompt.value = "";
          prompt.setAttribute("aria-label", data.prompt.trim() || "Script input");
          marker.textContent = "";
          state("input", "Waiting for input");
          prompt.focus();
        } else if (data.type === "result") {
          append(data.out + (data.err ? data.err + "\n" : ""));
          if (started) append(`Elapsed time is ${((performance.now() - started) / 1000).toFixed(6)} seconds.\n`);
          showWorkspace(data.vars); showPlots(data.plots);
          state("ready", data.err ? "Stopped at an error" : "Ready");
        }
      };
      current.onerror = event => shutdown(event.message || "Unable to start Numeric Lab.");
    }
    function execute(source, offset = 0, timed = false) {
      if (!source.trim() || phase === "running" || phase === "input") return;
      if (!worker || phase === "loading") { pending = [source, offset, timed]; start(); return; }
      started = timed ? performance.now() : 0;
      worker.postMessage({ type: "run", code: source, offset });
      state("running", "Busy");
      remaining = Math.min(60, Math.max(1, Number(byId("limit").value) || 10)) * 1000;
      startRunTimer();
    }
    function runDoc(timed) {
      if (!doc || busy()) return;
      if (doc.name !== null && dirty(doc)) saveFile(doc);
      append(">> " + title(doc).replace(/\.m$/i, "") + "\n");
      execute(doc.code.value, 0, timed);
    }
    function runRange(from, to) {
      if (doc && !busy()) execute(doc.code.value.slice(from, to), doc.code.value.slice(0, from).split("\n").length - 1);
    }
    function showHistory() {
      byId("history").replaceChildren(...history.map(text => {
        const row = button(text, "nl-row");
        opens(row, () => command(text));
        return row;
      }));
      byId("history").scrollTop = byId("history").scrollHeight;
    }
    function command(text) {
      if (busy()) return;
      append(">> " + text + "\n");
      history.push(text);
      if (history.length > 100) history.shift();
      historyIndex = history.length;
      showHistory();
      // A saved script runs by name, unless a variable has that name.
      const name = text.trim();
      const script = !vars.some(item => item.name === name) && library()?.scripts.find(file => file.name.replace(/\.m$/i, "") === name);
      execute(script ? script.code : text);
    }
    prompt.addEventListener("keydown", event => {
      if (phase === "input") {
        if (event.key === "Enter") {
          event.preventDefault();
          const answer = prompt.value, id = inputRequest.id;
          append(answer + "\n");
          resetPrompt();
          worker.postMessage({ type: "input-response", id, answer });
          state("running", "Busy");
          startRunTimer();
        }
        return;
      }
      if (event.key === "Enter" && !event.ctrlKey && prompt.value.trim() && !busy()) {
        event.preventDefault();
        const text = prompt.value;
        prompt.value = "";
        command(text);
      } else if (!event.ctrlKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
        // Up and Down recall only commands that start with what was typed.
        event.preventDefault();
        if (historyIndex === history.length) typed = prompt.value;
        const step = event.key === "ArrowUp" ? -1 : 1;
        let at = historyIndex + step;
        while (at >= 0 && at < history.length && !history[at].startsWith(typed)) at += step;
        if (at < 0) return;
        historyIndex = Math.min(at, history.length);
        prompt.value = history[historyIndex] ?? typed;
      } else if (event.key === "Escape") { prompt.value = ""; historyIndex = history.length; }
    });
    prompt.addEventListener("input", () => { historyIndex = history.length; });
    consoleBox.addEventListener("click", event => { if (event.target !== prompt && !String(getSelection())) prompt.focus(); });

    /* Layout */
    const panes = { files: true, workspace: true, history: false, command: true };
    const names = { files: "Files", workspace: "Workspace", history: "Command History", command: "Command Window" };
    function layout() {
      pane("editor").hidden = !docs.length;
      pane("figures").hidden = !plots.length;
      pane("variables").hidden = !openVars.length;
      const documents = byId("documents"), empty = !docs.length && !plots.length && !openVars.length;
      documents.hidden = empty;
      // As in MATLAB, the Editor tab is there only while a file is open.
      const editorTab = byId("strip-tabs").querySelector('[data-nl-strip="Editor"]');
      editorTab.hidden = !docs.length;
      if (editorTab.hidden && editorTab.getAttribute("aria-selected") === "true") showStrip("Home");
      for (const name in panes) pane(name).hidden = !panes[name];
      for (const node of panel.querySelectorAll("[data-nl-toggle]")) node.setAttribute("aria-pressed", String(panes[node.dataset.nlToggle]));
      const left = panes.files || panes.workspace || panes.history;
      byId("left").hidden = !left;
      panel.querySelector('[data-nl-grip="left"]').hidden = !left;
      panel.querySelector('[data-nl-grip="command"]').hidden = empty || !panes.command;
      panel.classList.toggle("nl-command-only", empty);
    }
    const toggle = name => { panes[name] = !panes[name]; layout(); draw(); };
    for (const [name, image] of [["files", "files"], ["workspace", "grid"], ["history", "history"], ["command", "command"]]) {
      const node = button(undefined, "", () => toggle(name));
      node.append(icon(image));
      node.dataset.nlToggle = name;
      node.title = names[name];
      node.setAttribute("aria-label", names[name]);
      byId(name === "command" ? "bottom" : "side").append(node);
    }
    for (const grip of panel.querySelectorAll("[data-nl-grip]")) {
      const side = grip.dataset.nlGrip === "left";
      const target = side ? byId("left") : pane("command");
      const resize = size => {
        const limit = side ? panel.clientWidth * .6 : target.parentElement.clientHeight - 120;
        target.style.flexBasis = Math.max(side ? 140 : 80, Math.min(limit, size)) + "px";
        draw();
      };
      const now = () => side ? target.offsetWidth : target.offsetHeight;
      grip.onpointerdown = event => {
        event.preventDefault();
        grip.setPointerCapture(event.pointerId);
        const from = side ? event.clientX : event.clientY, size = now();
        grip.onpointermove = move => resize(size + (side ? move.clientX - from : from - move.clientY));
        grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; };
      };
      grip.onkeydown = event => {
        const step = side ? { ArrowLeft: -20, ArrowRight: 20 }[event.key] : { ArrowUp: 20, ArrowDown: -20 }[event.key];
        if (step) { event.preventDefault(); event.stopPropagation(); resize(now() + step); }
      };
    }

    /* Actions */
    const showStrip = name => {
      for (const node of byId("strip-tabs").children) {
        const on = node.dataset.nlStrip === name;
        node.setAttribute("aria-selected", String(on));
        node.tabIndex = on ? 0 : -1;
      }
      for (const node of byId("strip").children) node.hidden = node.dataset.nlStrip !== name;
    };
    const openItems = () => [["From this computer", () => actions.importFile()],
      ...(library()?.scripts ?? []).map(file => [fileName(file.name), () => openFile(file.name)])];
    const examplesItems = () => Object.entries(examples).map(([label, item]) => [label, () => openDraft(item.code)]);
    const section = () => sectionAt(doc.code.value, doc.code.selectionStart);
    const actions = {
      new: () => openDraft(""),
      openMenu: anchor => menu(anchor, openItems()),
      save: () => saveFile(),
      saveMenu: anchor => menu(anchor, [["Save", () => saveFile()], ["Save As", () => saveFile(doc, true)], ["Export .m File", () => exportFile()]]),
      closeFile: () => closeFile(),
      importFile: () => byId("import").click(),
      exportFile: () => exportFile(),
      findFiles() {
        const box = byId("find-files");
        if (!panes.files) toggle("files");
        box.hidden = !box.hidden;
        if (box.hidden) { box.value = ""; showFiles(); } else box.focus();
      },
      newVariable() {
        const name = window.prompt("New variable name", "unnamed")?.trim();
        if (!name) return;
        if (/^[A-Za-z]\w*$/.test(name) && !keywords.test(name)) command(name + " = 0;");
        else say("Start the name with a letter. Use letters, digits and underscores.");
      },
      openVariable: anchor => menu(anchor, vars.length ? vars.map(item => [item.name, () => openVariable(item.name)]) : [["No variables"]]),
      clearWorkspace: anchor => menu(anchor, [["All Variables", () => command("clear")],
        ...vars.map(item => [item.name, () => command("clear " + item.name)])]),
      examples: anchor => menu(anchor, examplesItems()),
      runTime: () => runDoc(true),
      clearCommands: anchor => menu(anchor, [["Command Window", () => { log.textContent = ""; }],
        ["Command History", () => { history.length = historyIndex = 0; showHistory(); }]]),
      layout: anchor => menu(anchor, [
        ["Two Column (Default)", () => {
          Object.assign(panes, { files: true, workspace: true, history: false, command: true });
          byId("left").style.flexBasis = pane("command").style.flexBasis = "";
          layout(); draw();
        }],
        ["Show"], ...Object.keys(panes).map(name => [names[name], () => toggle(name), panes[name]])]),
      settings: () => byId("settings").showModal(),
      help: () => byId("help").showModal(),
      goTo() {
        const line = doc && parseInt(window.prompt("Go to line", ""), 10);
        if (line > 0) { doc.edit.jump(line); position(); }
      },
      find() {
        if (!doc) return;
        const picked = doc.code.value.slice(doc.code.selectionStart, doc.code.selectionEnd);
        finder.hidden = false;
        if (picked && !picked.includes("\n")) findBox.value = picked;
        findBox.select();
      },
      findNext: () => find(1),
      findPrevious: () => find(-1),
      comment: () => mapLines(line => "% " + line),
      uncomment: () => mapLines(line => line.replace(/^(\s*)% ?/, "$1")),
      indent: () => mapLines(line => line && "    " + line),
      outdent: () => mapLines(line => line.replace(/^(?: {1,4}|\t)/, "")),
      duplicate() {
        if (!doc) return;
        const { value, selectionStart } = doc.code;
        const from = value.lastIndexOf("\n", selectionStart - 1) + 1, next = value.indexOf("\n", selectionStart), to = next < 0 ? value.length : next;
        insert(to, to, "\n" + value.slice(from, to));
      },
      evaluate() {
        const { value, selectionStart, selectionEnd } = doc.code;
        if (selectionStart === selectionEnd || busy()) return;
        append(">> " + value.slice(selectionStart, selectionEnd).trimEnd() + "\n");
        runRange(selectionStart, selectionEnd);
      },
      sectionBreak() {
        if (!doc) return;
        const at = doc.code.value.lastIndexOf("\n", doc.code.selectionStart - 1) + 1;
        insert(at, at, "%% \n");
        doc.code.setSelectionRange(at + 3, at + 3);
      },
      runSection() { if (doc) { const { start, end } = section(); runRange(start, end); } },
      runAdvance() { if (doc && !busy()) { actions.runSection(); actions.nextSection(); } },
      runToEnd() { if (doc) runRange(section().start, doc.code.value.length); },
      previousSection() { const { start, starts } = section(); jump(starts.findLast(at => at < start) ?? 0); },
      nextSection() { const { end } = section(); if (end < doc.code.value.length) jump(end); },
      run: () => runDoc(false),
      stop: () => { if (busy()) shutdown("Stopped. The workspace was cleared."); },
      search: () => byId("search").focus(),
      undo: () => { doc?.code.focus(); document.execCommand("undo"); },
      redo: () => { doc?.code.focus(); document.execCommand("redo"); },
      png() {
        if (!plots.some(fig => fig.id === currentFigure)) return;
        draw();
        download("figure-" + currentFigure + ".png", canvas.toDataURL("image/png"));
      }
    };
    for (const kind of ["plot", "stem", "bar", "semilogx", "semilogy", "loglog"])
      actions["plot:" + kind] = () => command((panel.querySelector("[data-nl-new-figure]").checked ? "figure; " : "") + `${kind}(${selected.slice(0, 2).join(", ")})`);

    const keysFor = name => shortcuts.filter(([, action]) => action === name).map(([keys]) => keys.replace("Arrow", "").replace("+ ", "+Space")).join(", ");
    function actionButton([name, label, image, opensMenu], className) {
      const node = button(undefined, className, () => actions[name](node));
      node.append(icon(image), el("span", label));
      node.dataset.nl = name;
      const keys = keysFor(name);
      node.title = label + (keys ? ` (${keys})` : "") + (name === "stop" ? ". Clears the workspace." : "");
      if (opensMenu) node.setAttribute("aria-haspopup", "menu");
      if (name === "examples") node.setAttribute("data-code-examples", "");
      return node;
    }
    for (const [name, sections] of Object.entries(strips)) {
      const head = button(name, "", () => showStrip(name));
      head.setAttribute("role", "tab");
      head.setAttribute("aria-controls", "num-strip");
      head.dataset.nlStrip = name;
      byId("strip-tabs").append(head);
      const strip = el("div", undefined, "nl-strip-page");
      strip.dataset.nlStrip = name;
      for (const [label, ...columns] of sections) {
        const group = el("div", undefined, "nl-section"), body = el("div", undefined, "nl-section-body");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", label);
        for (const column of columns) {
          if (!column.length) continue;
          const node = el("div", undefined, "nl-column");
          node.append(...column.map(item => actionButton(item, column.length === 1 ? "nl-big" : "nl-small")));
          body.append(node);
        }
        if (label === "Selection") {
          const node = el("div", undefined, "nl-selection");
          node.dataset.nlSelection = "";
          body.append(node);
        }
        if (label === "Options") {
          const node = el("div");
          for (const text of ["Reuse Figure", "New Figure"]) {
            const choice = el("label"), box = el("input");
            Object.assign(box, { type: "radio", name: "num-figure-target", checked: text === "Reuse Figure" });
            if (text === "New Figure") box.dataset.nlNewFigure = "";
            choice.append(box, " " + text);
            node.append(choice);
          }
          body.append(node);
        }
        if (name === "Plots" && label === "Plots") body.classList.add("nl-gallery");
        if (name === "Editor" && label === "Code") body.classList.add("nl-icons-only");
        group.append(body, el("div", label, "nl-section-name"));
        strip.append(group);
      }
      byId("strip").append(strip);
    }
    byId("strip-tabs").onkeydown = event => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      const all = [...byId("strip-tabs").children].filter(node => !node.hidden), next = all[(all.indexOf(event.target) + step + all.length) % all.length];
      showStrip(next.dataset.nlStrip);
      next.focus();
    };
    for (const [name, label] of [["save", "Save"], ["undo", "Undo"], ["redo", "Redo"], ["help", "Help"]]) {
      const node = actionButton([name, label, name]);
      node.lastChild.remove();
      node.setAttribute("aria-label", label);
      if (name === "undo" || name === "redo") node.onpointerdown = event => event.preventDefault();
      byId("quick").append(node);
    }
    const paneMenus = {
      files: () => [["New Script", actions.new], ...fileChoice === null ? [] : [[fileName(fileChoice)], ...fileActions(fileChoice)]],
      workspace: () => [["New Variable", actions.newVariable], ...selected.map(name => ["Open " + name, () => openVariable(name)]),
        ...selected.map(name => ["Clear " + name, () => command("clear " + name)]), ["Clear Workspace", () => command("clear")]],
      history: () => [["Clear Command History", () => { history.length = historyIndex = 0; showHistory(); }]],
      editor: () => [["Save", () => saveFile()], ["Save As", () => saveFile(doc, true)],
        ...doc?.name == null ? [] : [["Rename", () => renameFile(doc.name)], ["Delete", () => deleteFile(doc.name)]],
        ["Export .m File", () => exportFile()], ["Close", () => closeFile()]],
      figures: () => [["Export PNG", actions.png], ["Close All Figures", () => execute("close all")]],
      variables: () => [["Close All Variables", () => { openVars = []; showVariables(); }]],
      command: () => [["Clear Command Window", () => { log.textContent = ""; }]]
    };
    for (const [name, items] of Object.entries(paneMenus)) {
      const node = button("⋮", "nl-more", () => menu(node, [...items(), ...name in panes ? [["Hide Panel", () => toggle(name)]] : []]));
      node.setAttribute("aria-label", pane(name).querySelector("h3").textContent + " actions");
      node.setAttribute("aria-haspopup", "menu");
      pane(name).querySelector(".nl-title").append(node);
      if (!["files", "workspace", "history"].includes(name)) continue;
      const heading = pane(name).querySelector("h3");
      const fold = button("▾", "nl-fold", () => {
        const closed = pane(name).classList.toggle("nl-folded");
        fold.textContent = closed ? "▸" : "▾";
        fold.setAttribute("aria-expanded", String(!closed));
      });
      fold.setAttribute("aria-label", "Collapse " + heading.textContent);
      fold.setAttribute("aria-expanded", "true");
      heading.before(fold);
    }
    const search = byId("search");
    const matches = () => {
      const query = search.value.trim().toLowerCase(), seen = new Set();
      if (!query) return [];
      return [...byId("strip").querySelectorAll("[data-nl]")].filter(node => {
        const label = node.textContent;
        return !node.disabled && (docs.length || node.closest("[data-nl-strip]").dataset.nlStrip !== "Editor") && label.toLowerCase().includes(query) && !seen.has(label) && seen.add(label);
      }).map(node => [node.textContent, () => {
        search.value = "";
        showStrip(node.closest("[data-nl-strip]").dataset.nlStrip);
        node.click();
      }]);
    };
    search.oninput = () => menu(search, matches(), false);
    search.onkeydown = event => {
      if (event.key === "Escape") { search.value = ""; closeMenu(); }
      else if (event.key === "ArrowDown" && shown) { event.preventDefault(); shown.box.querySelector("button").focus(); }
      else if (event.key === "Enter") { const first = matches()[0]; closeMenu(); first?.[1](); }
    };
    byId("shortcuts").append(...shortcuts.filter(([, , text]) => text).flatMap(([keys, , text]) =>
      [el("dt", keys.replace("Arrow", "").replace("+ ", "+Space")), el("dd", text)]));
    for (const node of panel.querySelectorAll("[data-nl-close]")) node.onclick = () => node.closest("dialog").close();
    for (const node of panel.querySelectorAll("[data-nl-icon]")) node.append(icon(node.dataset.nlIcon));
    byId("docs").addEventListener("focusin", () => showStrip("Editor"));
    panel.addEventListener("keydown", event => {
      const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
      const chord = (event.ctrlKey || event.metaKey ? "Ctrl+" : "") + (event.altKey ? "Alt+" : "") + (event.shiftKey ? "Shift+" : "") + key;
      const name = shortcuts.find(([keys]) => keys === chord)?.[1];
      if (!name || panel.querySelector("dialog[open]") || editorOnly.has(name) && event.target !== doc?.code) return;
      event.preventDefault();
      event.stopPropagation();
      actions[name]();
    });

    new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-theme-palette"] });
    new ResizeObserver(draw).observe(canvas.parentElement);
    showHistory();
    showWorkspace([]);
    showFiles();
    const last = library()?.scripts.find(file => file.name === library().lastOpen);
    activate(createDoc(last?.name ?? null, last?.code ?? ""));
    state("idle", "");
    window.NumericCodeLab.open = () => { if (!readyView) { readyView = true; start(); } doc?.edit.sync(); draw(); };
  }
  window.NumericCodeLab = { open() {}, highlight, sectionAt };
  document.addEventListener("DOMContentLoaded", init);
})();
