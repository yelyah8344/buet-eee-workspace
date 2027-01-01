(function () {
  "use strict";
  if (!window.PlannerAccount) return;

  const $ = id => document.getElementById(id);
  const { ask, draw } = window.PlannerView;
  const page = (part, data) => ask("labTools", { part, ...data });
  const msg = key => page("bookMessage", { key });
  const panel = $("course-books");
  const term = $("books-term");
  const chapters = $("books-chapters");
  const status = $("books-status");
  const terms = new Map();
  let access;

  function hide() {
    access?.abort();
    panel.hidden = true;
    terms.clear();
    for (const node of [term, chapters, status]) node.replaceChildren();
    document.dispatchEvent(new Event("planner:books-availability"));
  }

  async function open(book, button) {
    const { signal } = access;
    button.disabled = true;
    status.textContent = msg("opening");
    try {
      const reply = await window.PlannerAccount.fetchBooks({ bookKey: book.key, signal });
      if (signal.aborted) return;
      if (!reply || reply.status === 401 || reply.status === 403) return hide();
      if (reply.status === 429) {
        status.textContent = msg("limit");
        return;
      }
      if (!reply.ok) throw new Error("PDF unavailable");
      const data = await reply.arrayBuffer();
      if (!signal.aborted && button.isConnected && panel.closest(".view.active")) {
        await window.PlannerHandbookReader.open({
          title: book.title, fileName: book.key.split("/").pop(), data, allowDownload: false, signal,
        });
      }
      if (!signal.aborted && button.isConnected) status.textContent = "";
    } catch {
      if (!signal.aborted && button.isConnected) status.textContent = msg("openFailed");
    } finally {
      button.disabled = false;
    }
  }

  // One closed folder per course; opening it shows that course's chapters.
  function chooseTerm() {
    status.textContent = "";
    const current = terms.has(term.value) ? term.value : [...terms.keys()][0];
    if (current !== undefined) term.value = current;
    const courseMap = terms.get(current) || new Map();
    const bookMap = new Map();
    const folders = [...courseMap].map(([label, books]) => {
      for (const b of books) bookMap.set(b.key, b);
      return { label, books: books.map(b => ({ key: b.key, title: b.title })) };
    });
    draw(chapters, page("bookChapters", { folders }), ([action, key], event) => {
      if (action === "open") {
        const book = bookMap.get(key);
        if (book) void open(book, event.target);
      }
    });
  }

  async function refresh() {
    hide();
    access = new AbortController();
    const { signal } = access;
    let index;
    for (const wait of [0, 2000, 8000]) {
      if (wait) await new Promise(done => setTimeout(done, wait));
      if (signal.aborted) return;
      try {
        const reply = await window.PlannerAccount.fetchBooks({ signal });
        if (!reply || (!reply.ok && reply.status < 500)) return;
        if (reply.ok) { index = await reply.json(); break; }
      } catch { /* offline or a server hiccup: try again */ }
    }
    if (signal.aborted || !Array.isArray(index) || !index.length) return;
    for (const book of index) {
      if (!terms.has(book.term)) terms.set(book.term, new Map());
      const courses = terms.get(book.term);
      if (!courses.has(book.course)) courses.set(book.course, []);
      courses.get(book.course).push(book);
    }
    draw(term, page("bookTerms", { terms: [...terms.keys()] }), () => {});
    chooseTerm();
    panel.hidden = false;
    document.dispatchEvent(new Event("planner:books-availability"));
  }

  term.addEventListener("change", chooseTerm);
  document.addEventListener("planner:account-session", refresh);
  // The session can be announced before this script loads.
  if (window.PlannerAccount.ready()) refresh();
  document.addEventListener("planner:view", event => {
    if (event.detail === "academics" && panel.hidden) return refresh();
  });
  window.CourseBooks = Object.freeze({
    available: () => !panel.hidden,
    focus() {
      if (!panel.hidden) panel.focus();
    },
  });
})();
