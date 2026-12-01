/**
 * 从混杂文本中提取链接候选片段（ed2k / magnet / 裸 Hash）。
 * 裸 Hash 严格限定 32/40 位标准长度。
 * 挂载到 window.LinkExtractor。
 */
(function (root) {
  'use strict';
  var Detector = root.LinkDetector;

  /** @returns {Array<{raw:string,start:number,end:number,isBareHash?:boolean}>} */
  function extractCandidates(text) {
    var s = String(text == null ? '' : text);
    var found = [];

    // 1) 以 ed2k:// 或 magnet:? 开头的片段
    var schemeRe = /(ed2k:\/\/|magnet:\?)/gi;
    var m;
    while ((m = schemeRe.exec(s)) !== null) {
      var start = m.index;
      var end = start;

      if (/^ed2k/i.test(m[1])) {
        var term = s.indexOf('|/', start);
        if (term !== -1 && term - start < 2048) {
          end = term + 2;
        } else {
          while (end < s.length && !/[\s<>"']/.test(s.charAt(end))) end++;
        }
      } else {
        while (end < s.length && !/[\s<>"']/.test(s.charAt(end))) end++;
      }

      var raw = s
        .slice(start, end)
        .replace(/[),.;!?，。；！？、]+$/, '');
      if (raw) {
        found.push({ raw: raw, start: start, end: start + raw.length });
        schemeRe.lastIndex = start + raw.length;
      }
    }

    // 2) 裸 Hash（严格 32/40 位，且未被上面的链接片段覆盖）
    var tokenRe = /[0-9a-zA-Z]{32,40}/g;
    while ((m = tokenRe.exec(s)) !== null) {
      var overlapped = found.some(function (f) {
        return m.index >= f.start && m.index < f.end;
      });
      if (overlapped) continue;
      if (Detector.detectBareHash(m[0])) {
        found.push({
          raw: m[0],
          start: m.index,
          end: m.index + m[0].length,
          isBareHash: true
        });
      }
    }

    found.sort(function (a, b) {
      return a.start - b.start;
    });
    return found;
  }

  root.LinkExtractor = { extractCandidates: extractCandidates };
})(typeof window !== 'undefined' ? window : globalThis);
