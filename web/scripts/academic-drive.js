(function () {
  "use strict";
  const account = window.PlannerAccount;
  const card = document.getElementById("course-drive");
  const list = document.getElementById("course-drive-folders");
  const status = document.getElementById("course-drive-status");
  const desktop = !window.PLANNER_WEB && window.__TAURI__?.core?.invoke;
  if (!account || !card || !list || !status) return;
  const { ask, replace } = window.PlannerView;
  const screen = (part, data) => ask("academicDrive", { part, ...data });

  let pending;
  async function refresh() {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    card.hidden = true;
    replace(list, [], () => {});
    status.textContent = "";
    try {
      const data = await account.fetchDriveFolders({ signal: request.signal });
      if (request.signal.aborted || !Array.isArray(data?.folders)) return;
      const view = screen("folders", {
        folders: data.folders.map(folder => ({
          id: typeof folder?.id === "string" ? folder.id : "",
          term: typeof folder?.term === "string" ? folder.term : "",
        })),
      });
      replace(list, view.items, async ([action, id], event) => {
        if (!desktop || action !== "open") return;
        event.preventDefault();
        try {
          await desktop("learn_open_link", { link: "drive-folder:" + id });
        } catch {
          if (!request.signal.aborted) status.textContent = screen("message", { key: "openFailed" });
        }
      });
      card.hidden = view.hidden;
    } catch {
      // Keep the card hidden if the session cannot be verified.
    }
  }

  document.addEventListener("planner:account-session", refresh);
  document.addEventListener("planner:view", event => {
    if (event.detail === "academics") refresh();
  });
  refresh();
})();
