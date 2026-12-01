/**
 * 内容脚本：在 paste 事件捕获阶段拦截剪贴板文本，补全后插入真实输入框。
 * 关键加固：
 *  - 在 window 捕获阶段监听（比页面自身监听器更早）
 *  - 沿 composedPath 穿透 Shadow DOM 找输入框
 *  - 支持 iframe（manifest 中 all_frames / match_about_blank）
 *  - 诊断信息写入 chrome.storage，供弹窗排查
 */
(function () {
  'use strict';

  // 防止 manifest 注入与后台 executeScript 重复注入造成重复监听
  if (window.__linkCompleterInjected) return;
  window.__linkCompleterInjected = true;

  var SETTINGS_KEY = 'linkCompleterSettings';
  var DEBUG_KEY = 'linkCompleterDebug';
  var settings = null;
  var toastTimer = null;

  function applySettings(data) {
    settings = Object.assign(
      {},
      window.LinkCompleter.DEFAULT_SETTINGS,
      data && data[SETTINGS_KEY]
    );
  }

  function loadSettings() {
    try {
      chrome.storage.local.get(SETTINGS_KEY, function (data) {
        applySettings(data);
      });
    } catch (e) {
      applySettings(null);
    }
  }

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') {
      var t = (el.getAttribute('type') || 'text').toLowerCase();
      return (
        ['text', 'search', 'url', 'email', 'tel', 'password'].indexOf(t) !== -1
      );
    }
    if (el.isContentEditable === true) return true;
    var ce = el.getAttribute && el.getAttribute('contenteditable');
    return ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false';
  }

  /** 穿透 Shadow DOM 找到真正的焦点元素 */
  function deepActiveElement() {
    var el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }
    return el;
  }

  /** 在事件路径、祖先链和深层焦点中查找可编辑目标 */
  function findEditable(event) {
    var path = event.composedPath ? event.composedPath() : [];
    for (var i = 0; i < path.length; i++) {
      if (isEditable(path[i])) return path[i];
    }
    var t = event.target;
    if (t && t.closest) {
      var c = t.closest('textarea,input,[contenteditable]');
      if (isEditable(c)) return c;
    }
    var active = deepActiveElement();
    if (isEditable(active)) return active;
    return null;
  }

  /** 通过原生 value setter 赋值，兼容 React / Vue 等受控组件 */
  function setInputValue(el, value, caret) {
    var proto =
      el.tagName.toLowerCase() === 'textarea'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, value);
    if (typeof el.setSelectionRange === 'function') {
      el.setSelectionRange(caret, caret);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function insertText(el, text) {
    var tag = el.tagName && el.tagName.toLowerCase();

    if (tag === 'input' || tag === 'textarea') {
      var start =
        typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
      var end = typeof el.selectionEnd === 'number' ? el.selectionEnd : start;
      var value = el.value.slice(0, start) + text + el.value.slice(end);
      setInputValue(el, value, start + text.length);
      return;
    }

    // contenteditable
    var sel = window.getSelection();
    if (sel && sel.rangeCount) {
      var range = sel.getRangeAt(0);
      range.deleteContents();
      var node = document.createTextNode(text);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data: text
        })
      );
    } else {
      document.execCommand('insertText', false, text);
    }
  }

  function showToast(msg) {
    if (!settings || !settings.showToast) return;
    var box = document.getElementById('lc-toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'lc-toast';
      box.setAttribute(
        'style',
        [
          'position:fixed',
          'right:18px',
          'bottom:18px',
          'z-index:2147483647',
          'max-width:360px',
          'padding:10px 16px',
          'border-radius:8px',
          'background:rgba(17,24,39,.92)',
          'color:#fff',
          'font:13px/1.5 system-ui,-apple-system,"Microsoft YaHei",sans-serif',
          'box-shadow:0 6px 24px rgba(0,0,0,.25)',
          'pointer-events:none',
          'transition:opacity .2s'
        ].join(';')
      );
      document.documentElement.appendChild(box);
    }
    box.textContent = '🔗 ' + msg;
    box.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.style.opacity = '0';
    }, 500);
  }

  function recordDebug(info) {
    if (!settings || !settings.debug) return;
    try {
      var payload = {};
      payload[DEBUG_KEY] = Object.assign(
        { time: Date.now(), url: location.href },
        info
      );
      chrome.storage.local.set(payload);
    } catch (e) {
      /* noop */
    }
  }

  /** 复制时转换：从网页复制 hash 时直接改写剪贴板，粘贴到任何窗口都是完整链接 */
  function onCopy(e, phase) {
    if (!settings || !settings.enabled || !settings.convertOnCopy) return;
    var clip = e.clipboardData;
    if (!clip) return;

    // 冒泡阶段只负责把捕获阶段已确定的结果"夺回来"，防止页面后续把原文写回
    if (phase === 'bubble') {
      if (!e.__lcConvertedText) return;
      try {
        clip.setData('text/plain', e.__lcConvertedText);
      } catch (err) {
        /* noop */
      }
      return;
    }
    if (e.__lcHandled) return;

    var text;
    try {
      text = clip.getData('text/plain');
    } catch (err) {
      return;
    }
    if (!text) return;

    var result;
    try {
      result = window.LinkCompleter.processText(text, settings);
    } catch (err) {
      return;
    }
    if (!result.changed || !result.text) return;

    e.__lcHandled = true;
    e.__lcConvertedText = result.text;
    e.preventDefault();
    try {
      clip.setData('text/plain', result.text);
    } catch (err) {
      /* noop */
    }

    // 直接写系统剪贴板，避免页面后续再覆盖 clipboardData
    try {
      navigator.clipboard.writeText(result.text).catch(function () {});
    } catch (err) {
      /* noop */
    }

    showToast('已把复制内容补全为链接');
    recordDebug({
      event: 'copy',
      frame: window.top === window ? 'top' : 'iframe',
      original: text.slice(0, 400),
      result: result.text.slice(0, 400),
      changed: true,
      actions: result.actions
    });
  }

  function onPaste(e) {
    if (!settings || !settings.enabled) return;
    var clip = e.clipboardData;
    if (!clip) return;

    var text;
    try {
      text = clip.getData('text/plain');
    } catch (err) {
      return;
    }
    if (!text) return;

    var editable = findEditable(e);
    var result;
    try {
      result = window.LinkCompleter.processText(text, settings);
    } catch (err) {
      result = { text: text, changed: false, actions: ['error:' + err.message] };
    }

    recordDebug({
      event: 'paste',
      frame: window.top === window ? 'top' : 'iframe',
      target: editable
        ? editable.tagName.toLowerCase() +
          (editable.getAttribute('contenteditable') ? '[ce]' : '')
        : 'none',
      original: text.slice(0, 400),
      result: result.text.slice(0, 400),
      changed: result.changed,
      actions: result.actions
    });

    if (!result.changed || !result.text) return;
    if (!editable) {
      // 找到了可补全内容但找不到输入框：不盲目改动页面
      return;
    }

    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    insertText(editable, result.text);
    showToast(
      '已自动补全链接' +
        (result.actions.length ? '（' + result.actions.join('、') + '）' : '')
    );
  }

  // window 捕获阶段：比页面脚本注册的监听器更早
  window.addEventListener('paste', onPaste, true);
  window.addEventListener(
    'copy',
    function (e) {
      onCopy(e, 'capture');
    },
    true
  );
  window.addEventListener('copy', function (e) {
    onCopy(e, 'bubble');
  });

  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes[SETTINGS_KEY]) {
        applySettings({ linkCompleterSettings: changes[SETTINGS_KEY].newValue });
      }
    });
  } catch (e) {
    /* noop */
  }

  loadSettings();
})();
