(() => {
  "use strict";
  const invoke = window.__TAURI__?.core?.invoke;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const { userAgent = "", brave } = window.navigator || globalThis.navigator || {};
  const edge = /Edg(A|iOS)?\//.test(userAgent);
  const mode = invoke && window.PLANNER_WEB !== true ? "windows"
    : Recognition && !brave && !edge ? "browser" : "";
  const note = mode === "windows" ? "Opens Windows voice typing. Microsoft may process your voice online. Check the words before you press Ask."
    : mode === "browser" ? "Your browser's maker may process your voice online. Check the words before you press Ask."
    : userAgent.includes("Edg/") && userAgent.includes("Windows") ? "To speak instead of typing, click the box and press Windows key + H. Microsoft may process your voice online."
    : "";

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
      if (["service-not-allowed", "network", "language-not-supported"].includes(code)) {
        onError("Speech does not work in this browser right now. Your keyboard's own microphone may work.", true);
        return;
      }
      const messages = {
        "not-allowed": "Allow the microphone for this site in your browser, then try again.",
        "audio-capture": "No microphone was found.",
        "no-speech": "I didn't hear anything. Try again.",
      };
      onError(messages[code] || "Dictation stopped. Try again.", false);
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
