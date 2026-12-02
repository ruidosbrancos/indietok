(() => {
  'use strict';

  const api = typeof browser !== 'undefined' ? browser : chrome;
  let isEnabled = true;
  let startUnmuted = true;

  function applySettings(enabled, unmuted) {
    isEnabled = enabled;
    startUnmuted = unmuted;
    document.documentElement.classList.toggle('indietok-disabled', !enabled);
    window.dispatchEvent(new CustomEvent('indietok:toggle', { detail: { enabled, startUnmuted } }));
    if (enabled) {
      ensureRepostTabVisible();
    }
  }

  api.storage?.local?.get({ enabled: true, startUnmuted: true }, (res) => {
    applySettings(res?.enabled !== false, res?.startUnmuted !== false);
  });

  api.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local') {
      const nextEnabled = 'enabled' in changes ? changes.enabled.newValue !== false : isEnabled;
      const nextUnmuted = 'startUnmuted' in changes ? changes.startUnmuted.newValue !== false : startUnmuted;
      applySettings(nextEnabled, nextUnmuted);
    }
  });

  const REPOST_TAB_SELECTOR = '[data-e2e="repost-tab"]';
  const OTHER_TABS_SELECTOR = '[data-e2e="videos-tab"], [data-e2e="favorites-tab"], [data-e2e="liked-tab"]';
  const BROWSE_CLOSE_SELECTOR = '[data-e2e="browse-close"], button[aria-label="Fechar"], button[aria-label="Close"]';

  let wasOnRepostTab = false;
  let pendingRepostRestore = false;
  let lastUrl = location.href;

  function isVideoUrl(url) {
    return /\/(video|photo)\/\d+/.test(url);
  }

  function isRepostTabSelected() {
    const tab = document.querySelector(REPOST_TAB_SELECTOR);
    return Boolean(tab && tab.getAttribute('aria-selected') === 'true');
  }

  function updateTabMemory() {
    if (isVideoUrl(location.href)) return;
    if (isRepostTabSelected()) {
      wasOnRepostTab = true;
    } else if (document.querySelector(`${OTHER_TABS_SELECTOR}[aria-selected="true"]`)) {
      wasOnRepostTab = false;
    }
  }

  function ensureRepostTabVisible() {
    if (!isEnabled) return;
    const tabs = document.querySelectorAll(REPOST_TAB_SELECTOR);
    for (const tab of tabs) {
      if (tab.style.display === 'none') {
        tab.style.display = '';
      }
      if (tab.hidden) {
        tab.hidden = false;
      }
      if (tab.getAttribute('aria-hidden') === 'true') {
        tab.removeAttribute('aria-hidden');
      }
      const computed = window.getComputedStyle(tab);
      if (computed.display === 'none') {
        tab.style.setProperty('display', 'flex', 'important');
      }
    }
  }

  function tryRestoreRepostTab() {
    if (!isEnabled) return;
    ensureRepostTabVisible();
    if (!pendingRepostRestore) return;

    const tab = document.querySelector(REPOST_TAB_SELECTOR);
    if (!tab) return;

    if (tab.getAttribute('aria-selected') !== 'true') {
      console.info('[TikTok Fixer] restoring repost-tab selection');
      tab.click();
      tab.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
  }

  function scheduleRepostTabChecks() {
    tryRestoreRepostTab();
    requestAnimationFrame(tryRestoreRepostTab);
    setTimeout(tryRestoreRepostTab, 50);
    setTimeout(tryRestoreRepostTab, 150);
    setTimeout(tryRestoreRepostTab, 350);
    setTimeout(tryRestoreRepostTab, 700);
    setTimeout(() => {
      tryRestoreRepostTab();
      pendingRepostRestore = false;
    }, 1500);
  }

  function handleUrlChange() {
    const currentUrl = location.href;
    if (currentUrl === lastUrl) return;

    const wasVideo = isVideoUrl(lastUrl);
    const isVideo = isVideoUrl(currentUrl);
    lastUrl = currentUrl;

    if (!wasVideo && isVideo) {
      if (wasOnRepostTab || isRepostTabSelected()) {
        pendingRepostRestore = true;
        console.info('[TikTok Fixer] video opened from repost-tab, will restore on close');
      }
    } else if (wasVideo && !isVideo) {
      console.info('[TikTok Fixer] returned from video, pendingRepostRestore=', pendingRepostRestore, 'wasOnRepostTab=', wasOnRepostTab);
      if (wasOnRepostTab) {
        pendingRepostRestore = true;
      }
      scheduleRepostTabChecks();
    } else {
      wasOnRepostTab = false;
      pendingRepostRestore = false;
      scheduleRepostTabChecks();
    }
  }

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      if (target.closest(REPOST_TAB_SELECTOR)) {
        wasOnRepostTab = true;
        return;
      }
      if (target.closest(OTHER_TABS_SELECTOR)) {
        wasOnRepostTab = false;
        return;
      }
      if (target.closest(BROWSE_CLOSE_SELECTOR)) {
        if (wasOnRepostTab) {
          pendingRepostRestore = true;
        }
        scheduleRepostTabChecks();
      }
    },
    true
  );

  window.addEventListener('popstate', () => {
    handleUrlChange();
    scheduleRepostTabChecks();
  });

  window.addEventListener('tiktok-fixer:nav', () => {
    handleUrlChange();
    scheduleRepostTabChecks();
  });

  const observer = new MutationObserver((mutations) => {
    updateTabMemory();

    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const target = mutation.target;
        if (target instanceof Element) {
          if (target.matches(REPOST_TAB_SELECTOR)) {
            ensureRepostTabVisible();
            if (pendingRepostRestore && target.getAttribute('aria-selected') !== 'true') {
              tryRestoreRepostTab();
            }
          } else if (
            pendingRepostRestore &&
            target.matches(OTHER_TABS_SELECTOR) &&
            target.getAttribute('aria-selected') === 'true'
          ) {
            tryRestoreRepostTab();
          }
        }
      } else if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
        for (const node of mutation.addedNodes) {
          if (node instanceof Element) {
            if (node.matches(REPOST_TAB_SELECTOR) || node.querySelector(REPOST_TAB_SELECTOR)) {
              tryRestoreRepostTab();
              break;
            }
          }
        }
      }
    }
  });

  function startObserver() {
    ensureRepostTabVisible();
    updateTabMemory();
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'hidden', 'aria-hidden', 'aria-selected'],
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
