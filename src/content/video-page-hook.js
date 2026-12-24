/**
 * 页面主世界（MAIN world）嗅探钩子：
 * 钩住页面自身的 fetch / XMLHttpRequest，把疑似视频请求地址通过 postMessage
 * 交给隔离世界的内容脚本（video-overlay.js）。仅在 document_start 运行一次。
 *
 * 注意：本文件刻意保持自包含，不依赖 window.LinkVideoSniffer。
 * 原因：同一脚本路径若同时出现在 manifest 的 MAIN world 与隔离世界两个
 * content_scripts 条目里，Chromium 会按路径去重，只在第一个条目（MAIN）
 * 执行一次，隔离世界里该文件会被跳过，导致 overlay 拿不到嗅探核心库。
 */
(function () {
  'use strict';
  if (window.__linkVideoSnifferPageHooked) return;
  window.__linkVideoSnifferPageHooked = true;

  var VIDEO_EXT_RE = /\.(m3u8|mpd|mp4|m4v|mov|3gp|webm|flv|mkv|ts|m4s|ogv|avi|wmv)$/i;

  function looksLikeVideoUrl(absUrl) {
    try {
      var u = new URL(absUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'ftp:') {
        return false;
      }
      return VIDEO_EXT_RE.test(u.pathname);
    } catch (e) {
      return false;
    }
  }

  function report(rawUrl, source) {
    try {
      if (!rawUrl) return;
      var url = typeof rawUrl === 'string' ? rawUrl : String(rawUrl);
      url = url.trim();
      if (!url) return;
      var abs = new URL(url, location.href).href;
      if (!looksLikeVideoUrl(abs)) return;
      window.postMessage(
        { __linkVideoSniffer: true, url: abs, source: source || 'page' },
        '*'
      );
    } catch (e) {
      /* noop */
    }
  }

  try {
    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function (input) {
        try {
          var url =
            typeof input === 'string'
              ? input
              : input && (input.url || input.href || '');
          if (url) report(url, 'fetch');
        } catch (e) {
          /* noop */
        }
        return origFetch.apply(this, arguments);
      };
    }
  } catch (e) {
    /* noop */
  }

  try {
    var XHR = window.XMLHttpRequest;
    if (XHR && XHR.prototype && typeof XHR.prototype.open === 'function') {
      var origOpen = XHR.prototype.open;
      XHR.prototype.open = function (method, url) {
        try {
          if (url) report(url, 'xhr');
        } catch (e) {
          /* noop */
        }
        return origOpen.apply(this, arguments);
      };
    }
  } catch (e) {
    /* noop */
  }
})();
