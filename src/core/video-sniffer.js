/**
 * 视频地址嗅探核心规则（纯函数，无 DOM 依赖）：
 * - 判断 URL / Content-Type 是否属于视频资源
 * - 对候选地址打分，挑选当前最可能要复制的播放地址（优先 m3u8 / mpd，再 mp4 等）
 * 挂载到 window.LinkVideoSniffer（Service Worker 中为 globalThis.LinkVideoSniffer）。
 */
(function (root) {
  'use strict';

  var EXT_KIND = {
    m3u8: 'hls',
    mpd: 'dash',
    mp4: 'mp4',
    m4v: 'mp4',
    mov: 'mp4',
    '3gp': 'mp4',
    webm: 'webm',
    flv: 'flv',
    mkv: 'mkv',
    ts: 'segment',
    m4s: 'segment',
    ogv: 'other',
    avi: 'other',
    wmv: 'other'
  };

  var KIND_SCORE = {
    hls: 100,
    dash: 90,
    mp4: 80,
    webm: 75,
    flv: 70,
    mkv: 65,
    segment: 20,
    other: 10
  };

  function parseUrl(url, base) {
    try {
      return new URL(url, base || 'https://example.invalid/');
    } catch (e) {
      return null;
    }
  }

  function pathExtension(pathname) {
    if (!pathname) return '';
    var last = String(pathname).split('/').pop() || '';
    var dot = last.lastIndexOf('.');
    if (dot < 0) return '';
    return last.slice(dot + 1).toLowerCase();
  }

  function isHttpUrl(url) {
    return /^(https?:|ftp:)/i.test(String(url || '').trim());
  }

  /** 仅按 URL 扩展名判断（http/https/ftp），排除 blob/data 等 */
  function isVideoUrl(url) {
    if (typeof url !== 'string') return false;
    var s = url.trim();
    if (!s) return false;
    var u = parseUrl(s);
    if (!u) return false;
    if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'ftp:') {
      return false;
    }
    var ext = pathExtension(u.pathname);
    return !!(ext && Object.prototype.hasOwnProperty.call(EXT_KIND, ext));
  }

  /** 按响应头 Content-Type 推断视频类型；非视频返回空串 */
  function videoKindFromContentType(contentType) {
    if (!contentType) return '';
    var t = String(contentType)
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!t) return '';
    if (
      t === 'application/vnd.apple.mpegurl' ||
      t === 'application/x-mpegurl' ||
      t === 'audio/mpegurl' ||
      t === 'audio/x-mpegurl' ||
      t === 'vnd.apple.mpegurl'
    ) {
      return 'hls';
    }
    if (t === 'application/dash+xml') return 'dash';
    if (t === 'video/mp4' || t === 'video/quicktime' || t === 'video/x-m4v') {
      return 'mp4';
    }
    if (t === 'video/webm') return 'webm';
    if (t === 'video/x-flv') return 'flv';
    if (t === 'video/x-matroska') return 'mkv';
    if (t === 'video/mp2t') return 'segment';
    if (t.indexOf('video/') === 0) return 'other';
    return '';
  }

  function isVideoContentType(contentType) {
    return !!videoKindFromContentType(contentType);
  }

  /** 综合扩展名与 Content-Type 得到类型（扩展名优先） */
  function videoKind(url, contentType) {
    if (typeof url === 'string' && url.trim()) {
      var u = parseUrl(url.trim());
      if (u) {
        var extKind = EXT_KIND[pathExtension(u.pathname)];
        if (extKind) return extKind;
      }
    }
    var ctKind = videoKindFromContentType(contentType);
    if (ctKind) return ctKind;
    return 'other';
  }

  function normalizeCandidate(item) {
    if (!item) return null;
    if (typeof item === 'string') {
      return { url: item, source: '', contentType: '', time: 0 };
    }
    if (typeof item === 'object') {
      var url = item.url || item.src || '';
      if (typeof url !== 'string') return null;
      return {
        url: url,
        source: item.source || '',
        contentType: item.contentType || '',
        time: typeof item.time === 'number' ? item.time : 0
      };
    }
    return null;
  }

  /**
   * 选出最应该复制的视频地址。
   * 优先级：
   *  1. <video> 当前真实地址 currentSrc（非 blob 的 http/https）
   *  2. <video>/<source> 上的 http(s) 地址
   *  3. 嗅探到的候选：m3u8 > mpd > mp4/webm/flv/mkv > ts/m4s 分片；同类取最新
   * 排除 blob: / data: 等无法直接复用的地址。
   */
  function pickBestVideoUrl(candidates, options) {
    options = options || {};

    var current = typeof options.currentSrc === 'string' ? options.currentSrc.trim() : '';
    if (isHttpUrl(current)) return current;

    var sources = Array.isArray(options.sources) ? options.sources : [];
    for (var i = 0; i < sources.length; i++) {
      var src = typeof sources[i] === 'string' ? sources[i].trim() : '';
      if (isHttpUrl(src)) return src;
    }

    var list = Array.isArray(candidates) ? candidates : [];
    var seen = {};
    var items = [];
    for (var j = 0; j < list.length; j++) {
      var c = normalizeCandidate(list[j]);
      if (!c) continue;
      var url = c.url.trim();
      if (!url || !isHttpUrl(url)) continue;
      if (seen[url]) continue;
      if (!isVideoUrl(url) && !isVideoContentType(c.contentType)) continue;
      seen[url] = true;

      var kind = videoKind(url, c.contentType);
      items.push({
        url: url,
        kind: kind,
        score: KIND_SCORE[kind] || KIND_SCORE.other,
        time: c.time || 0
      });
    }

    if (!items.length) return '';
    items.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.time !== a.time) return b.time - a.time;
      return a.url.length - b.url.length;
    });
    return items[0].url;
  }

  root.LinkVideoSniffer = {
    EXT_KIND: EXT_KIND,
    KIND_SCORE: KIND_SCORE,
    isVideoUrl: isVideoUrl,
    isVideoContentType: isVideoContentType,
    videoKind: videoKind,
    pickBestVideoUrl: pickBestVideoUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
