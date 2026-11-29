(() => {
  'use strict';

  const api = typeof browser !== 'undefined' ? browser : chrome;
  const versionEl = document.getElementById('version');
  const toggleEl = document.getElementById('toggle');
  const dotEl = document.getElementById('status-dot');
  const statusTextEl = document.getElementById('status-text');
  const listEl = document.getElementById('fixes-list');

  if (versionEl && api.runtime?.getManifest) {
    const { version } = api.runtime.getManifest();
    if (version) {
      versionEl.textContent = version;
    }
  }

  function renderState(enabled) {
    if (toggleEl) toggleEl.checked = enabled;
    if (dotEl) dotEl.classList.toggle('is-off', !enabled);
    if (listEl) listEl.classList.toggle('is-off', !enabled);
    if (statusTextEl) statusTextEl.textContent = enabled ? 'Active' : 'Off';
  }

  api.storage.local.get({ enabled: true }, (res) => {
    renderState(res?.enabled !== false);
  });

  if (toggleEl) {
    toggleEl.addEventListener('change', () => {
      const enabled = toggleEl.checked;
      renderState(enabled);
      api.storage.local.set({ enabled });
    });
  }
})();
