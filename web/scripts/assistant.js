(function () {
  "use strict";
  const byId = id => document.getElementById("assistant-" + id);
  const invoke = window.__TAURI__?.core?.invoke;
  const web = window.PLANNER_WEB === true;
  const input = byId("prompt");
  const transcript = byId("transcript");
  const threads = new Map(); // semester → messages, memory only
  const undoByThread = new Map(); // semester → { message, run }: only the latest change
  let snapshot;
  let editPlanner;
  let pending = false;
  let active = null;
  let file = null;
  const practice = /^make \d+ practice questions?\b/i;
  const solution = /^check my solution\b/i;
  let waiting = null; // the study question kept while Connect AI is open
  let aboutContext = ""; // current topic/section label for study questions only, never saved
  let accountVersion = 0;

  const threadKey = () => snapshot?.().sem || "L2T2";
  const thread = () => threads.get(threadKey()) || [];

  function notice(message, error = false) {
    byId("feedback").textContent = message;
    byId("feedback").classList.toggle("assistant-error", error);
  }

  function linkButton(text, run) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "assistant-link";
    button.textContent = text;
    button.disabled = pending;
    button.addEventListener("click", run);
    return button;
  }

  function entry(key, message) {
    const box = document.createElement("article");
    box.className = "assistant-message is-" + message.role;
    if (message.study) box.append(window.LearnUI.md(message.content));
    else {
      const text = document.createElement("p");
      text.textContent = message.content;
      box.append(text);
    }
    if (message.equation || message.citations) window.StudyAI.appendSources(box, message);
    if (message.options && pendingOffline.get(key)?.options === message.options) {
      const choices = document.createElement("div");
      choices.className = "assistant-options";
      for (const option of message.options) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "planner-button";
        button.textContent = option.label;
        button.addEventListener("click", () => {
          if (pending || key !== threadKey() || pendingOffline.get(key)?.options !== message.options) return;
          pendingOffline.delete(key);
          notice("");
          try {
            saveFocus(key, option);
            plannerReply(key, snapshot(), option.label, option);
          } catch (error) { notice(error.message || String(error), true); }
          render();
          showLatest();
        });
        choices.append(button);
      }
      box.append(choices);
    }
    if (message.from) {
      const foot = document.createElement("p");
      foot.className = "assistant-from";
      foot.append(message.from);
      const undo = undoByThread.get(key);
      if (undo?.message === message) foot.append(linkButton("Undo", () => undoChange(key, undo)));
      if (message.retry) foot.append(linkButton("Not what you meant? Ask the study helper", () => {
        const question = message.retry;
        delete message.retry;
        pendingOffline.delete(key);
        void askStudy(question);
      }));
      box.append(foot);
    }
    return box;
  }

  function renderAbout() {
    const bar = byId("about");
    if (!bar) return;
    bar.hidden = !aboutContext;
    const label = byId("about-text");
    if (label) label.textContent = aboutContext ? "About: " + aboutContext : "";
  }

  function render(extra) {
    const key = threadKey();
    const asking = extra || (waiting?.key === key && !waiting.attachment ? { role: "user", content: waiting.question } : null);
    const messages = asking ? [...thread(), asking] : thread();
    transcript.replaceChildren(...messages.map(message => entry(key, message)));
    transcript.hidden = !messages.length;
    byId("examples").hidden = messages.length > 0 || !!file;
    byId("add").disabled = pending || !!file;
    byId("remove").disabled = pending;
    byId("pages").disabled = pending || file?.type !== "application/pdf";
    byId("equation").disabled = byId("verify").disabled = pending;
    byId("stop").hidden = !pending;
    if (byId("engine")) byId("engine").disabled = pending;
    byId("send").disabled = pending || !snapshot;
    byId("clear").hidden = !messages.length && !file;
    byId("clear").disabled = pending;
    renderAbout();
  }

  function showLatest() {
    transcript.lastElementChild?.scrollIntoView?.({ block: "nearest" });
  }

  function remember(key, ...messages) {
    threads.set(key, [...(threads.get(key) || []), ...messages].slice(-24));
  }

  function undoChange(key, undo) {
    try {
      undo.run();
      focusByThread.delete(key);
      pendingOffline.delete(key);
      undoByThread.delete(key);
      undo.message.from = "Undone. Your planner is back to how it was.";
      notice("");
      render();
    } catch (error) {
      notice(error.message || String(error), true);
    }
  }

  // What a typed text asks for, read in Blood (blood/turn.blood).
  const turnTool = (op, input) => window.PlannerBlood.records(window.PlannerBlood.request_tool, { op, ...input });

  const pendingOffline = new Map();

  window.AssistantEdits = {
    delete_record(draft, action) {
      const at = draft[action.field].findIndex(record => JSON.stringify(record) === action.record);
      if (at < 0) throw new Error("That record has changed. Ask again to delete it.");
      const [record] = draft[action.field].splice(at, 1);
      if (action.field === "assignments") {
        const core = window.PlannerBlood;
        const links = core.records(core.assignment_change, {
          target: record, args: { op: "remove" }, events: draft.events, marks: draft.marks,
        });
        if (!links) throw new Error("Could not read the saved records.");
        Object.assign(draft, links);
      }
      return "Deleted \u00b7 " + window.AssistantNLU.recordText(action.field, record);
    },
  };

  function savedResults() {
    const all = window.CGPA?.overall();
    if (!all) return null;
    const sem = window.BUET_CATALOG.SEM_ORDER[all.lastIndex];
    return {cgpa: all.cgpa, terms: all.terms, credits: all.gpaCredits,
      last: sem && {label: window.BUET_CATALOG.SEMESTERS[sem].label, gpa: window.CGPA.termSummary(sem).gpa}};
  }

  function offlineContext(current) {
    const context = window.PlannerTools.assistantContext(current);
    // The short context stops after two weeks; "when is CT 2" needs every coming date.
    const queue = window.PlannerTools.assessmentQueue?.(current, context.today);
    const changes = current.changes || window.PlannerTools.getBackup?.()?.changes;
    return {courses: current.courses, today: context.today, now: context.localTime,
      cancelledOn: date => (changes || []).filter(x => x.sem === current.sem && x.originalDate === date && x.cancelled)
        .map(x => current.routine?.find(c => c.id === x.id)).filter(Boolean),
      classesOn: window.PlannerTools.occurrenceList && current.routine ? date =>
        window.PlannerTools.occurrenceList(current.routine, current.sem, date, changes)
          .map(c => ({course: c.course, date, start: c.start, end: c.end, room: c.place, extra: c.extra})) : undefined,
      classes: context.classes, nextClass: context.nextClass, classDates: window.TermCalendar?.classDates(current.sem), deadlines: queue ? [...queue.late, ...queue.upcoming] : context.deadlines,
      events: current.events, marks: current.marks, assignments: current.assignments, results: savedResults()};
  }

  const focusByThread = new Map();
  let activeSemester;

  function resetSemester(sem) {
    if (sem === activeSemester) return;
    activeSemester = sem;
    pendingOffline.clear();
    focusByThread.clear();
  }

  // Remembers which class the talk is about, so "move it to 3 pm" works next.
  function saveFocus(key, { actions, focus, answer }) {
    const next = turnTool("focus", { action: actions?.[0], focus, answered: !!answer });
    if (next.focus) focusByThread.set(key, next.focus);
    else if (next.clear) focusByThread.delete(key);
  }

  const changeLabel = (result, current) => turnTool("label", {
    actions: result.actions, marks: current.marks, today: window.PlannerTools.dateString(new Date()),
  });

  function readOffline(text, key, current) {
    resetSemester(current.sem);
    const nlu = window.AssistantNLU;
    const context = offlineContext(current);
    const focus = context.focus = focusByThread.get(key);
    const previous = pendingOffline.get(key);
    pendingOffline.delete(key);
    const turn = turnTool("turn", { text, course: focus?.course, focused: !!focus, moved: !!focus?.moved });
    if (previous?.confirm && turn.yes) {
      const option = previous.options[0];
      saveFocus(key, option);
      return option;
    }
    if (previous?.model && turn.na) return {answer: "Okay, nothing was changed."};
    const earlier = previous?.confirm ? null : previous;
    if (turn.stop) {
      return {answer: "Okay, nothing was changed."};
    }
    const tuitionNames = window.TuitionIntent?.propose(text);
    if (tuitionNames && window.TuitionBatch) {
      const options = [{ tuitionNames, label: "Add " + tuitionNames.join(", ") }];
      pendingOffline.set(key,{ model:true, confirm:true, options });
      return { confirm:true, options, answer:"Create " + tuitionNames.length + " tuition record(s) with amount 0 and a 12-day cycle? You can edit these defaults later." };
    }
    let { request } = turn;
    const { unsafe, independent } = turn;
    let result;
    if (!independent && earlier?.options) result = nlu.choose(request, earlier.options, context);
    // Carry the confirmation requirement only when an answer used the previous request.
    let model = !!result && earlier.model;
    if (!result) result = nlu.understand(request, context);
    if (earlier && !independent && !result?.actions && !result?.options && request !== earlier.text) {
      const join = earlier.destination && !turn.placed ? " to " : " ";
      const combined = earlier.text + join + request;
      const joined = nlu.understand(combined, context);
      if (joined && combined.length <= 1800 && earlier.turns < 4) {
        request = combined;
        result = joined;
        model = earlier.model;
      }
    }
    if (!result && !unsafe && (request === text || !nlu.unsafe(text))) {
      const command = window.AssistantModel?.command(text);
      if (command) {
        result = nlu.understand(command, context);
        request = command;
        model = true;
      }
    }
    if (model && result?.actions?.length) {
      const options = [{...result, label: changeLabel(result, current)}];
      pendingOffline.set(key, {model, confirm: true, options});
      return {confirm: true, options, answer: "Did you mean this? Nothing has been changed yet."};
    }
    if (model && result?.options) {
      for (const option of result.options) option.label = changeLabel(option, current);
    }
    if (result?.ask && !result.final) pendingOffline.set(key, {text: request, model, options: result.options, destination: result.destination,
      turns: earlier && request.startsWith(earlier.text + " ") ? earlier.turns + 1 : 1});
    if (result) saveFocus(key, result);
    return result || {unclear: true, answer: "I couldn’t work out what to do with that. " + nlu.HELP};
  }

  // Answers from the planner on this device. Returns false when the text is a study question.
  function askPlanner(question) {
    const key = threadKey();
    const current = snapshot();
    const earlier = pendingOffline.get(key);
    const followUp = earlier && !earlier.confirm;
    const { study, planner, personal, edit } = turnTool("kind", { text: question });
    if (study && !planner) { pendingOffline.delete(key); return false; }
    const result = readOffline(question, key, current);
    if (result.unclear && !followUp && !planner && !personal && !edit) return false;
    return plannerReply(key, current, question, result);
  }

  function plannerReply(key, current, question, result) {
    const readable = text => window.AssistantNLU.readableDates(text, window.PlannerTools.dateString(new Date()));
    const reply = { role: "assistant", localOnly: true };
    if (result.tuitionNames || result.actions?.length) {
      let update;
      try { update = result.tuitionNames ? window.TuitionBatch.add(result.tuitionNames) : editPlanner(current.sem, result.actions); }
      catch (error) { focusByThread.delete(key); throw new Error(readable(error.message || error)); }
      const reminded = result.actions?.find(action => action.type === "add_reminder");
      const notes = [...(result.notes || [])];
      if (reminded) {
        notes.push("It shows on your Dashboard. When it is done, type: delete reminder " + reminded.title);
        if (!window.PlannerTools.getBackup().reminders.assignments) notes.push("To get a notification too, turn on Assignment deadlines under reminders at the bottom of the Dashboard.");
      }
      reply.content = readable([...update.receipt, ...notes].join("\n"));
      reply.from = "Saved in your planner on this device.";
      if (update.undo) undoByThread.set(key, { message: reply, run: update.undo });
    } else {
      reply.content = readable(result.ask ? result.ask + " No changes were saved." : result.answer);
      reply.from = result.ask || result.unclear || result.confirm ? "Nothing was sent anywhere." : "From your planner, on this device.";
      reply.options = result.options;
      if (!result.confirm) reply.retry = question;
    }
    remember(key, { role: "user", content: question, localOnly: true }, reply);
    return true;
  }

  const STUDY_PROMPT = "You help a university electrical engineering student study. Explain clearly for a beginner and keep it short. " +
    "State every uncertainty and assumption openly. When checking work, find the first wrong or unsupported step, explain why and correct it. " +
    "Label any practice questions as made by AI, not past questions. " +
    "Use LaTeX for equations. You cannot see or change the student's planner. If they ask about their own classes, marks or deadlines, " +
    "tell them to type it plainly, for example: when is my next class?";

  // The student's own connected AI first, then the website's shared one when it is switched on.
  async function studyHelper() {
    const mode = byId("engine")?.value;
    const local = mode !== "connected" && window.LocalChat ? {
      name:"SmolLM2", local:true, ask(messages,job) {
        job.controller = new AbortController();
        notice("Running SmolLM2 on this device…");
        return window.LocalChat.reply(messages,job.controller.signal);
      }
    } : null;
    if (mode === "local") return local;
    const tutor = await window.LearnUI?.tutor();
    if (tutor) {
      return { name: tutor.name, gemini: tutor.id.startsWith("gemini:"), async ask(messages, job) {
        let timer, late = false;
        try {
          return await window.LearnUI.chat({ model: tutor.id, system: STUDY_PROMPT, messages, onTicket: ticket => {
            job.ticket = ticket;
            timer = setTimeout(() => { late = true; window.LearnUI.cancel(ticket); }, 90000);
          } });
        } catch (error) {
          throw late ? new Error("That took too long. Press Ask to try again.") : error;
        } finally {
          clearTimeout(timer);
        }
      } };
    }
    const account = web && window.PlannerAccount;
    if (!account || !(await account.webAssistant().catch(() => null))?.available) return local;
    return { name: "Gemini", shared: true, async ask(messages) {
      const result = await account.webAssistant({ messages, context: { today: window.PlannerTools.dateString(new Date()) } })
        .catch(error => { throw new Error(error.status === 429 ? "Today\u2019s free questions are used up. Try again tomorrow." : "The study helper is not answering right now. Try again soon."); });
      if (typeof result?.reply !== "string" || !result.reply.trim()) throw new Error("The study helper is not answering right now. Try again soon.");
      return result.reply;
    } };
  }

  function openConnectDialog(errorMsg = "") {
    window.ConnectAI?.open({
      error: errorMsg,
      onConnected() {
        const pendingWait = waiting?.key === threadKey() ? waiting : null;
        waiting = null;
        if (pendingWait) void askStudy(pendingWait.question, pendingWait.about, pendingWait.attachment);
        else { notice("Connected. You can ask study questions now."); render(); }
      },
      onLater() {
        if (waiting && !waiting.attachment) remember(waiting.key, { role: "user", content: waiting.question, localOnly: true },
          { role: "assistant", content: "No problem. Classes, marks and deadlines still work without it.", from: "Nothing was sent anywhere.", localOnly: true });
        waiting = null;
        notice("");
        render();
        showLatest();
      },
    });
  }

  async function askStudy(question, aboutOverride, attachment) {
    if (pending) return;
    const key = threadKey();
    const version = accountVersion;
    const about = aboutOverride !== undefined ? aboutOverride : aboutContext;
    const job = active = { stopped: false };
    const next = { role: "user", content: question };
    if (attachment) {
      const pages = attachment.first === attachment.last ? "Page " + attachment.first : "Pages " + attachment.first + " to " + attachment.last;
      const label = attachment.mode === "textbook" ? pages
        : attachment.mode === "verify" ? "Check my working" : "Read the equation";
      next.content = [attachment.file.name, label, question].filter(Boolean).join("\n");
      next.localOnly = true;
    }
    pending = true;
    waiting = null;
    notice("Working on it\u2026");
    render(next);
    showLatest();
    let helper;
    let needConnect = null;
    try {
      helper = attachment ? await window.LearnUI.tutor() : await studyHelper();
      if (job.stopped) return;
      if (!helper) {
        waiting = { key, question, about, attachment };
        needConnect = { error: "" };
        notice("");
        return;
      }
      if (attachment) {
        job.controller = new AbortController();
        job.sent = () => {
          setFile(null);
          if (input.value.trim() === question) input.value = "";
        };
        const result = await window.StudyAI.ask(attachment, question, helper, job);
        if (job.stopped) return;
        remember(key, next, { role: "assistant", content: result.answer, study: true, localOnly: true,
          equation: attachment.mode === "equation", citations: result.citations,
          from: "Answered by " + helper.name + " over the internet. It can be wrong." });
        notice("");
        return;
      }
      const outgoing = about ? { role: "user", content: "About: " + about + "\n\n" + question } : next;
      const history = [...(threads.get(key) || []).filter(message => !message.localOnly || (helper.local && message.localChat)).slice(-6), outgoing]
        .map(({role, content}) => ({ role, content: content.slice(0, 1800) }));
      const answer = await helper.ask(history, job);
      if (job.stopped) return;
      if (version !== accountVersion && helper.shared) return;
      if (helper.local) {
        const flags = { localOnly:true, localChat:true };
        remember(key, { ...next, ...flags }, { role:"assistant", content:answer, ...flags,
          from:"SmolLM2 on this device. Check important details." });
        notice("");
        return;
      }
      const shared = helper.shared === true;
      remember(key, { ...next, shared }, { role: "assistant", content: practice.test(question) ? "Made by AI, not past questions.\n\n" + answer : answer, study: true, shared,
        from: "Answered by " + helper.name + " over the internet. It can be wrong." });
      notice("");
    } catch (error) {
      const message = error?.message || String(error);
      if (job.stopped) return;
      if (helper?.gemini && /API[ _]key|HTTP 40[13]/i.test(message)) {
        waiting = { key, question, about, attachment };
        needConnect = { error: "Google did not accept that key. Copy it again and paste the whole key." };
        notice("Google did not accept that key. Copy it again and paste the whole key.", true);
      } else {
        if (!attachment && !input.value) input.value = question;
        notice(message, true);
      }
    } finally {
      if (active === job) {
        active = null;
        pending = false;
        render();
        showLatest();
        if (needConnect) openConnectDialog(needConnect.error);
      }
    }
  }

  let dictation;
  function listening(active) {
    byId("mic-label").textContent = active ? "Stop" : "Speak";
    byId("mic").setAttribute("aria-pressed", String(active));
    if (active) notice("Listening...");
    else if (byId("feedback").textContent === "Listening...") notice("");
  }

  function abortDictation() {
    if (!dictation) return;
    const session = dictation;
    dictation = null;
    session.controls.abort();
    listening(false);
  }

  if (window.Dictation) {
    const { mode, note, start } = window.Dictation;
    const mic = byId("mic");
    const disclosure = byId("mic-note");
    mic.hidden = !mode;
    disclosure.hidden = !note;
    disclosure.textContent = note;
    mic.addEventListener("click", () => {
      // Windows types into the focused box. On a phone, focus would only open the keyboard.
      if (mode === "windows") input.focus();
      if (dictation) { dictation.controls.stop(); return; }
      const prefix = input.value.trimEnd();
      const session = {};
      dictation = session;
      if (mode === "browser") listening(true);
      else notice("");
      session.controls = start({
        onText(text) {
          if (dictation === session) input.value = [prefix, text].filter(Boolean).join(" ").slice(0, 1800);
        },
        onError(message, unavailable) {
          if (dictation !== session) return;
          if (unavailable) mic.hidden = disclosure.hidden = true;
          notice(message, true);
        },
        onEnd() {
          if (dictation !== session) return;
          dictation = null;
          listening(false);
        },
      });
    });
    input.addEventListener("input", abortDictation);
    byId("send").addEventListener("click", abortDictation);
  }

  function setFile(selected) {
    file = selected;
    waiting = null;
    const pdf = file?.type === "application/pdf";
    byId("file").value = "";
    byId("attachment").hidden = !file;
    byId("filename").textContent = file?.name || "";
    byId("pages").hidden = !pdf;
    byId("photo").hidden = !file || pdf;
    byId("first").value = "1";
    byId("last").value = "";
    byId("equation").checked = true;
    byId("verify").checked = false;
    input.required = !file || pdf;
    input.placeholder = !file ? "Type here, the way you would text a friend" :
      pdf ? "Ask about these pages" : "Add the problem or a note (optional)";
    if (!pending) render();
  }

  byId("add").addEventListener("click", () => byId("file").click());
  byId("file").addEventListener("change", () => {
    const selected = byId("file").files[0];
    if (!selected || pending) return;
    notice("");
    setFile(selected);
  });
  byId("remove").addEventListener("click", () => {
    setFile(null);
    notice("");
    input.focus();
  });
  function stopRequest() {
    if (!active) return;
    active.stopped = true;
    active.controller?.abort();
    active.task?.destroy().catch(() => {});
    if (active.ticket) window.LearnUI.cancel(active.ticket);
    // A shared web reply may still arrive. Ignore it without blocking the next question.
    active = null;
    pending = false;
    notice("Stopped.");
    render();
  }
  byId("stop").addEventListener("click", stopRequest);

  function send() {
    abortDictation();
    const question = input.value.trim();
    if (pending || (!question && !file) || !snapshot) return;
    waiting = null;
    notice("");
    try {
      if (file) {
        const first = Number(byId("first").value);
        const mode = file.type === "application/pdf" ? "textbook" : byId("verify").checked ? "verify" : "equation";
        const attachment = { file, mode, first, last: Number(byId("last").value || first) };
        window.StudyAI.validate(attachment);
        if (mode === "textbook" && !question) throw new Error("Ask a question about these pages.");
        void askStudy(question, "", attachment);
        return;
      }
      const handled = !solution.test(question) && !practice.test(question) && askPlanner(question);
      input.value = "";
      if (!handled) { void askStudy(question); return; }
    } catch (error) {
      notice(error.message || String(error), true);
    }
    render();
    showLatest();
  }

  function showExamples() {
    const course = snapshot?.().courses.find(c => !/laboratory|sessional/i.test(c.name))?.code || "EEE 205";
    const mark = "I got 17/20 in " + course + " CT 1";
    byId("examples").replaceChildren(...["When is my next class?", mark, "Explain how a transformer works",
      "Check my solution", "Make 3 practice questions on ..."].map(text => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "planner-button";
      button.textContent = text;
      button.addEventListener("click", () => {
        abortDictation();
        if (solution.test(text) || practice.test(text)) {
          input.value = solution.test(text) ? "Check my solution.\nProblem: " : "Make 3 practice questions on ";
          input.focus();
          notice(solution.test(text) ? "Add the problem and your working." : "Add a topic.");
          return;
        }
        input.value = text;
        // Asking is harmless; the mark is made up, so the student changes it before it is saved.
        if (text !== mark) { send(); return; }
        input.focus();
        notice("Change it to your own course and mark, then press Ask.");
      });
      return button;
    }));
  }

  byId("form").addEventListener("submit", event => { event.preventDefault(); send(); });
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      byId("form").requestSubmit();
    }
  });
  byId("clear").addEventListener("click", () => {
    abortDictation();
    const key = threadKey();
    for (const map of [threads, pendingOffline, focusByThread, undoByThread]) map.delete(key);
    input.value = "";
    setFile(null);
    aboutContext = "";
    notice("");
    render();
  });
  byId("about-clear")?.addEventListener("click", () => {
    aboutContext = "";
    renderAbout();
    input.focus();
  });

  let lastSeenSemester = "";
  document.addEventListener("planner:assistant-data", event => {
    snapshot = event.detail.snapshot;
    editPlanner = event.detail.apply;
    const semester = threadKey();
    if (semester !== lastSeenSemester) {
      abortDictation();
      if (lastSeenSemester) {
        stopRequest();
        waiting = null;
        input.value = "";
        aboutContext = "";
        setFile(null);
        renderAbout();
      }
      resetSemester(semester);
      lastSeenSemester = semester;
      if (!pending) notice("");
      showExamples();
    }
    if (!pending) render();
  });
  document.addEventListener("planner:view", event => {
    if (event.detail === "assistant") window.AssistantModel?.load();
    if (event.detail !== "assistant") abortDictation();
    if (event.detail === "assistant" && !pending) render();
  });
  // Answers from the website's shared helper belong to the signed-in student.
  if (web) document.addEventListener("planner:account-session", () => {
    accountVersion++;
    for (const [key, messages] of threads) threads.set(key, messages.filter(message => !message.shared));
    if (!pending) render();
  });
  render();

  window.AssistantConnect = (opts = {}) => window.ConnectAI?.open(opts);
  // Opens the Assistant with an optional study topic context (never sent to the planner reader or saved).
  window.AssistantAsk = ({ about = "", question = "" } = {}) => {
    if (window.PlannerNav) window.PlannerNav.open("assistant");
    else document.querySelector?.('[data-view="assistant"]')?.click?.();
    aboutContext = typeof about === "string" ? about.trim() : "";
    renderAbout();
    input.focus();
    const q = typeof question === "string" ? question.trim() : "";
    if (q) {
      input.value = q;
      if (!file) send();
    }
  };
  // Pure parser functions, exposed for the Node test suite (tests/). No UI uses this.
  window.AssistantParser = Object.freeze({readOffline, kind: text => turnTool("kind", { text })});
})();
