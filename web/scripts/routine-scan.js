(function () {
  "use strict";

  var core = window.PlannerBlood;

  function detectGridGeometry(canvas) {
    var w = canvas.width;
    var h = canvas.height;
    var px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    return core.read(core.scan_grid, px, w, h);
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
    ctx.drawImage(imgEl, 0, 0, c.width, c.height);
    return c.toDataURL("image/png").split(",")[1];
  }

  function renderCellCropPng(srcCanvas, rect, scale, pad) {
    var insetX = Math.min(1, Math.floor(rect.w * 0.02));
    var insetY = Math.min(1, Math.floor(rect.h * 0.02));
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
    ctx.drawImage(srcCanvas, sx, sy, sw, sh, pad, pad, Math.round(sw * scale), Math.round(sh * scale));
    return c.toDataURL("image/png").split(",")[1];
  }

  function loadImageFromFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (ev) {
        var img = new Image();
        img.onload = function () { resolve({ img: img, dataUrl: ev.target.result }); };
        img.onerror = function () { reject(new Error("Could not decode the selected image.")); };
        img.src = ev.target.result;
      };
      reader.onerror = function () { reject(new Error("Failed reading image file.")); };
      reader.readAsDataURL(file);
    });
  }

  async function runOcrBackend(batchItems) {
    var invoke = window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;
    if (!invoke) {
      throw new Error("Offline Windows OCR requires running inside the BUET EEE Workspace desktop app.");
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
    if (!result) throw new Error("Could not read the text in this image. Please try another screenshot.");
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
      throw new Error("Could not detect a timetable grid in this image. Please upload a clear routine screenshot.");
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
      batch.push(["day_" + r, renderCellCropPng(srcCanvas, dayRect, 3, 24)]);
    }

    // Occupied sub-cell crops (3x scale + white border pad)
    for (var i = 0; i < grid.cells.length && batch.length < 78; i++) {
      batch.push([grid.cells[i].id, renderCellCropPng(srcCanvas, grid.cells[i], 3, 20)]);
    }

    var ocrById = await runOcrBackend(batch);
    var parsed = parseFromOcrBatch(grid, ocrById, knownCourses);
    parsed.previewDataUrl = loaded.dataUrl;
    return parsed;
  }

  var SCAN_DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var currentScanResult = null;
  var activeGroupFilter = "ALL";
  var includeConsultations = false;

  function setScanStatus(msg, isErr) {
    var el = document.getElementById("scan-status");
    if (!el) return;
    el.textContent = msg || "";
    el.className = isErr ? "scan-status error" : "scan-status";
  }

  function applyFiltersToEntries() {
    if (!currentScanResult) return;
    currentScanResult.entries.forEach(function (e) {
      if (e.isConsultation && !includeConsultations) {
        e.checked = false;
        return;
      }
      if (activeGroupFilter === "ALL") {
        e.checked = !e.isConsultation || includeConsultations;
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
    btn.textContent = "Add Selected (" + count + ") to Routine";
    btn.disabled = count === 0;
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
    var classCount = currentScanResult.entries.filter(function (e) { return !e.isConsultation; }).length;
    var consultCount = currentScanResult.entries.filter(function (e) { return e.isConsultation; }).length;

    var summary = document.getElementById("scan-summary");
    if (summary) {
      var parts = [];
      if (currentScanResult.detectedSemester && hook) {
        parts.push(hook.getSemesterLabel(currentScanResult.detectedSemester));
      }
      parts.push(currentScanResult.periodCount + " periods · " + currentScanResult.dayRowCount + " days");
      parts.push(classCount + " class" + (classCount === 1 ? "" : "es") + " found");
      if (consultCount > 0) {
        parts.push(consultCount + " consultation" + (consultCount === 1 ? "" : "s") + " skipped by default");
      }
      summary.textContent = parts.join(" · ");
    }

    // Semester mismatch quick-switch button
    var semWrap = document.getElementById("scan-sem-switch");
    if (semWrap) {
      semWrap.textContent = "";
      if (
        hook &&
        currentScanResult.detectedSemester &&
        currentScanResult.detectedSemester !== hook.getActiveSemester()
      ) {
        var swBtn = document.createElement("button");
        swBtn.type = "button";
        swBtn.className = "scan-pill";
        swBtn.textContent = "Switch to " + hook.getSemesterLabel(currentScanResult.detectedSemester);
        swBtn.addEventListener("click", function () {
          hook.switchSemester(currentScanResult.detectedSemester);
          renderScanReview();
        });
        semWrap.appendChild(swBtn);
      }
    }

    // Toolbar: subgroup pills + consultations toggle
    var toolbar = document.getElementById("scan-toolbar");
    if (toolbar) {
      toolbar.textContent = "";
      if (currentScanResult.groups.length > 0) {
        var grpLbl = document.createElement("span");
        grpLbl.style.cssText = "font-size:.78rem;font-weight:700;color:var(--ink-gray,#475569);";
        grpLbl.textContent = "Group:";
        toolbar.appendChild(grpLbl);

        ["ALL"].concat(currentScanResult.groups).forEach(function (g) {
          var p = document.createElement("button");
          p.type = "button";
          p.className = "scan-pill" + (activeGroupFilter === g ? " active" : "");
          p.textContent = g === "ALL" ? "All Groups" : g;
          p.addEventListener("click", function () {
            activeGroupFilter = g;
            applyFiltersToEntries();
            renderScanReview();
          });
          toolbar.appendChild(p);
        });
      }

      if (consultCount > 0) {
        var cLbl = document.createElement("label");
        cLbl.className = "scan-toggle";
        var cChk = document.createElement("input");
        cChk.type = "checkbox";
        cChk.checked = includeConsultations;
        cChk.addEventListener("change", function () {
          includeConsultations = cChk.checked;
          applyFiltersToEntries();
          renderScanReview();
        });
        cLbl.appendChild(cChk);
        cLbl.appendChild(document.createTextNode("Include Consultations (" + consultCount + ")"));
        toolbar.appendChild(cLbl);
      }
    }

    // Table rows
    var tbody = document.getElementById("scan-tbody");
    if (tbody) {
      tbody.textContent = "";
      if (!currentScanResult.entries.length) {
        var emptyTr = document.createElement("tr");
        var emptyTd = document.createElement("td");
        emptyTd.colSpan = 6;
        emptyTd.style.cssText = "color:var(--ink-gray,#64748b);padding:12px;";
        emptyTd.textContent = "No class entries could be read from the detected grid.";
        emptyTr.appendChild(emptyTd);
        tbody.appendChild(emptyTr);
      }

      currentScanResult.entries.forEach(function (entry) {
        var tr = document.createElement("tr");
        if (entry.isConsultation) tr.className = "is-consult";

        // Checkbox
        var tdChk = document.createElement("td");
        var chk = document.createElement("input");
        chk.type = "checkbox";
        chk.checked = !!entry.checked;
        chk.addEventListener("change", function () {
          entry.checked = chk.checked;
          updateApplyButtonLabel();
        });
        tdChk.appendChild(chk);
        tr.appendChild(tdChk);

        // Course select
        var tdCourse = document.createElement("td");
        var selCourse = document.createElement("select");
        var hasExact = false;
        courses.forEach(function (c) {
          var opt = document.createElement("option");
          opt.value = c.code;
          opt.textContent = c.code;
          if (c.code === entry.course) {
            opt.selected = true;
            hasExact = true;
          }
          selCourse.appendChild(opt);
        });
        if (!hasExact) {
          var customOpt = document.createElement("option");
          customOpt.value = entry.course;
          customOpt.textContent = entry.course;
          customOpt.selected = true;
          selCourse.insertBefore(customOpt, selCourse.firstChild);
        }
        selCourse.addEventListener("change", function () { entry.course = selCourse.value; });
        tdCourse.appendChild(selCourse);
        tr.appendChild(tdCourse);

        // Day select
        var tdDay = document.createElement("td");
        var selDay = document.createElement("select");
        SCAN_DAY_NAMES.forEach(function (name, idx) {
          var opt = document.createElement("option");
          opt.value = String(idx);
          opt.textContent = name;
          if (idx === entry.day) opt.selected = true;
          selDay.appendChild(opt);
        });
        selDay.addEventListener("change", function () { entry.day = parseInt(selDay.value, 10); });
        tdDay.appendChild(selDay);
        tr.appendChild(tdDay);

        // Start
        var tdStart = document.createElement("td");
        var inpStart = document.createElement("input");
        inpStart.type = "time";
        inpStart.value = entry.start;
        inpStart.addEventListener("change", function () { entry.start = inpStart.value; });
        tdStart.appendChild(inpStart);
        tr.appendChild(tdStart);

        // End
        var tdEnd = document.createElement("td");
        var inpEnd = document.createElement("input");
        inpEnd.type = "time";
        inpEnd.value = entry.end;
        inpEnd.addEventListener("change", function () { entry.end = inpEnd.value; });
        tdEnd.appendChild(inpEnd);
        tr.appendChild(tdEnd);

        // Place
        var tdPlace = document.createElement("td");
        var inpPlace = document.createElement("input");
        inpPlace.type = "text";
        inpPlace.value = entry.place || "";
        inpPlace.addEventListener("input", function () { entry.place = inpPlace.value; });
        tdPlace.appendChild(inpPlace);
        tr.appendChild(tdPlace);

        tbody.appendChild(tr);
      });
    }

    updateApplyButtonLabel();
  }

  async function handleRoutineImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      setScanStatus("Please choose an image file (PNG, JPG, WebP).", true);
      return;
    }
    setScanStatus("Scanning timetable grid & reading classes offline...", false);
    try {
      var hook = window.__BSD_ROUTINE_HOOK__;
      var known = hook ? hook.getActiveCourses() : [];
      var result = await scanRoutineImageFile(file, known);
      currentScanResult = result;
      activeGroupFilter = "ALL";
      includeConsultations = false;
      applyFiltersToEntries();
      renderScanReview();
      setScanStatus("Scan complete. Review detected entries below and click Add Selected.", false);
    } catch (err) {
      setScanStatus(err && err.message ? err.message : String(err), true);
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
      setScanStatus("Clipboard button unavailable here. Press Ctrl+V on the Class routine page to paste.", false);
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
      setScanStatus("No image found in clipboard. Copy or snip an image first, then press Ctrl+V or click Paste Image.", true);
    } catch (err) {
      setScanStatus("Press Ctrl+V on the Class routine page to paste a copied image.", false);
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
      if (!isRoutineVisible) return;
      var imgFile = extractClipboardImage(ev.clipboardData);
      if (!imgFile) return;
      ev.preventDefault();
      handleRoutineImageFile(imgFile);
    });
    if (dropzone && input) {
      dropzone.addEventListener("click", function (ev) {
        if (ev.target === input) return;
        input.click();
      });
      dropzone.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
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
          if (count === null) { setScanStatus("Could not save these classes. Try again.", true); return; }
          currentScanResult = null;
          renderScanReview();
          if (replaceChk) replaceChk.checked = false;
          setScanStatus("Added " + count + " routine entr" + (count === 1 ? "y" : "ies") + " to your timetable.", false);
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
