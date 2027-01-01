/* One Connect AI dialog opened from Study lessons, Assistant, Study tools, and Settings.
   Two boxes: free Google key inside this site, and connecting the student's own Claude, ChatGPT or Antigravity app. */
(function () {
  "use strict";

  const byId = id => document.getElementById(id);
  const { ask, draw } = window.PlannerView;
  const page = (part, data) => ask("connectAI", { part, ...data });
  const msg = (key, data) => page("message", { key, ...data });
  const invoke = () => window.__TAURI__?.core?.invoke;
  const isWeb = () => window.PLANNER_WEB === true;
  const addressFor = access => window.PlannerAI?.addressFor
    ? window.PlannerAI.addressFor(access)
    : (isWeb() ? location.origin : "https://workspace.bueteee.workers.dev") + (access === "planner" ? "/mcp" : "/study");

  const dialog = byId("connect-ai");
  let active = null; // { onConnected, onLater, settled, returnFocus }
  let access = "study";
  let googleConnected = false;
  let googleRejected = false;
  let googleError = "";
  let savingKey = false;
  let disconnecting = false;
  let enabling = false;
  let plannerError = "";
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

  async function copyAddress(addr, target) {
    try {
      await navigator.clipboard.writeText(addr);
      appStatus[target] = msg("addressCopied");
    } catch {
      appStatus[target] = msg("copyFallback", { addr });
    }
    renderAppBox();
  }

  function openExternalScheme(url) {
    const a = document.createElement("a");
    a.href = url;
    document.body?.append?.(a);
    a.click?.();
    a.remove?.();
  }

  function renderSiteBox() {
    const box = byId("connect-ai-site");
    if (!box) return;
    const preserved = byId("connect-ai-key")?.value || "";
    const view = page("site", {
      googleConnected, googleRejected, googleError, key: preserved,
      savingKey, disconnecting, isWeb: isWeb(),
      hasHelpLink: Boolean(window.LearnUI?.helpLink),
      hasAdvanced: Boolean(window.LearnUI?.openAdvanced),
    });
    draw(box, view.view, async ([action]) => {
      if (action === "advanced") {
        closeWithoutConnecting();
        window.LearnUI?.openAdvanced?.();
        return;
      }
      if (action === "disconnect") {
        const call = invoke();
        if (!call) return;
        disconnecting = true;
        googleError = "";
        renderSiteBox();
        try {
          await call("learn_key_set", { provider: "gemini", key: "" });
          await window.LearnUI?.tutor?.(true);
          googleConnected = false;
          googleRejected = false;
          void window.LearnUI?.refreshSettings?.();
        } catch (error) {
          googleError = error?.message || String(error);
        } finally {
          disconnecting = false;
          renderSiteBox();
        }
      }
    });
    if (view.attachHelp) {
      const step1 = box.querySelector("li");
      if (step1 && !step1.querySelector("a")) {
        step1.append(window.LearnUI.helpLink("gemini-key", msg("helpLinkLabel"), err => {
          googleError = String(err);
          renderSiteBox();
        }));
      }
    }
    const form = byId("connect-ai-google-form");
    if (form && !form.dataset.caiWired) {
      form.dataset.caiWired = "1";
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const input = byId("connect-ai-key");
        const key = (input?.value || "").trim();
        if (!key || savingKey) return;
        const call = invoke();
        if (!call) {
          googleError = msg("needDesktopOrWeb");
          renderSiteBox();
          return;
        }
        savingKey = true;
        googleError = "";
        renderSiteBox();
        try {
          await call("learn_key_set", { provider: "gemini", key });
          const tutor = await window.LearnUI?.tutor?.(true);
          const accepted = typeof window.LearnUI?.geminiAccepted === "function" ? window.LearnUI.geminiAccepted() : true;
          if (!accepted) {
            googleRejected = true;
            googleError = msg("emptyModels");
            void window.LearnUI?.refreshSettings?.();
            return;
          }
          if (!tutor) {
            googleError = msg("emptyModels");
            return;
          }
          if (byId("connect-ai-key")) byId("connect-ai-key").value = "";
          googleConnected = true;
          googleRejected = false;
          void window.LearnUI?.refreshSettings?.();
          finishClose(true);
        } catch (error) {
          googleError = error?.message || String(error);
        } finally {
          savingKey = false;
          renderSiteBox();
        }
      });
    }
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
    appStatus[appName] = msg(appName === "chatgpt" && access === "planner" ? "connectingChatGPT" : "connecting");
    renderAppBox();
    try {
      if (!call) throw new Error(msg("notAvailable"));
      const reply = await call("learn_connect_app", { app: appName, access });
      appStatus[appName] = typeof reply === "string" && reply.trim() ? reply.trim() : msg("connected");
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
    const pState = plannerState();
    const view = page("app", {
      access, isWeb: isWeb(), encodedAddr: encodeURIComponent(addr),
      signedIn: Boolean(pState.signedIn), syncing: Boolean(pState.syncing),
      on: Boolean(pState.on), plannerStatus: plannerError || pState.status || "",
      enabling, appStatus, appFallback, appBusy,
    });
    draw(box, view.view, async ([action, arg], event) => {
      if (action === "access") {
        if (!event.target?.checked) return;
        access = arg;
        appStatus = { claude: "", chatgpt: "", antigravity: "" };
        appFallback = { chatgpt: false, antigravity: false };
        renderAppBox();
      } else if (action === "settings") {
        goToSettings();
      } else if (action === "enablePlanner") {
        enabling = true;
        plannerError = "";
        renderAppBox();
        plannerError = (await window.PlannerAI?.setEnabled?.(true)) || "";
        enabling = false;
        renderAppBox();
      } else if (action === "claude") {
        const call = invoke();
        if (!call) {
          appStatus.claude = msg("copyFallback", { addr });
          renderAppBox();
          return;
        }
        try {
          await call("learn_open_link", { link: access === "planner" ? "claude-planner" : "claude-study" });
        } catch (error) {
          appStatus.claude = error?.message || String(error);
          renderAppBox();
        }
      } else if (action === "chatgptWeb") {
        await copyAddress(addr, "chatgpt");
        openExternalScheme("codex://settings");
      } else if (action === "connectApp") {
        void runDesktopConnect(arg);
      } else if (action === "copy") {
        await copyAddress(addr, arg);
      }
    });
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
    savingKey = false;
    disconnecting = false;
    enabling = false;
    plannerError = "";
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
