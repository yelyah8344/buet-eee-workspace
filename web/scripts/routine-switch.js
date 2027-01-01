// Moves a student's saved weekly classes onto the built-in routine for their subsection.
// Pure functions: the app decides when to run them and stores the result. Single-day rows
// (with a "date") are never touched. Rooms and teachers a student typed are kept.
(function (root) {
  "use strict";

  var DAY = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6 };
  var CLOSE = 2; // a match this close (missing plus extra classes) is switched to without asking

  function weekly(rows) {
    return (rows || []).filter(function (row) { return row && !row.date; });
  }

  function semesterOf(section) {
    return section.level.replace("-", "") + section.term.replace("-", "");
  }

  // The weekly classes of one subsection, in the same form the picker produces.
  function expand(section, group) {
    var out = [];
    section.classes.forEach(function (row) {
      var names = (row.subgroup || "").split("/");
      if (row.subgroup && names.indexOf(group) < 0) return;
      if (!(row.day in DAY)) return;
      out.push({
        course: row.course,
        day: DAY[row.day],
        start: row.start,
        end: row.end,
        weeks: names.length !== 2 ? 0 : names[0] === group ? 1 : 2,
        place: row.room || "",
        teacher: row.teachers || ""
      });
    });
    return out;
  }

  function groupsOf(section) {
    var names = [];
    section.classes.forEach(function (row) {
      (row.subgroup || "").split("/").forEach(function (name) {
        if (name && names.indexOf(name) < 0) names.push(name);
      });
    });
    return names.sort();
  }

  // Every subsection of one term, as candidates for a student's routine.
  function candidates(data, semId) {
    var out = [];
    data.sections.forEach(function (section) {
      if (semesterOf(section) !== semId) return;
      groupsOf(section).forEach(function (group) {
        out.push({ section: section.section, group: group, label: section.section + group, rows: expand(section, group) });
      });
    });
    return out;
  }

  // Same class, same time, same week. A course written "A / B" in the built data matches either name.
  function sameClass(built, saved) {
    if (built.day !== saved.day || built.start !== saved.start || built.end !== saved.end) return false;
    if (built.weeks !== (saved.weeks || 0)) return false;
    if (built.course === saved.course) return true;
    return built.course.indexOf("/") >= 0 && built.course.split("/").some(function (name) {
      return name.trim() === saved.course;
    });
  }

  // Pairs built classes with saved classes, as many as possible (maximum one-to-one matching).
  function pair(built, saved) {
    var matchS = saved.map(function () { return -1; });
    var matchB = built.map(function () { return -1; });
    function augment(i, seen) {
      for (var j = 0; j < saved.length; j++) {
        if (seen[j] || !sameClass(built[i], saved[j])) continue;
        seen[j] = true;
        if (matchS[j] < 0 || augment(matchS[j], seen)) { matchS[j] = i; matchB[i] = j; return true; }
      }
      return false;
    }
    built.forEach(function (_, i) { augment(i, []); });
    var pairs = built.map(function (b, i) {
      return { built: b, saved: matchB[i] >= 0 ? saved[matchB[i]] : null };
    });
    var left = saved.filter(function (_, j) { return matchS[j] < 0; });
    return { pairs: pairs, left: left };
  }

  function distance(saved, candidate) {
    var p = pair(candidate.rows, saved);
    var missing = p.pairs.filter(function (x) { return !x.saved; }).length;
    return missing + p.left.length;
  }

  // Decides what to do for one student: {action: "leave" | "switch" | "ask", ...}.
  function decide(savedRows, data, semId) {
    var saved = weekly(savedRows);
    if (!saved.length) return { action: "leave", reason: "empty" };
    var all = candidates(data, semId);
    if (!all.length) return { action: "leave", reason: "no built routine" };
    var scored = all.map(function (c) { return { candidate: c, distance: distance(saved, c) }; });
    scored.sort(function (a, b) { return a.distance - b.distance; });
    var best = scored[0];
    var tied = scored.filter(function (s) { return s.distance === best.distance; });
    var close = scored.filter(function (s) { return s.distance <= best.distance + 2; }).slice(0, 4);
    var needsChoice = pair(best.candidate.rows, saved).pairs.some(function (x) {
      return !x.saved && x.built.course.indexOf("/") >= 0;
    });
    // A leftover class of a course the subsection also has means two groups' labs are mixed: ask.
    var leftover = pair(best.candidate.rows, saved).left;
    var mixed = leftover.some(function (r) {
      return best.candidate.rows.some(function (b) { return b.course === r.course; });
    });
    if (tied.length === 1 && best.distance <= CLOSE && !needsChoice && !mixed) {
      return { action: "switch", candidate: best.candidate, distance: best.distance };
    }
    return { action: "ask", options: close.map(function (s) { return s.candidate; }), distance: best.distance };
  }

  // Applies a subsection. Returns the new routine and a backup of the old weekly rows for Undo.
  function apply(savedRows, candidate, semId) {
    var rows = savedRows || [];
    var p = pair(candidate.rows, weekly(rows));
    var keep = p.pairs.filter(function (x) { return x.saved; }).map(function (x) { return x.saved; });
    var added = [];
    p.pairs.forEach(function (x, i) {
      if (x.saved) return;
      added.push({
        id: "sw-" + semId + "-" + candidate.label + "-" + i,
        course: x.built.course,
        day: x.built.day,
        start: x.built.start,
        end: x.built.end,
        weeks: x.built.weeks,
        place: x.built.place,
        teacher: x.built.teacher
      });
    });
    var dated = rows.filter(function (row) { return row && row.date; });
    return {
      next: dated.concat(keep, added),
      backup: rows.map(function (row) { return JSON.parse(JSON.stringify(row)); })
    };
  }

  function undo(backup) {
    return backup.map(function (row) { return JSON.parse(JSON.stringify(row)); });
  }

  // 2027-01-01 corrections: EEE 208 hardware and software were swapped between the two subsections
  // of L-2 T-2 sections B and C. A planner saved with the old data looks exactly like the other
  // group now, so those planners are asked once. Keep in step with MANUAL_FIXES in extract-routine.py.
  var EEE_SWAPS = [
    { section: "B", course: "EEE 208", type: "H", day: "Sa", from: "B2/B1", to: "B1/B2" },
    { section: "B", course: "EEE 208", type: "S", day: "We", from: "B1/B2", to: "B2/B1" },
    { section: "C", course: "EEE 208", type: "H", day: "Tu", from: "C2/C1", to: "C1/C2" },
    { section: "C", course: "EEE 208", type: "S", day: "Tu", from: "C1/C2", to: "C2/C1" }
  ];

  // The data as it was before the correction, for the L2T2 sections that were swapped.
  function swappedBack(data) {
    var old = JSON.parse(JSON.stringify(data));
    old.sections.forEach(function (section) {
      if (semesterOf(section) !== "L2T2") return;
      section.classes.forEach(function (row) {
        EEE_SWAPS.forEach(function (fix) {
          if (section.section === fix.section && row.course === fix.course && row.type === fix.type &&
              row.day === fix.day && row.subgroup === fix.to) row.subgroup = fix.from;
        });
      });
    });
    return old;
  }

  function decideSwap(savedRows, data, semId) {
    if (semId !== "L2T2") return null;
    var saved = weekly(savedRows);
    if (!saved.length) return null;
    var old = swappedBack(data);
    var hit = null;
    ["B", "C"].forEach(function (sec) {
      if (hit) return;
      var oldCands = candidates(old, semId).filter(function (c) { return c.section === sec; });
      if (oldCands.some(function (c) { return distance(saved, c) === 0; })) hit = sec;
    });
    if (!hit) return null;
    var options = candidates(data, semId).filter(function (c) { return c.section === hit; });
    return { action: "ask", section: hit, options: options };
  }

  var api = { decide: decide, decideSwap: decideSwap, swappedBack: swappedBack, apply: apply, undo: undo, candidates: candidates, distance: distance, semesterOf: semesterOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.RoutineSwitch = api;
})(typeof window !== "undefined" ? window : globalThis);
