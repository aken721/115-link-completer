/**
 * Offscreen 文档：后台收到全局快捷键后，在这里读写系统剪贴板并调用核心补全逻辑。
 */
(function () {
  'use strict';

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'CONVERT_CLIPBOARD') return;

    (async function () {
      var text = await navigator.clipboard.readText();
      if (!text) {
        return { ok: true, changed: false, reason: 'empty' };
      }

      var data = await chrome.storage.local.get('linkCompleterSettings');
      var settings = Object.assign(
        {},
        window.LinkCompleter.DEFAULT_SETTINGS,
        data && data.linkCompleterSettings
      );
      var result = window.LinkCompleter.processText(text, settings);

      if (result.changed && result.text) {
        await navigator.clipboard.writeText(result.text);
      }
      return {
        ok: true,
        changed: result.changed,
        text: result.text,
        actions: result.actions
      };
    })()
      .then(sendResponse)
      .catch(function (err) {
        sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
      });

    return true; // 异步响应
  });
})();
