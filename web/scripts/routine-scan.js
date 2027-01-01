(function () {
  "use strict";

  var core = window.PlannerBlood;
  var view = window.PlannerView;
  function rsAsk(part, data) { return view.ask("routineScan", Object.assign({ part: part }, data)); }
  function rsMsg(key, data) { return rsAsk("message", Object.assign({ key: key }, data)); }

  function detectGridGeometry(canvas) {
    var w = canvas.width;
    var h = canvas.height;
    var px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    return core.read(core.scan_grid, px, w, h);
  }

  // Estimate the local paper colour before padding. A dark header or cell
  // can have the opposite polarity from the rest of the timetable.
  function prepareOcr(ctx, image, x, y, w, h) {
    var sample = document.createElement("canvas");
    sample.width = sample.height = 12;
    var probe = sample.getContext("2d", { willReadFrequently: true });
    probe.drawImage(image, x, y, w, h, 0, 0, 12, 12);
    var pixels = probe.getImageData(0, 0, 12, 12).data;
    var dark = 0;
    for (var i = 0; i < pixels.length; i += 4) {
      if (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2] < 512) dark++;
    }
    if (dark > 72) ctx.filter = "invert(100%) grayscale(100%) contrast(160%)";
  }

  function renderUpscaledFullPng(imgEl, scale) {
    var c = document.createElement("canvas");
    c.width = Math.round(imgEl.naturalWidth * scale);
    c.height = Math.round(imgEl.naturalHeight * scale);
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    prepareOcr(ctx, imgEl, 0, 0, imgEl.naturalWidth, imgEl.naturalHeight);
    ctx.drawImage(imgEl, 0, 0, c.width, c.height);
    return c.toDataURL("image/png").split(",")[1];
  }

  function renderCellCropPng(srcCanvas, rect, scale, pad, inset) {
    var insetX = Math.min(inset || 1, Math.floor(rect.w * 0.08));
    var insetY = Math.min(inset || 1, Math.floor(rect.h * 0.08));
    var sx = Math.max(0, rect.x + insetX);
    var sy = Math.max(0, rect.y + insetY);
    var sw = Math.max(1, rect.w - insetX * 2);
    var sh = Math.max(1, rect.h - insetY * 2);
    var c = document.createElement("canvas");
    c.width = Math.round(sw * scale + pad * 2);
    c.height = Math.round(sh * scale + pad * 2);
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    prepareOcr(ctx, srcCanvas, sx, sy, sw, sh);
    ctx.drawImage(srcCanvas, sx, sy, sw, sh, pad, pad, Math.round(sw * scale), Math.round(sh * scale));
    return c.toDataURL("image/png").split(",")[1];
  }

  function loadImageFromFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (ev) {
        var img = new Image();
        img.onload = function () { resolve({ img: img, dataUrl: ev.target.result }); };
        img.onerror = function () { reject(new Error(rsMsg("decodeError"))); };
        img.src = ev.target.result;
      };
      reader.onerror = function () { reject(new Error(rsMsg("readError"))); };
      reader.readAsDataURL(file);
    });
  }

  async function runOcrBackend(batchItems) {
    var invoke = window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;
    if (!invoke) {
      throw new Error(rsMsg("noOcr"));
    }
    var jsonStr = await invoke("ocr_routine_images", { items: batchItems });
    var parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) parsed = parsed ? [parsed] : [];
    var byId = {};
    parsed.forEach(function (r) { byId[r.id] = r; });
    return byId;
  }

  function parseFromOcrBatch(grid, ocrById, knownCourses) {
    var crops = Object.keys(ocrById).map(function (id) {
      var r = ocrById[id];
      return {
        id: id, width: r.width || 0, height: r.height || 0,
        words: (r.words || []).map(function (w) { return { text: String(w.text || ""), x: w.x, y: w.y, w: w.w, h: w.h }; })
      };
    });
    var result = core.records(core.read_scan, { grid: grid, crops: crops, courses: knownCourses.map(function (c) { return c.code; }) });
    if (!result) throw new Error(rsMsg("noText"));
    return result;
  }

  async function scanRoutineImageFile(file, knownCourses) {
    var loaded = await loadImageFromFile(file);
    var img = loaded.img;
    var srcCanvas = document.createElement("canvas");
    srcCanvas.width = img.naturalWidth;
    srcCanvas.height = img.naturalHeight;
    srcCanvas.getContext("2d").drawImage(img, 0, 0);

    var grid = detectGridGeometry(srcCanvas);
    if (!grid) {
      throw new Error(rsMsg("noGrid"));
    }

    var batch = [];
    batch.push(["full", renderUpscaledFullPng(img, 2)]);

    // Day row crops (helps read short 2-char day headers cleanly)
    for (var r = 0; r < grid.numDayRows; r++) {
      var dayRect = {
        x: grid.colBounds[0],
        y: grid.rowBounds[r + 1],
        w: grid.colBounds[1] - grid.colBounds[0],
        h: grid.rowBounds[r + 2] - grid.rowBounds[r + 1]
      };
      batch.push(["day_" + r, renderCellCropPng(srcCanvas, dayRect, 3, 24, 3)]);
    }

    // Occupied sub-cell crops (3x scale + white border pad)
    for (var i = 0; i < grid.cells.length && batch.length < 78; i++) {
      batch.push([grid.cells[i].id, renderCellCropPng(srcCanvas, grid.cells[i], 3, 20)]);
    }

    for (var k = 0; k < grid.numPeriods && batch.length < 78; k++) {
      var header = { x: grid.colBounds[k + 1], y: grid.hdrTop,
        w: grid.colBounds[k + 2] - grid.colBounds[k + 1], h: grid.hdrBot - grid.hdrTop };
      batch.push(["header_" + k, renderCellCropPng(srcCanvas, header, 4, 20, 3)]);
    }

    // Wide labs use small subgroup labels in the lower left.
    for (var cell of grid.cells) {
      if (batch.length >= 78) break;
      if (cell.colEnd <= cell.colStart) continue;
      // Short labels can disappear in Windows OCR. Try two wider aspect ratios.
      var h = Math.floor(cell.h / 2) - 1;
      var w = Math.floor(cell.w / 4) - 4;
      if (h <= 2 || w <= 0) continue;
      var staff = { x: cell.x + Math.floor(cell.w / 2), y: cell.y + Math.floor(cell.h * 0.73),
        w: Math.floor(cell.w / 2), h: cell.h - Math.floor(cell.h * 0.73) };
      batch.push(["staff_" + cell.id, renderCellCropPng(srcCanvas, staff, 4, 16)]);
      for (var stretch of [1.5, 1.8]) {
        if (batch.length >= 78) break;
        var tile = document.createElement("canvas");
        tile.width = (w + 15) * 2 * stretch;
        tile.height = (h + 20) * 2;
        var ctx = tile.getContext("2d");
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, tile.width, tile.height);
        var x = cell.x + 3, y = cell.y + cell.h - h;
        prepareOcr(ctx, srcCanvas, x, y, w, h - 2);
        ctx.drawImage(srcCanvas, x, y, w, h - 2, 20, 20, w * 2 * stretch, (h - 2) * 2);
        batch.push([(stretch === 1.5 ? "group_" : "wide_") + cell.id, tile.toDataURL("image/png").split(",")[1]]);
      }
    }
    var ocrById = await runOcrBackend(batch);
    var parsed = parseFromOcrBatch(grid, ocrById, knownCourses);
    parsed.previewDataUrl = loaded.dataUrl;
    return parsed;
  }

  var currentScanResult = null;
  var activeGroupFilter = ""; // empty until the student picks a lab group
  var includeConsultations = false;

  function setScanStatus(msg, isErr, details) {
    var el = document.getElementById("scan-status");
    if (!el) return;
    el.textContent = msg || "";
    el.className = isErr ? "scan-status error" : "scan-status";
    if (!details) return;
    // Only the reader's error and phone details, never planner data, so a failure can be reported.
    var box = document.createElement("details");
    var summary = document.createElement("summary");
    summary.textContent = "Details";
    var pre = document.createElement("pre");
    pre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;font-size:.8rem;";
    pre.textContent = details;
    var copy = document.createElement("button");
    copy.type = "button";
    copy.className = "scan-paste-btn";
    copy.textContent = "Copy details";
    copy.addEventListener("click", function () {
      navigator.clipboard.writeText(details).then(function () { copy.textContent = "Copied"; },
        function () { copy.textContent = "Could not copy"; });
    });
    box.append(summary, pre, copy);
    el.append(box);
  }

  function applyFiltersToEntries() {
    if (!currentScanResult) return;
    currentScanResult.entries.forEach(function (e) {
      // "C2/C1": C2 has the lab in the first week, C1 in the second, and so on.
      var turns = (e.subgroup || "").split("/");
      e.weeks = turns.length === 2 ? turns.indexOf(activeGroupFilter) + 1 : 0;
      if (e.isConsultation && !includeConsultations) {
        e.checked = false;
        return;
      }
      if (!e.subgroup) {
        e.checked = !e.isConsultation || includeConsultations;
      } else {
        var parts = e.subgroup.split("/");
        e.checked = parts.indexOf(activeGroupFilter) !== -1;
      }
    });
  }

  function updateApplyButtonLabel() {
    var btn = document.getElementById("scan-apply-btn");
    if (!btn || !currentScanResult) return;
    var count = currentScanResult.entries.filter(function (e) { return e.checked; }).length;
    var state = rsAsk("apply", { count: count, groups: currentScanResult.groups, activeGroup: activeGroupFilter });
    btn.textContent = state.text;
    btn.disabled = state.disabled;
  }

  function renderScanReview() {
    var card = document.getElementById("scan-review-card");
    if (!card) return;
    if (!currentScanResult) {
      card.style.display = "none";
      return;
    }
    card.style.display = "block";

    var thumb = document.getElementById("scan-thumb");
    if (thumb && currentScanResult.previewDataUrl) {
      thumb.src = currentScanResult.previewDataUrl;
    }

    var hook = window.__BSD_ROUTINE_HOOK__;
    var courses = hook ? hook.getActiveCourses() : [];
    var detected = currentScanResult.detectedSemester || "";
    var drawn = rsAsk("review", {
      entries: currentScanResult.entries,
      courses: courses,
      groups: currentScanResult.groups,
      activeGroup: activeGroupFilter,
      includeConsultations: includeConsultations,
      periodCount: currentScanResult.periodCount,
      dayRowCount: currentScanResult.dayRowCount,
      detectedSemester: detected,
      detectedLabel: detected && hook ? hook.getSemesterLabel(detected) : "",
      activeSemester: hook ? hook.getActiveSemester() : ""
    });

    var summary = document.getElementById("scan-summary");
    if (summary) summary.textContent = drawn.summary;

    var semWrap = document.getElementById("scan-sem-switch");
    if (semWrap) {
      view.draw(semWrap, drawn.semSwitch, function (action) {
        if (action[0] === "switchSem" && hook) {
          hook.switchSemester(action[1]);
          renderScanReview();
        }
      });
    }

    var toolbar = document.getElementById("scan-toolbar");
    if (toolbar) {
      view.draw(toolbar, drawn.toolbar, function (action, ev) {
        if (action[0] === "group") {
          activeGroupFilter = action[1];
          applyFiltersToEntries();
          renderScanReview();
        } else if (action[0] === "consultations") {
          includeConsultations = ev.target.checked;
          applyFiltersToEntries();
          renderScanReview();
        }
      });
    }

    var tbody = document.getElementById("scan-tbody");
    if (tbody) {
      view.draw(tbody, drawn.rows, function (action, ev) {
        var entry = currentScanResult.entries[Number(action[1])];
        if (!entry) return;
        var op = action[0];
        if (op === "check") {
          entry.checked = ev.target.checked;
          updateApplyButtonLabel();
        } else if (op === "course") {
          entry.course = ev.target.value;
        } else if (op === "day") {
          entry.day = parseInt(ev.target.value, 10);
        } else if (op === "start") {
          entry.start = ev.target.value;
        } else if (op === "end") {
          entry.end = ev.target.value;
        } else if (op === "place") {
          entry.place = ev.target.value;
        } else if (op === "teacher") {
          entry.teacher = ev.target.value.trim();
        }
      });
    }

    var applyBtn = document.getElementById("scan-apply-btn");
    if (applyBtn) {
      applyBtn.textContent = drawn.applyText;
      applyBtn.disabled = drawn.applyDisabled;
    }
  }

  async function handleRoutineImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      setScanStatus(rsMsg("invalidFile"), true);
      return;
    }
    setScanStatus(rsMsg("scanning"), false);
    try {
      var hook = window.__BSD_ROUTINE_HOOK__;
      var known = hook ? hook.getActiveCourses() : [];
      var result = await scanRoutineImageFile(file, known);
      currentScanResult = result;
      activeGroupFilter = "";
      includeConsultations = false;
      applyFiltersToEntries();
      renderScanReview();
      document.getElementById("scan-review-card").scrollIntoView({ block: "start" });
      setScanStatus(rsMsg("scanComplete"), false);
    } catch (err) {
      setScanStatus(err && err.message ? err.message : String(err), true, err && err.details);
    }
  }

  function extractClipboardImage(clipboardData) {
    if (!clipboardData) return null;
    if (clipboardData.items) {
      for (var i = 0; i < clipboardData.items.length; i++) {
        var it = clipboardData.items[i];
        if (it.kind === "file" && it.type && it.type.indexOf("image/") === 0) {
          var f = it.getAsFile();
          if (f) return f;
        }
      }
    }
    if (clipboardData.files) {
      for (var j = 0; j < clipboardData.files.length; j++) {
        if (clipboardData.files[j].type && clipboardData.files[j].type.indexOf("image/") === 0) {
          return clipboardData.files[j];
        }
      }
    }
    return null;
  }

  async function readClipboardImageButton() {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
      setScanStatus(rsMsg("noClipboard"), false);
      return;
    }
    try {
      var clipItems = await navigator.clipboard.read();
      for (var i = 0; i < clipItems.length; i++) {
        var types = clipItems[i].types || [];
        for (var j = 0; j < types.length; j++) {
          if (types[j].indexOf("image/") === 0) {
            var blob = await clipItems[i].getType(types[j]);
            if (blob) {
              await handleRoutineImageFile(blob);
              return;
            }
          }
        }
      }
      setScanStatus(rsMsg("noImage"), true);
    } catch (err) {
      setScanStatus(rsMsg("pasteHint"), false);
    }
  }

  function initRoutineScannerUI() {
    var input = document.getElementById("routine-image-input");
    var chooseBtn = document.getElementById("scan-choose-btn");
    var pasteBtn = document.getElementById("scan-paste-btn");
    var dropzone = document.getElementById("scan-dropzone");
    var applyBtn = document.getElementById("scan-apply-btn");
    var dismissBtn = document.getElementById("scan-dismiss-btn");
    var replaceChk = document.getElementById("scan-replace-chk");

    if (chooseBtn && input) {
      chooseBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        input.click();
      });
    }
    if (pasteBtn) {
      pasteBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        readClipboardImageButton();
      });
    }
    document.addEventListener("paste", function (ev) {
      var routineView = document.getElementById("view-routine");
      var isRoutineVisible = routineView && routineView.classList.contains("active");
      if (!isRoutineVisible || document.getElementById("routine-week-pane").hidden) return;
      var imgFile = extractClipboardImage(ev.clipboardData);
      if (!imgFile) return;
      ev.preventDefault();
      if (document.getElementById("routine-scan-card").hidden) document.getElementById("routine-picture").click();
      handleRoutineImageFile(imgFile);
    });
    if (dropzone && input) {
      dropzone.addEventListener("click", function (ev) {
        if (ev.target === input) return;
        input.click();
      });
      dropzone.addEventListener("keydown", function (ev) {
        if (ev.target === dropzone && (ev.key === "Enter" || ev.key === " ")) {
          ev.preventDefault();
          input.click();
        }
      });
      dropzone.addEventListener("dragover", function (ev) {
        ev.preventDefault();
        dropzone.classList.add("drag-over");
      });
      dropzone.addEventListener("dragleave", function () {
        dropzone.classList.remove("drag-over");
      });
      dropzone.addEventListener("drop", function (ev) {
        ev.preventDefault();
        dropzone.classList.remove("drag-over");
        if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
          handleRoutineImageFile(ev.dataTransfer.files[0]);
        }
      });
    }
    if (input) {
      input.addEventListener("change", function () {
        if (input.files && input.files.length) {
          handleRoutineImageFile(input.files[0]);
          input.value = "";
        }
      });
    }
    if (applyBtn) {
      applyBtn.addEventListener("click", function () {
        if (!currentScanResult) return;
        var selected = currentScanResult.entries.filter(function (e) { return e.checked; });
        var hook = window.__BSD_ROUTINE_HOOK__;
        if (hook && hook.importBatch) {
          var replace = !!(replaceChk && replaceChk.checked);
          var count = hook.importBatch(selected, replace);
          if (count === null) { setScanStatus(rsMsg("saveFailed"), true); return; }
          currentScanResult = null;
          renderScanReview();
          if (replaceChk) replaceChk.checked = false;
          setScanStatus(rsMsg("added", { count: count }), false);
        }
      });
    }
    if (dismissBtn) {
      dismissBtn.addEventListener("click", function () {
        currentScanResult = null;
        renderScanReview();
        setScanStatus("");
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initRoutineScannerUI);
  } else {
    initRoutineScannerUI();
  }
})();
