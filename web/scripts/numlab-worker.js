/* Classic worker; the engine and workspace live off the UI thread. */
"use strict";

try {
  importScripts("planner-blood.js", "numlab-lang.js");
  const lab = self.NumLab.create();
  let running = false, inputRequest, nextId = 0;
  self.onmessage = async ({ data }) => {
    if (data.type === "input-response" && inputRequest?.id === data.id && typeof data.answer === "string") {
      const { resolve } = inputRequest;
      inputRequest = undefined;
      resolve(data.answer);
      return;
    }
    if (data.type !== "run" || running) return;
    running = true;
    try {
      const result = await lab.runInteractive(data.code, data.offset, request => new Promise(resolve => {
        const id = ++nextId;
        inputRequest = { id, resolve };
        self.postMessage({ type: "input-request", id, ...request });
      }));
      self.postMessage({ type: "result", ...result });
    } catch {
      self.postMessage({ type: "load-error", message: "This script needed more memory than the lab has. The workspace was cleared." });
    } finally {
      running = false;
      inputRequest = undefined;
    }
  };
  self.postMessage({ type: "ready" });
} catch (error) {
  self.postMessage({ type: "load-error", message: error.message });
}
