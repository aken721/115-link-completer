/**
 * 视频地址嗅探（隔离世界）：
 * - 收集视频候选地址：页面 fetch/XHR 钩子消息、Performance 资源条目、<video> 自身地址
 * - 在页面每个 <video> 播放器左上角叠加「复制视频链接」按钮
 * - 点击时合并本页候选与后台 webRequest 嗅探结果，挑选最佳地址（优先 m3u8）
 *   并写入剪贴板；blob: 地址会自动回溯到真实 m3u8 / mp4 地址
 * 按钮位于独立 Shadow DOM + Popover 顶层，避免被页面样式影响，全屏时也能显示。
 */
(function () {
  'use strict';
  if (window.__linkVideoOverlayInjected) return;
  var NS = window.LinkVideoSniffer;
  // 核心库尚未就绪时不要置位标记：后台在页面加载完成后还会补注入一次
  // （video-sniffer.js 先于本文件执行），届时可正常初始化。
  if (!NS) return;
  window.__linkVideoOverlayInjected = true;

  var SETTINGS_KEY = 'linkCompleterSettings';
  var MAX_LOCAL = 80;
  var BTN_TEXT = '🔗 复制视频链接';
  var settings = { videoSniffer: true };
  var localCandidates = [];
  var records = [];
  var layerHost = null;
  var layerRoot = null;
  var lastShadowScan = 0;
  var scheduleRaf = 0;
  var popoverSupported =
    typeof HTMLElement !== 'undefined' &&
    typeof HTMLElement.prototype.showPopover === 'function';

  /* ---------------- 设置 ---------------- */
  function applySettings(value) {
    settings = Object.assign({ videoSniffer: true }, value || {});
  }

  function loadSettings() {
    try {
      chrome.storage.local.get(SETTINGS_KEY, function (data) {
        if (data && data[SETTINGS_KEY]) applySettings(data[SETTINGS_KEY]);
        tick();
      });
    } catch (e) {
      /* noop */
    }
    try {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area === 'local' && changes[SETTINGS_KEY]) {
          applySettings(changes[SETTINGS_KEY].newValue);
          tick();
        }
      });
    } catch (e) {
      /* noop */
    }
  }

  /* ---------------- 候选地址收集 ---------------- */
  function addCandidate(rawUrl, source, contentType) {
    if (typeof rawUrl !== 'string') return;
    var s = rawUrl.trim();
    if (!s) return;
    if (/^(blob:|data:|about:|javascript:)/i.test(s)) return;
    try {
      s = new URL(s, location.href).href;
    } catch (e) {
      return;
    }
    if (!NS.isVideoUrl(s) && !NS.isVideoContentType(contentType)) return;

    var now = Date.now();
    for (var i = 0; i < localCandidates.length; i++) {
      if (localCandidates[i].url === s) {
        localCandidates[i].time = now;
        localCandidates[i].hits = (localCandidates[i].hits || 1) + 1;
        if (contentType && !localCandidates[i].contentType) {
          localCandidates[i].contentType = contentType;
        }
        return;
      }
    }
    localCandidates.push({
      url: s,
      source: source || 'page',
      contentType: contentType || '',
      time: now,
      hits: 1
    });
    if (localCandidates.length > MAX_LOCAL) localCandidates.shift();
  }

  // 1) 页面主世界 fetch/XHR 钩子上报
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.__linkVideoSniffer !== true) {
      return;
    }
    addCandidate(e.data.url, e.data.source || 'page', e.data.contentType);
  });

  // 2) Performance 资源时间线（可覆盖页面使用 XHR/fetch 之外的加载方式）
  try {
    var po = new PerformanceObserver(function (list) {
      var entries = list.getEntries();
      for (var i = 0; i < entries.length; i++) {
        if (entries[i] && entries[i].name) {
          addCandidate(entries[i].name, 'resource');
        }
      }
    });
    po.observe({ type: 'resource', buffered: true });
  } catch (e) {
    /* noop */
  }

  function collectElementSources(video) {
    var list = [];
    if (!video) return list;
    try {
      if (video.src && !/^blob:/i.test(video.src)) list.push(video.src);
      var sources = video.querySelectorAll ? video.querySelectorAll('source') : [];
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i].src || sources[i].getAttribute('src');
        if (s && !/^blob:/i.test(s)) list.push(new URL(s, location.href).href);
      }
    } catch (e) {
      /* noop */
    }
    return list;
  }

  function addElementCandidates(video) {
    try {
      if (video.currentSrc) addCandidate(video.currentSrc, 'element');
      collectElementSources(video).forEach(function (u) {
        addCandidate(u, 'element');
      });
    } catch (e) {
      /* noop */
    }
  }

  /* ---------------- 顶层叠加层 ---------------- */
  function ensureLayer() {
    if (layerHost && layerHost.isConnected) return;
    layerHost = document.createElement('div');
    layerHost.id = 'lc-video-layer';
    if (popoverSupported) layerHost.setAttribute('popover', 'manual');
    layerRoot = layerHost.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent = [
      ':host { all: initial; position: fixed; inset: 0; margin: 0; padding: 0; border: 0; width: 100vw; height: 100vh; background: transparent; overflow: visible; pointer-events: none; z-index: 2147483646; }',
      '.lc-video-btn {',
      '  position: fixed;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 4px;',
      '  padding: 5px 10px;',
      '  border: 1px solid rgba(255,255,255,.22);',
      '  border-radius: 7px;',
      '  background: rgba(17,24,39,.82);',
      '  color: #fff;',
      '  font: 12px/1.2 system-ui, -apple-system, "Microsoft YaHei", sans-serif;',
      '  white-space: nowrap;',
      '  cursor: pointer;',
      '  pointer-events: auto;',
      '  user-select: none;',
      '  box-shadow: 0 2px 10px rgba(0,0,0,.35);',
      '  backdrop-filter: blur(4px);',
      '  opacity: .86;',
      '  transition: opacity .15s, background .15s, transform .1s;',
      '  z-index: 2147483647;',
      '}',
      '.lc-video-btn:hover { opacity: 1; background: rgba(37,99,235,.94); }',
      '.lc-video-btn:active { transform: scale(.97); }',
      '.lc-video-btn.ok { background: rgba(22,163,74,.95); }',
      '.lc-video-btn.err { background: rgba(220,38,38,.95); }'
    ].join('\n');
    layerRoot.appendChild(style);

    layerHost.style.display = 'none';
    var parent = document.documentElement || document.body;
    if (parent) parent.appendChild(layerHost);
  }

  function isPopoverOpen() {
    if (!popoverSupported || !layerHost) return false;
    try {
      return layerHost.matches(':popover-open');
    } catch (e) {
      return false;
    }
  }

  function showLayer() {
    ensureLayer();
    if (!layerHost || !layerHost.isConnected) return;
    if (popoverSupported && !isPopoverOpen()) {
      try {
        layerHost.showPopover();
      } catch (e) {
        popoverSupported = false;
        try {
          layerHost.removeAttribute('popover');
        } catch (err) {
          /* noop */
        }
      }
    }
    layerHost.style.display = 'block';
  }

  function hideLayer() {
    if (!layerHost) return;
    if (popoverSupported && isPopoverOpen()) {
      try {
        layerHost.hidePopover();
      } catch (e) {
        /* noop */
      }
    }
    layerHost.style.display = 'none';
  }

  /** 全屏元素进入 top layer 后，需要重新 showPopover 才能叠在它上面 */
  function raiseLayerAboveFullscreen() {
    if (!popoverSupported || !layerHost) return;
    if (!isPopoverOpen()) return;
    try {
      layerHost.hidePopover();
      layerHost.showPopover();
    } catch (e) {
      /* noop */
    }
  }

  /* ---------------- 视频收集与按钮 ---------------- */
  function scanVideos(includeShadow) {
    var vids = [];
    var list = document.querySelectorAll('video');
    for (var i = 0; i < list.length; i++) vids.push(list[i]);

    var now = Date.now();
    if (!includeShadow && now - lastShadowScan < 2000) return vids;
    lastShadowScan = now;

    function walkShadow(root, depth) {
      if (!root || depth > 4) return;
      var all;
      try {
        all = root.querySelectorAll('*');
      } catch (e) {
        return;
      }
      for (var j = 0; j < all.length; j++) {
        var el = all[j];
        if (el.tagName && el.tagName.toLowerCase() === 'video') {
          if (vids.indexOf(el) === -1) vids.push(el);
        }
        if (el.shadowRoot) walkShadow(el.shadowRoot, depth + 1);
      }
    }

    try {
      var allDoc = document.querySelectorAll('*');
      for (var k = 0; k < allDoc.length; k++) {
        if (allDoc[k].shadowRoot) walkShadow(allDoc[k].shadowRoot, 1);
        if (vids.length > 12) break;
      }
    } catch (e) {
      /* noop */
    }
    return vids;
  }

  function findRecord(video) {
    for (var i = 0; i < records.length; i++) {
      if (records[i].video === video) return records[i];
    }
    return null;
  }

  function createRecord(video) {
    ensureLayer();
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lc-video-btn';
    btn.textContent = BTN_TEXT;
    btn.title = '复制当前视频的播放地址（如 m3u8）';
    var rec = { video: video, button: btn, timer: null, busy: false };
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      onCopyClick(rec);
    });
    if (layerRoot) layerRoot.appendChild(btn);
    addElementCandidates(video);
    records.push(rec);
    return rec;
  }

  function removeRecord(index) {
    var rec = records[index];
    if (!rec) return;
    if (rec.timer) clearTimeout(rec.timer);
    try {
      if (rec.button && rec.button.parentNode) {
        rec.button.parentNode.removeChild(rec.button);
      }
    } catch (e) {
      /* noop */
    }
    records.splice(index, 1);
  }

  function tick() {
    if (!settings || !settings.videoSniffer) {
      hideLayer();
      return;
    }

    var vids = scanVideos(false);

    for (var i = records.length - 1; i >= 0; i--) {
      if (!records[i].video.isConnected) removeRecord(i);
    }

    var anyVisible = false;
    var vw = window.innerWidth || 0;
    var vh = window.innerHeight || 0;

    for (var j = 0; j < vids.length; j++) {
      var video = vids[j];
      var rec = findRecord(video);
      if (!rec) rec = createRecord(video);

      var rect;
      try {
        rect = video.getBoundingClientRect();
      } catch (e) {
        rect = null;
      }
      var visible = !!(
        rect &&
        rect.width >= 140 &&
        rect.height >= 80 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < vh &&
        rect.left < vw
      );

      if (!visible) {
        rec.button.style.display = 'none';
        continue;
      }
      anyVisible = true;
      rec.button.style.display = '';
      rec.button.style.left = Math.round(rect.left + 10) + 'px';
      rec.button.style.top = Math.round(rect.top + 10) + 'px';
    }

    if (anyVisible) showLayer();
    else hideLayer();
  }

  function scheduleTick() {
    if (scheduleRaf) return;
    scheduleRaf = window.requestAnimationFrame(function () {
      scheduleRaf = 0;
      tick();
    });
  }

  /* ---------------- 复制逻辑 ---------------- */
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText =
        'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;';
      (document.body || document.documentElement).appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.parentNode.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function copyText(text) {
    return new Promise(function (resolve) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(
            function () {
              resolve(true);
            },
            function () {
              resolve(fallbackCopy(text));
            }
          );
          return;
        }
      } catch (e) {
        /* noop */
      }
      resolve(fallbackCopy(text));
    });
  }

  function requestBackgroundCandidates(callback) {
    var done = false;
    var timer = setTimeout(function () {
      if (done) return;
      done = true;
      callback([]);
    }, 800);
    try {
      chrome.runtime.sendMessage(
        { type: 'VIDEO_SNIFFER_GET' },
        function (resp) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (chrome.runtime.lastError || !resp || !resp.candidates) {
            callback([]);
            return;
          }
          callback(resp.candidates);
        }
      );
    } catch (e) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      callback([]);
    }
  }

  function flashButton(rec, text, cls) {
    if (!rec || !rec.button) return;
    rec.button.textContent = text;
    rec.button.classList.remove('ok', 'err');
    if (cls) rec.button.classList.add(cls);
    if (rec.timer) clearTimeout(rec.timer);
    rec.timer = setTimeout(function () {
      rec.timer = null;
      if (rec.button) {
        rec.button.textContent = BTN_TEXT;
        rec.button.classList.remove('ok', 'err');
      }
    }, 1800);
  }

  function onCopyClick(rec) {
    if (!rec || rec.busy) return;
    rec.busy = true;
    addElementCandidates(rec.video);

    requestBackgroundCandidates(function (bgList) {
      var candidates = localCandidates.slice();
      var seen = {};
      for (var i = 0; i < candidates.length; i++) seen[candidates[i].url] = true;
      var bg = bgList || [];
      for (var j = 0; j < bg.length; j++) {
        var item = bg[j];
        if (!item || !item.url || seen[item.url]) continue;
        seen[item.url] = true;
        candidates.push(item);
      }

      var best = NS.pickBestVideoUrl(candidates, {
        currentSrc: rec.video.currentSrc || '',
        sources: collectElementSources(rec.video)
      });

      if (!best) {
        rec.busy = false;
        flashButton(rec, '未找到视频链接', 'err');
        return;
      }

      copyText(best).then(function (ok) {
        rec.busy = false;
        if (ok) {
          rec.button.title = best;
          flashButton(rec, '✓ 已复制视频链接', 'ok');
        } else {
          flashButton(rec, '复制失败，请重试', 'err');
        }
      });
    });
  }

  /* ---------------- 启动与事件 ---------------- */
  loadSettings();

  document.addEventListener('fullscreenchange', function () {
    raiseLayerAboveFullscreen();
    setTimeout(scheduleTick, 0);
  });
  document.addEventListener('webkitfullscreenchange', function () {
    raiseLayerAboveFullscreen();
    setTimeout(scheduleTick, 0);
  });

  window.addEventListener('scroll', scheduleTick, true);
  window.addEventListener('resize', scheduleTick);

  try {
    var mo = new MutationObserver(function () {
      scheduleTick();
    });
    mo.observe(document.documentElement || document, {
      childList: true,
      subtree: true
    });
  } catch (e) {
    /* noop */
  }

  setInterval(function () {
    if (!document.hidden) tick();
  }, 500);
  scheduleTick();
})();
