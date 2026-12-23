/* The planner has one colour scheme (cream). Loaded in <head> so the first paint is right
   even when Windows is in dark mode. An old bsd_appearance_v1 choice is ignored, not deleted. */
(function () {
  "use strict";
  document.documentElement.dataset.theme = "light";
  document.documentElement.style.colorScheme = "light";
  // Keep the native title bar light too (Tauri v2).
  try { window.__TAURI__?.window?.getCurrentWindow?.()?.setTheme?.("light")?.catch(() => {}); } catch { /* browser */ }
})();
