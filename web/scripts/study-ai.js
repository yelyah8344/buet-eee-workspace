/* These one-shot study requests use the configured Learn tutor and never send planner data. */
(function () {
  "use strict";

  const { ask: viewAsk, create } = window.PlannerView;
  const screen = (part, data) => viewAsk("studyAI", { part, ...data });
  const normalize = value => String(value).normalize("NFKC").replace(/\u00ad/g, "").replace(/\s+/g, " ").trim();
  const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
  const BASE = window.PlannerBlood.ask("screen_tool", "fixed", { name: "studyAIBase" });
  const instructions = window.PlannerBlood.ask("screen_tool", "fixed", { name: "studyAIModes" });

  // Answers are checked in Blood (blood/study.blood). Quotes are compared after Unicode clean-up.
  const studyTool = (op, input) => window.PlannerBlood.ask("study_tool", op, input);
  function output(raw, mode, pages = [], count = 0) {
    const citations = (Array.isArray(raw?.citations) ? raw.citations : [])
      .map(item => ({ page: item?.page, quote: normalize(text(item?.quote, 460)) }));
    return studyTool("answer", {
      raw: { ...raw, citations }, mode, count,
      pages: pages.map(({ page, content }) => ({ page, content: normalize(content) })),
    });
  }

  async function readPages(file, from, to, signal, onTask) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal.throwIfAborted();
    const task = await window.PlannerHandbookReader.loadDocument(bytes);
    try {
      signal.throwIfAborted();
      onTask(task);
      const pdf = await task.promise;
      if (to > pdf.numPages) throw new Error(screen("message", { key: "pageLimit", pages: pdf.numPages }));
      const pages = [];
      for (let n = from; n <= to; n++) {
        signal.throwIfAborted();
        const page = await pdf.getPage(n);
        const { items } = await page.getTextContent();
        page.cleanup();
        const content = normalize(items.map(item => item.str || "").join(" ")).slice(0, 5500);
        if (content) pages.push({ page: n, content });
      }
      if (!pages.length) throw new Error(screen("message", { key: "noText" }));
      return pages;
    } finally {
      onTask(null);
      await task.destroy().catch(() => {});
    }
  }

  const validate = ({ file, mode, first, last }) => { studyTool("attachment", { type: file.type, size: file.size, mode, first, last }); };

  async function ask(attachment, request, tutor, job) {
    const { file, mode, first, last } = attachment;
    const { signal } = job.controller;
    const message = { request };
    const images = [];
    if (mode === "textbook") {
      message.pages = await readPages(file, first, last, signal, task => { job.task = task; });
    } else {
      images.push(await window.LearnUI.imageBase64(file));
    }
    signal.throwIfAborted();
    job.sent();
    const reply = await window.LearnUI.chat({
      system: BASE + "\n" + instructions[mode], schema: "workspace",
      messages: [{ role: "user", content: JSON.stringify(message), ...(images.length ? { images } : {}) }],
      model: images.length ? window.LearnStore.getSettings().vision || tutor.id : tutor.id,
      onTicket: ticket => { job.ticket = ticket; }
    });
    signal.throwIfAborted();
    return output(window.LearnStore.parseJson(reply), mode, message.pages);
  }

  function appendSources(box, message) {
    const trees = screen("sources", {
      equation: Boolean(message.equation),
      content: message.equation ? String(message.content ?? "") : "",
      citations: message.citations ? message.citations.map(c => ({ page: c.page, quote: String(c.quote ?? "") })) : null,
    });
    const nodes = trees.map(create);
    if (message.equation && nodes.length >= 2) {
      const [latex, copy] = nodes;
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(latex.value);
          copy.textContent = screen("message", { key: "copied" });
        } catch {
          latex.select();
          copy.textContent = screen("message", { key: "selected" });
        }
      });
    }
    box.append(...nodes);
  }

  window.StudyAI = Object.freeze({ output, validate, ask, appendSources });
})();
