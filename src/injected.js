(() => {
  'use strict';

  let isEnabled = true;
  let startUnmuted = true;
  let userMuted = false;
  let pendingGestureUnmute = false;

  const DM_EDITOR_CONTAINER = '[data-e2e="dm-new-input-editor"]';
  const DM_TEXTBOX_SELECTOR = '.public-DraftEditor-content[contenteditable="true"][role="textbox"]';

  // 1. Notify content script on SPA navigation (pushState / replaceState)
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    if (typeof original === 'function') {
      history[method] = function (...args) {
        const result = original.apply(this, args);
        window.dispatchEvent(new CustomEvent('tiktok-fixer:nav'));
        return result;
      };
    }
  }

  // 2. Draft.js React Fiber helpers
  function getReactFiber(element) {
    if (!element) return null;
    for (const key of Object.keys(element)) {
      if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
        return element[key];
      }
    }
    return null;
  }

  function findDraftEditorTarget(container) {
    const textbox = container.querySelector(DM_TEXTBOX_SELECTOR);
    const root = container.querySelector('.DraftEditor-root') || textbox;
    let fiber = getReactFiber(root) || getReactFiber(textbox);
    let steps = 0;

    while (fiber && steps < 35) {
      const props = fiber.memoizedProps || fiber.stateNode?.props;
      if (props && props.editorState && typeof props.onChange === 'function') {
        return { props, instance: fiber.stateNode, textbox };
      }
      fiber = fiber.return;
      steps += 1;
    }
    return null;
  }

  function getEditorPlainText(editorState) {
    try {
      return editorState.getCurrentContent().getPlainText('\n') || '';
    } catch {
      return '';
    }
  }

  function createEditorStateWithText(editorState, text) {
    const EditorStateCtor = editorState.constructor;
    const content = editorState.getCurrentContent();
    const ContentStateCtor = content.constructor;
    const decorator = typeof editorState.getDecorator === 'function' ? editorState.getDecorator() : undefined;

    if (text === '') {
      return EditorStateCtor.createEmpty(decorator);
    }

    if (typeof ContentStateCtor.createFromText === 'function') {
      const newContent = ContentStateCtor.createFromText(text);
      if (typeof EditorStateCtor.createWithContent === 'function') {
        return EditorStateCtor.createWithContent(newContent, decorator);
      }
      return EditorStateCtor.push(editorState, newContent, 'insert-characters');
    }

    return EditorStateCtor.createEmpty(decorator);
  }

  function autoResizeTextarea(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  }

  function findSendButton(container) {
    const inputArea = container.closest('[class*="DivInputAreaContainer"]') || container.parentElement;
    const row = inputArea?.parentElement;
    if (!row) return null;

    const explicit = row.querySelector('[data-e2e="dm-send-btn"], [data-e2e="message-send"]');
    if (explicit) return explicit;

    // The send icon sits outside the rounded input pill (inputArea)
    const outside = Array.from(row.children).filter((child) => child !== inputArea && !child.contains(inputArea));
    for (const el of outside) {
      const clickable = el.matches('button, [role="button"], svg') ? el : el.querySelector('button, [role="button"], svg');
      if (clickable) return clickable;
    }
    return null;
  }

  function hideOriginalChildren(container, textarea) {
    for (const child of Array.from(container.children)) {
      if (child !== textarea && child instanceof HTMLElement) {
        if (isEnabled) {
          if (child.style.display !== 'none') {
            child.style.setProperty('display', 'none', 'important');
          }
        } else if (child.style.display === 'none') {
          child.style.display = '';
        }
      }
    }
    const tb = container.querySelector(DM_TEXTBOX_SELECTOR);
    if (tb instanceof HTMLElement) {
      if (isEnabled) {
        if (tb.style.display !== 'none') {
          tb.style.setProperty('display', 'none', 'important');
        }
      } else if (tb.style.display === 'none') {
        tb.style.display = '';
      }
    }
  }

  function attachNativeTextarea(container) {
    if (!container) return;
    const existingTextarea = container.querySelector('.tiktok-fixer-dm-textarea');
    if (existingTextarea) {
      hideOriginalChildren(container, existingTextarea);
      return;
    }

    const hiddenTextbox = container.querySelector(DM_TEXTBOX_SELECTOR);
    const placeholder = hiddenTextbox?.getAttribute('aria-label') || 'Send a message...';

    const textarea = document.createElement('textarea');
    textarea.className = 'tiktok-fixer-dm-textarea';
    textarea.rows = 1;
    textarea.placeholder = placeholder;
    textarea.setAttribute('aria-label', placeholder);
    textarea.spellcheck = false;

    container.classList.add('tiktok-fixer-replaced');
    container.appendChild(textarea);
    hideOriginalChildren(container, textarea);

    let lastUserInputAt = 0;
    let ignoreDraftObserverUntil = 0;

    function syncTextareaToDraft() {
      const target = findDraftEditorTarget(container);
      if (!target) return;

      const currentStateText = getEditorPlainText(target.props.editorState);
      if (currentStateText === textarea.value) return;

      const nextState = createEditorStateWithText(target.props.editorState, textarea.value);
      if (target.instance && typeof target.instance.update === 'function') {
        target.instance.update(nextState);
      } else {
        target.props.onChange(nextState);
      }
    }

    function resetTextareaAfterSend() {
      ignoreDraftObserverUntil = Date.now() + 800;
      textarea.value = '';
      autoResizeTextarea(textarea);
    }

    textarea.addEventListener('input', () => {
      lastUserInputAt = Date.now();
      autoResizeTextarea(textarea);
      syncTextareaToDraft();
    });

    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (textarea.value.trim() === '') return;

        syncTextareaToDraft();

        const sendBtn = findSendButton(container);
        if (sendBtn) {
          sendBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
          resetTextareaAfterSend();
          return;
        }

        const target = findDraftEditorTarget(container);
        if (target?.textbox) {
          target.textbox.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true,
            })
          );
          resetTextareaAfterSend();
        }
      }
    });

    // Clicking the container focuses our native textarea
    container.addEventListener('mousedown', (event) => {
      if (event.target !== textarea) {
        event.preventDefault();
        textarea.focus();
      }
    });

    // Hook direct clicks on the external Send button
    const inputArea = container.closest('[class*="DivInputAreaContainer"]') || container.parentElement;
    const row = inputArea?.parentElement;
    if (row && !row.dataset.tiktokFixerSendHooked) {
      row.dataset.tiktokFixerSendHooked = '1';
      row.addEventListener(
        'click',
        (event) => {
          const el = event.target instanceof Element ? event.target : null;
          if (!el || (inputArea && inputArea.contains(el))) return;

          const sendBtn = findSendButton(container);
          if (sendBtn && (el === sendBtn || sendBtn.contains(el))) {
            if (textarea.value.trim() === '') {
              syncTextareaToDraft();
              event.preventDefault();
              event.stopImmediatePropagation();
              return;
            }
            resetTextareaAfterSend();
          }
        },
        true
      );
    }

    // Mirror external Draft.js changes (e.g. emoji picker) ONLY when user is not actively typing or just sent
    const draftRoot = container.querySelector('.DraftEditor-root');
    if (draftRoot) {
      draftRoot.style.setProperty('display', 'none', 'important');
      const draftObserver = new MutationObserver(() => {
        if (
          document.activeElement === textarea ||
          Date.now() - lastUserInputAt < 350 ||
          Date.now() < ignoreDraftObserverUntil
        ) {
          return;
        }
        const target = findDraftEditorTarget(container);
        if (!target) return;
        const stateText = getEditorPlainText(target.props.editorState);
        if (stateText !== textarea.value) {
          textarea.value = stateText;
          autoResizeTextarea(textarea);
        }
      });
      draftObserver.observe(draftRoot, { childList: true, subtree: true, characterData: true });
    }
  }

  function scanForDmEditors() {
    const containers = document.querySelectorAll(DM_EDITOR_CONTAINER);
    for (const container of containers) {
      if (isEnabled) {
        attachNativeTextarea(container);
      } else {
        const ta = container.querySelector('.tiktok-fixer-dm-textarea');
        if (ta) {
          container.classList.remove('tiktok-fixer-replaced');
          hideOriginalChildren(container, ta);
        }
      }
    }
  }

  window.addEventListener('indietok:toggle', (event) => {
    isEnabled = event.detail?.enabled !== false;
    if (typeof event.detail?.startUnmuted === 'boolean') {
      startUnmuted = event.detail.startUnmuted;
    }
    scanForDmEditors();
    if (isEnabled && startUnmuted && !userMuted) {
      for (const v of document.querySelectorAll('video')) {
        if (!v.paused && v.muted && getVisibleMediaArea(v) > 0) {
          tryUnmuteVideo(v);
        }
      }
    }
  });

  function tryUnmuteVideo(video) {
    if (!isEnabled || !startUnmuted || userMuted) return;
    if (!(video instanceof HTMLVideoElement) || !video.muted) return;
    if (getVisibleMediaArea(video) <= 0) return;

    const wasPlaying = !video.paused;
    video.muted = false;
    if (video.volume === 0) {
      video.volume = 1;
    }

    if (wasPlaying) {
      // If browser autoplay policy blocked unmuted playback before a user gesture,
      // restore muted playback and wait for the first click/keypress to unmute.
      queueMicrotask(() => {
        if (video.paused) {
          video.muted = true;
          pendingGestureUnmute = true;
          video.play().catch(() => {});
        } else {
          pendingGestureUnmute = false;
          enforceSingleUnmutedMedia(video);
        }
      });
    } else {
      enforceSingleUnmutedMedia(video);
    }
  }

  // Respect manual user mute/unmute clicks
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('[data-e2e*="sound"], [data-e2e*="mute"], [aria-label*="Mute"], [aria-label*="Silenciar"], [aria-label*="Mudo"], [aria-label*="Unmute"], [aria-label*="Ativar som"]')) {
        setTimeout(() => {
          const activeVideo = Array.from(document.querySelectorAll('video')).find(
            (v) => !v.paused && getVisibleMediaArea(v) > 0
          );
          if (activeVideo) {
            userMuted = activeVideo.muted;
          }
        }, 50);
      }
    },
    true
  );

  function handleFirstGestureUnmute() {
    if (!pendingGestureUnmute || !isEnabled || !startUnmuted || userMuted) return;
    pendingGestureUnmute = false;
    for (const v of document.querySelectorAll('video')) {
      if (!v.paused && v.muted && getVisibleMediaArea(v) > 0) {
        v.muted = false;
        if (v.volume === 0) v.volume = 1;
        enforceSingleUnmutedMedia(v);
      }
    }
  }

  document.addEventListener('pointerdown', handleFirstGestureUnmute, true);
  document.addEventListener('keydown', handleFirstGestureUnmute, true);

  // Prevent duplicate/echoed audio when TikTok plays two videos simultaneously (e.g. DM preview + modal)
  function getVisibleMediaArea(media) {
    if (!(media instanceof Element)) return 0;
    const rect = media.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return 0;
    const style = window.getComputedStyle(media);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return 0;
    }
    return rect.width * rect.height;
  }

  function enforceSingleUnmutedMedia(triggerEl) {
    if (!isEnabled) return;

    const playingUnmuted = Array.from(document.querySelectorAll('video, audio')).filter(
      (m) => !m.paused && !m.ended && !m.muted && m.volume > 0
    );
    if (playingUnmuted.length <= 1) return;

    let winner = playingUnmuted[0];
    let bestArea = getVisibleMediaArea(winner);

    for (let i = 1; i < playingUnmuted.length; i += 1) {
      const candidate = playingUnmuted[i];
      const area = getVisibleMediaArea(candidate);
      if (area > bestArea || (area === bestArea && candidate === triggerEl)) {
        winner = candidate;
        bestArea = area;
      }
    }

    for (const media of playingUnmuted) {
      if (media !== winner) {
        media.pause();
      }
    }
  }

  document.addEventListener(
    'play',
    (event) => {
      if (event.target instanceof HTMLMediaElement) {
        if (event.target instanceof HTMLVideoElement) {
          tryUnmuteVideo(event.target);
        }
        enforceSingleUnmutedMedia(event.target);
      }
    },
    true
  );

  document.addEventListener(
    'playing',
    (event) => {
      if (event.target instanceof HTMLVideoElement) {
        tryUnmuteVideo(event.target);
        enforceSingleUnmutedMedia(event.target);
      }
    },
    true
  );

  document.addEventListener(
    'volumechange',
    (event) => {
      if (event.target instanceof HTMLMediaElement && !event.target.paused && !event.target.muted) {
        enforceSingleUnmutedMedia(event.target);
      }
    },
    true
  );

  const bodyObserver = new MutationObserver(() => {
    scanForDmEditors();
  });

  function init() {
    scanForDmEditors();
    if (document.body) {
      bodyObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
