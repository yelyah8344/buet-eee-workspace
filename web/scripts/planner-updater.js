// In-app updates: a few seconds after launch, ask Rust (`update_check`) for a newer signed
// release. Settings > About has a button that asks at any time. A new release shows #update-dialog; "Update now" downloads, installs and restarts.
(() => {
  'use strict';
  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const dialog = document.getElementById('update-dialog');
  if (!invoke || !dialog || !dialog.showModal) return;

  const $ = id => document.getElementById(id);
  const heading = $('update-heading');
  const notes = $('update-notes');
  const status = $('update-status');
  const bar = $('update-progress');
  const installBtn = $('update-install');
  const laterBtn = $('update-later');
  let busy = false;

  const mb = n => (n / 1048576).toFixed(1) + ' MB';

  function show(info) {
    heading.textContent = 'Version ' + info.version + ' is ready';
    const text = (info.notes || '').trim();
    notes.textContent = text || 'A new version of BUET EEE Workspace is available.';
    status.textContent = 'You have ' + info.current + '. Your planner data stays as it is.';
    bar.hidden = true;
    if (!dialog.open) dialog.showModal();
  }

  async function install() {
    if (busy) return;
    busy = true;
    installBtn.disabled = laterBtn.disabled = true;
    bar.hidden = false;
    bar.removeAttribute('value');
    status.textContent = 'Downloading…';
    let unlisten = null;
    try {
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
    } catch (err) {
      status.textContent = 'Update failed: ' + err + '. Try again later.';
      installBtn.disabled = laterBtn.disabled = false;
      bar.hidden = true;
      busy = false;
    } finally {
      if (unlisten) unlisten();
    }
  }

  installBtn.addEventListener('click', install);
  laterBtn.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });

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

  // Offline or feed unreachable: stay silent, the planner works without it.
  setTimeout(() => {
    invoke('update_check').then(info => { if (info) show(info); }).catch(() => {});
  }, 4000);
})();
