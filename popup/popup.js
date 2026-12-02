(() => {
  'use strict';

  const api = typeof browser !== 'undefined' ? browser : chrome;
  const versionEl = document.getElementById('version');
  const toggleEl = document.getElementById('toggle');
  const unmutedEl = document.getElementById('toggle-unmuted');
  const dotEl = document.getElementById('status-dot');
  const statusTextEl = document.getElementById('status-text');
  const listEl = document.getElementById('fixes-list');

  if (versionEl && api.runtime?.getManifest) {
    const { version } = api.runtime.getManifest();
    if (version) {
      versionEl.textContent = version;
    }
  }

  function renderState(enabled, startUnmuted) {
    if (toggleEl) toggleEl.checked = enabled;
    if (unmutedEl) {
      unmutedEl.checked = startUnmuted;
      unmutedEl.disabled = !enabled;
    }
    if (dotEl) dotEl.classList.toggle('is-off', !enabled);
    if (listEl) listEl.classList.toggle('is-off', !enabled);
    if (statusTextEl) statusTextEl.textContent = enabled ? 'Active' : 'Off';
  }

  api.storage.local.get({ enabled: true, startUnmuted: true }, (res) => {
    renderState(res?.enabled !== false, res?.startUnmuted !== false);
  });

  if (toggleEl) {
    toggleEl.addEventListener('change', () => {
      const enabled = toggleEl.checked;
      const startUnmuted = unmutedEl ? unmutedEl.checked : true;
      renderState(enabled, startUnmuted);
      api.storage.local.set({ enabled });
    });
  }

  if (unmutedEl) {
    unmutedEl.addEventListener('change', () => {
      const startUnmuted = unmutedEl.checked;
      api.storage.local.set({ startUnmuted });
    });
  }
})();
