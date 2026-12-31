// All runtime, worker and quantized model files are packaged with this build.
(function () {
  "use strict";
  const base = new URL("assets/smol/", document.baseURI);
  let engine, idle;
  function release() {
    clearTimeout(idle);
    const previous = engine;
    engine = null;
    if (previous) void previous.exit().catch(() => {});
  }
  async function reply(messages, signal) {
    clearTimeout(idle);
    signal.throwIfAborted();
    signal.addEventListener("abort",release,{ once:true });
    try {
      if (!engine) {
        const { Wllama } = await import(new URL("runtime.js",base).href);
        const parts = [];
        for (let i = 0; i < 6; i++) {
          const response = await fetch(new URL(i + ".bin",base), { signal });
          if (!response.ok) throw new Error("Local chat files are unavailable. Open the website online once to cache them.");
          parts.push(await response.blob());
        }
        const model = new File(parts,"smol.gguf");
        if (model.size !== 105454432) throw new Error("Incomplete local model. Reload the site online.");
        signal.throwIfAborted();
        engine = new Wllama({ default:new URL("wllama.wasm",base).href });
        await engine.loadModel([model], { n_threads:1, n_gpu_layers:0, n_ctx:2048 });
      }
      signal.throwIfAborted();
      // Whole recent exchanges, only when they fit the small context (blood/tutor.blood).
      const recent = window.PlannerBlood.ask("tutor_tool", "recent", { messages });
      const response = await engine.createChatCompletion({
        messages:[{role:"system",content:"You are a helpful assistant. Give a short, clear answer. You cannot access or change planner data."},...recent],
        temperature:0.25, max_tokens:180, top_p:0.9
      });
      const text = response.choices[0].message.content.trim();
      if (!text) throw new Error("No reply. Try a shorter question.");
      idle = setTimeout(release,180000);
      return text;
    } catch (error) {
      if (!signal.aborted) release();
      throw error;
    } finally {
      signal.removeEventListener("abort",release);
    }
  }
  window.LocalChat = { reply };
})();
