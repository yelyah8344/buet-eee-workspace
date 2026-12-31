// Required in-app updates. Shortly after launch, and every half hour while the app is open, ask Rust
// (`update_check`) for a newer signed release. When there is one, #update-dialog blocks the planner
// until it is installed. Someone in the middle of work gets one short break to finish first.
// Being offline, or a download or save that fails, never locks anyone out of their planner.
(() => {
  'use strict';
  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const dialog = document.getElementById('update-dialog');
  if (!invoke || !dialog || !dialog.showModal) return;

  const EVERY = 30 * 60 * 1000, BREAK = 10 * 60 * 1000;
  const $ = id => document.getElementById(id);
  const heading = $('update-heading');
  const notes = $('update-notes');
  const status = $('update-status');
  const bar = $('update-progress');
  const installBtn = $('update-install');
  const laterBtn = $('update-later');
  let blocking = false;  // the dialog must stay open
  let busy = false;      // saving, downloading or installing
  let failed = false;    // the last try did not work, so "later" lets them carry on
  let onBreak = false, hadBreak = false;
  let lastCheck = 0;

  const mb = n => (n / 1048576).toFixed(1) + ' MB';

  function show(info, atLaunch) {
    if (blocking) return;
    blocking = true;
    failed = false;
    heading.textContent = 'Update to version ' + info.version;
    notes.textContent = (info.notes || '').trim() || 'A new version of BUET EEE Workspace is available.';
    status.textContent = 'You have ' + info.current + '. The planner needs this update before you carry on. Your data stays as it is.';
    bar.hidden = true;
    installBtn.disabled = laterBtn.disabled = false;
    installBtn.textContent = 'Update now';
    laterBtn.textContent = 'Finish my work first (10 minutes)';
    laterBtn.hidden = atLaunch || hadBreak;
    if (!dialog.open) dialog.showModal();
  }

  function release() {
    blocking = false;
    dialog.close();
  }

  function fail(message) {
    failed = true;
    status.textContent = message;
    bar.hidden = true;
    installBtn.disabled = laterBtn.disabled = false;
    installBtn.textContent = 'Try again';
    laterBtn.textContent = 'Carry on for now';
    laterBtn.hidden = false;
  }

  // Pages with unsaved work save it now, or name what they could not save.
  async function saveWork() {
    const unsaved = [];
    document.dispatchEvent(new CustomEvent('planner:save-work', { detail: { unsaved } }));
    if (unsaved.length) return 'Could not save ' + unsaved.join(' or ') + '. Carry on, save it yourself, then update.';
    for (let tries = 0; window.BSDStore?.status().pending; tries++) {
      if (tries === 50 && window.BSDStore.status().mirrored) break; // the data file is failing, but nothing is lost
      if (tries === 50) return 'Your latest changes are not saved yet, so the update has not started.';
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return '';
  }

  async function install() {
    if (busy) return;
    busy = true;
    installBtn.disabled = laterBtn.disabled = true;
    status.textContent = 'Saving your work…';
    let unlisten = null;
    try {
      const problem = await saveWork();
      if (problem) { fail(problem); return; }
      // A failed try uses up the update Rust was holding, so ask for it again.
      if (failed && !await invoke('update_check')) { release(); return; }
      failed = false;
      bar.hidden = false;
      bar.removeAttribute('value');
      status.textContent = 'Downloading…';
      if (tauri.event?.listen) {
        unlisten = await tauri.event.listen('planner-update-progress', e => {
          const { downloaded, total } = e.payload || {};
          if (total) {
            bar.max = total;
            bar.value = downloaded;
            status.textContent = 'Downloading ' + mb(downloaded) + ' of ' + mb(total);
          } else {
            status.textContent = 'Downloading ' + mb(downloaded);
          }
        });
      }
      await invoke('update_install');
      status.textContent = 'Installing. The planner will restart by itself.';
      return;
    } catch (err) {
      fail('Update failed: ' + err + '. Check your connection and try again.');
    } finally {
      if (failed || !blocking) busy = false;
      if (unlisten) unlisten();
    }
  }

  installBtn.addEventListener('click', install);
  laterBtn.addEventListener('click', () => {
    if (busy) return;
    if (!failed) {
      hadBreak = onBreak = true;
      setTimeout(() => { onBreak = false; check(); }, BREAK);
    }
    release();
  });
  // Escape, and shortcuts that open something over the dialog, do nothing while it blocks.
  dialog.addEventListener('cancel', e => { if (blocking) e.preventDefault(); });
  dialog.addEventListener('close', () => { if (blocking) dialog.showModal(); });
  window.addEventListener('keydown', e => {
    if (!blocking || (!e.ctrlKey && !e.metaKey && !e.altKey && ['Tab', 'Enter', ' '].includes(e.key))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  // Offline or feed unreachable: stay silent, the planner works without it.
  async function check(atLaunch = false) {
    if (blocking || onBreak) return;
    lastCheck = Date.now();
    try {
      const info = await invoke('update_check');
      if (info && !onBreak) show(info, atLaunch);
    } catch { /* asks again later */ }
  }

  const checkBtn = $('update-check');
  const checkStatus = $('update-check-status');
  checkBtn.addEventListener('click', async () => {
    checkBtn.disabled = true;
    checkStatus.textContent = 'Checking…';
    try {
      const info = await invoke('update_check');
      checkStatus.textContent = info ? 'Version ' + info.version + ' is available.' : 'You have the latest version.';
      if (info) show(info);
    } catch {
      checkStatus.textContent = 'Could not check for updates. Check your connection and try again.';
    }
    checkBtn.disabled = false;
  });

  setTimeout(() => check(true), 4000);
  setInterval(() => check(), EVERY);
  // Timers stop while the PC sleeps, so look again when the window comes back.
  window.addEventListener('focus', () => { if (lastCheck && Date.now() - lastCheck >= EVERY) check(); });
})();
