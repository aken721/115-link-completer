/**
 * 补全规则：残缺 ed2k 修补结尾、残缺 magnet 重建、裸 Hash 转完整 magnet。
 * 无法可靠补全（缺文件名/大小/hash 等关键字段）时保持原样，绝不瞎猜。
 * 挂载到 window.LinkCompleterCore。
 */
(function (root) {
  'use strict';
  var Detector = root.LinkDetector;

  function keep(raw, action) {
    return { text: raw, changed: false, action: action || 'keep' };
  }

  /** ed2k：统一以 |/ 结尾，并校验字段完整 */
  function completeEd2k(raw) {
    var s = String(raw).trim();
    if (!/^ed2k:\/\/\|file\|/i.test(s)) return keep(raw, 'ed2k-unrepairable');
    s = s.replace(/\s+/g, '');

    if (/\|+\/?$/.test(s)) {
      s = s.replace(/\|*\/?$/, '|/');
    } else {
      s = s + '|/';
    }

    var body = s
      .replace(/^ed2k:\/\/\|file\|/i, '')
      .replace(/\|?\/?$/, '');
    var parts = body.split('|');
    if (
      parts.length < 3 ||
      !/^\d+$/.test(parts[1] || '') ||
      !/^[0-9a-fA-F]{32}$/.test(parts[2] || '')
    ) {
      return keep(raw, 'ed2k-unrepairable');
    }
    return { text: s, changed: s !== raw, action: 'ed2k-tail-fixed' };
  }

  /** 在字符串中寻找一个"完整 token"的 info hash，避免误截取超长串的前 40 位 */
  function findHash(str) {
    var re =
      /(^|[^0-9a-zA-Z])([0-9a-fA-F]{40}|[0-9a-fA-F]{32}|[a-zA-Z2-7]{32})(?![0-9a-zA-Z])/g;
    var m = re.exec(str);
    return m ? { hash: m[2], index: m.index + m[1].length } : null;
  }

  /** magnet：提取有效 info hash 后重建标准链接，保留 dn/tr 等参数 */
  function completeMagnet(raw) {
    var s = String(raw).trim();
    var rest = s.replace(/^magnet:\??/i, '');
    var found = findHash(rest);
    var cleaned = null;

    // 容错：hash 中被聊天软件插入空格或短横线时先清理
    if (!found) {
      cleaned = rest.replace(/[\s-]/g, '');
      found = findHash(cleaned);
    }
    if (!found) return keep(raw, 'magnet-unrepairable');

    var source = cleaned || rest;
    var hash = found.hash;
    var extra = source
      .slice(found.index + hash.length)
      .replace(/^[&?]+/, '')
      .trim();
    var out = 'magnet:?xt=urn:btih:' + hash;
    if (extra && /^(?:dn|tr|xs|as|kt)=/i.test(extra)) out += '&' + extra;
    return { text: out, changed: out !== raw, action: 'magnet-repaired' };
  }

  /** 对单个候选片段应用规则 */
  function completeOne(candidate, settings) {
    var raw = candidate && candidate.raw !== undefined ? candidate.raw : candidate;
    raw = typeof raw === 'string' ? raw.trim() : '';
    var d = Detector.detect(raw);

    if (d.type === 'ed2k') {
      if (d.complete || !settings.repairEd2k) return keep(raw, 'keep-complete');
      return completeEd2k(raw);
    }
    if (d.type === 'magnet') {
      if (d.complete || !settings.repairMagnet) return keep(raw, 'keep-complete');
      return completeMagnet(raw);
    }
    if (d.type === 'hash') {
      if (!settings.bareHashToMagnet) return keep(raw, 'hash-rule-off');
      return {
        text: 'magnet:?xt=urn:btih:' + raw,
        changed: true,
        action: 'hash-to-magnet'
      };
    }
    return keep(raw, 'unknown');
  }

  root.LinkCompleterCore = {
    completeOne: completeOne,
    completeEd2k: completeEd2k,
    completeMagnet: completeMagnet,
    findHash: findHash
  };
})(typeof window !== 'undefined' ? window : globalThis);
