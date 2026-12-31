/* One Connect AI dialog opened from Study lessons, Assistant, Study tools, and Settings.
   Two boxes: free Google key inside this site, and connecting the student's own Claude, ChatGPT or Antigravity app. */
(function () {
  "use strict";

  const byId = id => document.getElementById(id);
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label, onClick, className) => {
    const b = el("button", className || "planner-button", label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };
  const invoke = () => window.__TAURI__?.core?.invoke;
  const isWeb = () => window.PLANNER_WEB === true;
  const addressFor = access => window.PlannerAI?.addressFor
    ? window.PlannerAI.addressFor(access)
    : (isWeb() ? location.origin : "https://workspace.bueteee.workers.dev") + (access === "planner" ? "/mcp" : "/study");

  const PRIVACY_TEXT = "While this is on, the planner's server keeps a copy of your classes, class dates, tests and deadlines that it can read, so your AI can use them. The AI's company sees them too. Marks, CGPA, tuitions, notes and books are never included. Turning this off deletes the copy and disconnects every AI.";
  const EMPTY_MODELS_MSG = "Google did not accept the key just now. Check your internet, or disconnect and paste the key again.";
  const CHATGPT_STEPS = "Open MCP servers, press Add server, paste the address.";
  const ANTIGRAVITY_STEPS = "In Antigravity open Customizations, then Installed MCP Servers, press +, then Custom, and paste.";

  const dialog = byId("connect-ai");
  let active = null; // { onConnected, onLater, settled, returnFocus }
  let access = "study";
  let googleConnected = false;
  let googleRejected = false;
  let googleError = "";
  let savingKey = false;
  let appStatus = { claude: "", chatgpt: "", antigravity: "" };
  let appFallback = { chatgpt: false, antigravity: false };
  let appBusy = { chatgpt: false, antigravity: false };

  function goToSettings() {
    closeWithoutConnecting();
    if (window.PlannerNav) window.PlannerNav.open("settings");
    else document.querySelector('[data-view="settings"]')?.click();
  }

  function restoreFocus(target) {
    if (target && typeof target.focus === "function" && (!document.contains || document.contains(target))) {
      target.focus();
    }
  }

  function finishClose(connected) {
    const current = active;
    if (!current || current.settled) return;
    current.settled = true;
    active = null;
    if (dialog) {
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      else dialog.open = false;
    }
    restoreFocus(current.returnFocus);
    if (connected) current.onConnected?.();
    else current.onLater?.();
  }

  function closeWithoutConnecting() {
    finishClose(false);
  }

  async function copyAddress(addr, statusEl) {
    try {
      await navigator.clipboard.writeText(addr);
      if (statusEl) statusEl.textContent = "Address copied.";
      return true;
    } catch {
      if (statusEl) statusEl.textContent = "Copy this address: " + addr;
      return false;
    }
  }

  function openExternalScheme(url) {
    const a = el("a");
    a.href = url;
    document.body?.append?.(a);
    a.click?.();
    a.remove?.();
  }

  function renderSiteBox() {
    const box = byId("connect-ai-site");
    if (!box) return;
    const preserved = byId("connect-ai-key")?.value || "";
    const parts = [
      el("h3", "", "Get help inside this site"),
      el("p", "cgpa-hint", "Free. You do it once."),
    ];
    if (googleConnected) {
      parts.push(el("p", "connect-ai-connected", "Google is connected"));
      if (googleRejected) parts.push(el("p", "cgpa-hint connect-ai-error", EMPTY_MODELS_MSG));
      if (googleError) parts.push(el("p", "cgpa-hint connect-ai-error", googleError));
      const disconnect = button("Disconnect", async () => {
        const call = invoke();
        if (!call) return;
        disconnect.disabled = true;
        googleError = "";
        try {
          await call("learn_key_set", { provider: "gemini", key: "" });
          await window.LearnUI?.tutor?.(true);
          googleConnected = false;
          googleRejected = false;
          void window.LearnUI?.refreshSettings?.();
          renderSiteBox();
        } catch (error) {
          googleError = error?.message || String(error);
          renderSiteBox();
        }
      });
      parts.push(el("div", "planner-actions"));
      parts[parts.length - 1].append(disconnect);
      box.replaceChildren(...parts);
      return;
    }

    const form = el("form", "connect-ai-form");
    form.id = "connect-ai-google-form";
    const steps = el("ol", "learn-google-steps");

    const step1 = el("li");
    step1.append("Open this page and sign in with Google. ");
    if (window.LearnUI?.helpLink) {
      step1.append(window.LearnUI.helpLink("gemini-key", "Open Google\u2019s page", err => {
        googleError = String(err);
        renderSiteBox();
      }));
    } else {
      const a = el("a", "learn-help-link", "Open Google\u2019s page");
      a.href = "https://aistudio.google.com/apikey";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      step1.append(a);
    }

    const step2 = el("li");
    step2.append("Press ", el("b", "", "Create API key"), " there, then copy it. The key is like a password that lets this app ask Google for you.");

    const step3 = el("li");
    const label = el("label", "", "Paste it here");
    label.htmlFor = "connect-ai-key";
    const input = el("input");
    input.type = "password";
    input.id = "connect-ai-key";
    input.autocomplete = "off";
    input.maxLength = 400;
    input.required = true;
    input.value = preserved;
    step3.append(label, input);

    steps.append(step1, step2, step3);

    const actions = el("div", "planner-actions");
    const finish = el("button", "planner-button page-main", "Finish");
    finish.type = "submit";
    finish.id = "connect-ai-save";
    finish.disabled = savingKey;
    actions.append(finish);

    const errEl = el("p", "cgpa-hint connect-ai-error", googleError);
    errEl.id = "connect-ai-google-error";
    errEl.setAttribute("role", "status");
    errEl.hidden = !googleError;

    const privacy = el("p", "cgpa-hint");
    privacy.append("After this, study questions are sent to Google, so leave out private details. The key stays " +
      (isWeb() ? "in this browser, so use your own device." : "on this PC.") + " It is never put in your backups.");
    if (!isWeb() && window.LearnUI?.openAdvanced) {
      privacy.append(" Already pay for ChatGPT or Claude? ", button("Other ways in Settings", () => {
        closeWithoutConnecting();
        window.LearnUI.openAdvanced();
      }, "assistant-link"));
    }

    form.append(steps, actions, errEl, privacy);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const key = input.value.trim();
      if (!key || savingKey) return;
      const call = invoke();
      if (!call) {
        googleError = "Saving a key works in the installed Windows app or on the website.";
        renderSiteBox();
        return;
      }
      savingKey = true;
      googleError = "";
      finish.disabled = true;
      errEl.hidden = true;
      errEl.textContent = "";
      try {
        await call("learn_key_set", { provider: "gemini", key });
        const tutor = await window.LearnUI?.tutor?.(true);
        const accepted = typeof window.LearnUI?.geminiAccepted === "function" ? window.LearnUI.geminiAccepted() : true;
        if (!accepted) {
          googleRejected = true;
          googleError = EMPTY_MODELS_MSG;
          errEl.textContent = googleError;
          errEl.hidden = false;
          void window.LearnUI?.refreshSettings?.();
          return;
        }
        if (!tutor) {
          googleError = EMPTY_MODELS_MSG;
          errEl.textContent = googleError;
          errEl.hidden = false;
          return;
        }
        input.value = "";
        googleConnected = true;
        googleRejected = false;
        void window.LearnUI?.refreshSettings?.();
        finishClose(true);
      } catch (error) {
        googleError = error?.message || String(error);
        errEl.textContent = googleError;
        errEl.hidden = false;
      } finally {
        savingKey = false;
        if (finish) finish.disabled = false;
      }
    });

    parts.push(form);
    box.replaceChildren(...parts);
  }

  function plannerState() {
    if (window.PlannerAI?.state) return window.PlannerAI.state();
    const account = window.PlannerAccount;
    const sw = byId("ai-switch");
    return {
      signedIn: Boolean(account?.signedIn?.()),
      syncing: Boolean(account?.syncing?.()),
      on: Boolean(sw?.checked),
      status: byId("ai-status")?.textContent || "",
    };
  }

  async function runDesktopConnect(appName) {
    const call = invoke();
    appBusy[appName] = true;
    appFallback[appName] = false;
    appStatus[appName] = appName === "chatgpt" && access === "planner"
      ? "Finish signing in in your browser"
      : "Connecting\u2026";
    renderAppBox();
    try {
      if (!call) throw new Error("Not available here.");
      const reply = await call("learn_connect_app", { app: appName, access });
      appStatus[appName] = typeof reply === "string" && reply.trim() ? reply.trim() : "Connected.";
    } catch (error) {
      appStatus[appName] = error?.message || String(error);
      appFallback[appName] = true;
    } finally {
      appBusy[appName] = false;
      renderAppBox();
    }
  }

  function renderAppBox() {
    const box = byId("connect-ai-app");
    if (!box) return;
    const addr = addressFor(access);
    const web = isWeb();
    const pState = plannerState();

    const parts = [el("h3", "", "Study in my own AI app")];

    // Radio choices: Study material only vs Study material and my classes
    const fieldset = el("fieldset", "connect-ai-access");
    fieldset.append(el("legend", "", "What may it use?"));
    for (const [val, label, hintText] of [
      ["study", "Study material only", "Handbooks and past questions. No sign-in needed."],
      ["planner", "Study material and my classes", "Also reads and updates your classes, tests and deadlines."],
    ]) {
      const lab = el("label", "connect-ai-radio");
      const radio = el("input");
      radio.type = "radio";
      radio.name = "connect-ai-access";
      radio.value = val;
      radio.checked = access === val;
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        access = val;
        appStatus = { claude: "", chatgpt: "", antigravity: "" };
        appFallback = { chatgpt: false, antigravity: false };
        renderAppBox();
      });
      const textWrap = el("span", "connect-ai-radio-text");
      textWrap.append(el("strong", "", label), el("span", "cgpa-hint", hintText));
      lab.append(radio, textWrap);
      fieldset.append(lab);
    }
    parts.push(fieldset);

    let readyForApps = true;
    if (access === "planner") {
      if (!pState.signedIn) {
        readyForApps = false;
        const gate = el("div", "connect-ai-gate");
        gate.append(
          el("p", "", "Sign in with your BUET EEE email in Settings first"),
          button("Open Settings", goToSettings, "planner-button")
        );
        parts.push(gate);
      } else if (!pState.on) {
        readyForApps = false;
        const gate = el("div", "connect-ai-gate");
        gate.append(el("p", "cgpa-hint", PRIVACY_TEXT));
        if (!pState.syncing) {
          gate.append(
            el("p", "", "Turn on sync in Settings first."),
            button("Open Settings", goToSettings, "planner-button")
          );
        } else {
          const statusMsg = el("p", "cgpa-hint", pState.status);
          statusMsg.setAttribute("role", "status");
          const enableBtn = button("Turn on planner access", async () => {
            enableBtn.disabled = true;
            const err = await window.PlannerAI?.setEnabled?.(true);
            if (err) statusMsg.textContent = err;
            renderAppBox();
          }, "planner-button page-main");
          gate.append(enableBtn, statusMsg);
        }
        parts.push(gate);
      }
    }

    if (readyForApps) {
      const list = el("div", "connect-ai-apps");

      // 1. Claude (phone or computer)
      const claudeSec = el("div", "connect-ai-item");
      claudeSec.append(el("h4", "", "Claude (phone or computer)"));
      const claudeStatus = el("p", "cgpa-hint", appStatus.claude);
      claudeStatus.setAttribute("role", "status");
      claudeStatus.hidden = !appStatus.claude;
      if (web) {
        const link = el("a", "planner-button connect-ai-link-btn", "Add to Claude");
        link.id = "connect-ai-claude";
        link.href = "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=BUET%20EEE&connectorUrl=" + encodeURIComponent(addr);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        claudeSec.append(link);
      } else {
        const btn = button("Add to Claude", async () => {
          const call = invoke();
          if (!call) {
            appStatus.claude = "Copy this address: " + addr;
            renderAppBox();
            return;
          }
          try {
            await call("learn_open_link", { link: access === "planner" ? "claude-planner" : "claude-study" });
          } catch (error) {
            appStatus.claude = error?.message || String(error);
            renderAppBox();
          }
        }, "planner-button");
        btn.id = "connect-ai-claude";
        claudeSec.append(btn);
      }
      claudeSec.append(
        el("p", "cgpa-hint", "Claude opens with everything filled in. Press Add there. The free plan allows one added connector."),
        claudeStatus
      );
      list.append(claudeSec);

      // 2. ChatGPT or Codex on a computer
      const chatgptSec = el("div", "connect-ai-item");
      chatgptSec.append(el("h4", "", "ChatGPT or Codex on a computer"));
      const chatgptStatus = el("p", "cgpa-hint", appStatus.chatgpt);
      chatgptStatus.setAttribute("role", "status");
      chatgptStatus.hidden = !appStatus.chatgpt;
      if (web) {
        const btn = button("Copy address and open ChatGPT", async () => {
          await copyAddress(addr, chatgptStatus);
          chatgptStatus.hidden = false;
          openExternalScheme("codex://settings");
        }, "planner-button");
        btn.id = "connect-ai-chatgpt";
        chatgptSec.append(btn, el("p", "cgpa-hint", CHATGPT_STEPS), chatgptStatus);
      } else {
        const btn = button("Add to ChatGPT", () => void runDesktopConnect("chatgpt"), "planner-button");
        btn.id = "connect-ai-chatgpt";
        btn.disabled = appBusy.chatgpt;
        chatgptSec.append(btn, chatgptStatus);
        if (appFallback.chatgpt) {
          const copyBtn = button("Copy address", async () => {
            await copyAddress(addr, chatgptStatus);
            chatgptStatus.hidden = false;
          }, "planner-button");
          chatgptSec.append(el("p", "cgpa-hint", CHATGPT_STEPS), copyBtn);
        }
      }
      list.append(chatgptSec);

      // 3. Antigravity on a computer
      const antiSec = el("div", "connect-ai-item");
      antiSec.append(el("h4", "", "Antigravity on a computer"));
      const antiStatus = el("p", "cgpa-hint", appStatus.antigravity);
      antiStatus.setAttribute("role", "status");
      antiStatus.hidden = !appStatus.antigravity;
      if (web) {
        const btn = button("Copy address", async () => {
          await copyAddress(addr, antiStatus);
          antiStatus.hidden = false;
        }, "planner-button");
        btn.id = "connect-ai-antigravity";
        antiSec.append(btn, el("p", "cgpa-hint", ANTIGRAVITY_STEPS), antiStatus);
      } else {
        const btn = button("Add to Antigravity", () => void runDesktopConnect("antigravity"), "planner-button");
        btn.id = "connect-ai-antigravity";
        btn.disabled = appBusy.antigravity;
        antiSec.append(btn, antiStatus);
        if (appFallback.antigravity) {
          const copyBtn = button("Copy address", async () => {
            await copyAddress(addr, antiStatus);
            antiStatus.hidden = false;
          }, "planner-button");
          antiSec.append(el("p", "cgpa-hint", ANTIGRAVITY_STEPS), copyBtn);
        }
      }
      list.append(antiSec);

      parts.push(list);
    }

    parts.push(el("p", "cgpa-hint", "ChatGPT on the phone and the Gemini app can't use this yet."));
    box.replaceChildren(...parts);
  }

  async function refreshStatus() {
    const call = invoke();
    let keyStatus = {};
    if (call) {
      try { keyStatus = await call("learn_keys_status"); } catch { /* none */ }
    }
    googleConnected = Boolean(keyStatus?.gemini);
    googleRejected = googleConnected && typeof window.LearnUI?.geminiAccepted === "function" && !window.LearnUI.geminiAccepted();
    renderSiteBox();
    renderAppBox();
  }

  function open(opts = {}) {
    if (!dialog) return;
    if (active && !active.settled) {
      active.settled = true;
      active.onLater?.();
    }
    active = {
      onConnected: opts.onConnected,
      onLater: opts.onLater,
      settled: false,
      returnFocus: document.activeElement || null,
    };
    access = "study";
    googleError = opts.error || "";
    appStatus = { claude: "", chatgpt: "", antigravity: "" };
    appFallback = { chatgpt: false, antigravity: false };
    appBusy = { chatgpt: false, antigravity: false };
    renderSiteBox();
    renderAppBox();
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.open = true;
    }
    void refreshStatus();
    if (window.PlannerAI?.refresh) void window.PlannerAI.refresh();
  }

  if (dialog) {
    byId("connect-ai-close")?.addEventListener("click", closeWithoutConnecting);
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      closeWithoutConnecting();
    });
    dialog.addEventListener("close", closeWithoutConnecting);
  }

  document.addEventListener("planner:ai-connector-state", () => {
    if (dialog?.open) renderAppBox();
  });
  byId("ai-connect-open")?.addEventListener("click", () => {
    open({ onConnected: () => void window.LearnUI?.refreshSettings?.() });
  });

  window.ConnectAI = Object.freeze({ open, close: closeWithoutConnecting });
})();
