(() => {
  "use strict";
  const invoke = window.__TAURI__?.core?.invoke;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const { userAgent = "", brave } = window.navigator || globalThis.navigator || {};
  const edge = /Edg(A|iOS)?\//.test(userAgent);
  const screen = (part, data) => window.PlannerView.ask("dictation", { part, ...data });
  const { mode, note } = screen("setup", {
    desktop: Boolean(invoke && window.PLANNER_WEB !== true),
    hasRecognition: Boolean(Recognition),
    brave: Boolean(brave),
    edge,
    windowsEdge: userAgent.includes("Edg/") && userAgent.includes("Windows"),
  });

  function start({ onText, onEnd, onError }) {
    const idle = { stop() {}, abort() {} };
    if (mode === "windows") {
      invoke("start_voice_typing").catch(error => onError(error?.message || String(error))).finally(onEnd);
      return idle;
    }
    if (!mode) return idle;

    let active = true;
    function end() {
      if (!active) return;
      active = false;
      onEnd();
    }
    function fail(code) {
      if (!active || code === "aborted") return;
      const reply = screen("error", { code: code || "" });
      onError(reply.message, reply.hide);
    }
    let recognition;
    try {
      recognition = new Recognition();
      // Chrome on Android repeats earlier words in every new result when this is on.
      recognition.continuous = !/Android/.test(userAgent);
      recognition.interimResults = true;
      recognition.lang = "en-US";
      recognition.onresult = event => {
        if (active) onText(Array.from(event.results, result => result[0].transcript).join(" ").trim().replace(/\s+/g, " "));
      };
      recognition.onerror = event => fail(event.error);
      recognition.onend = end;
      recognition.start();
    } catch (error) {
      fail(error.name === "NotAllowedError" ? "not-allowed" : error.error);
      end();
    }
    return {
      stop() { if (active) recognition.stop(); },
      abort() {
        if (!active) return;
        active = false;
        recognition.abort();
      },
    };
  }

  window.Dictation = { mode, note, start };
})();
