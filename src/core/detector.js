/**
 * 特征码识别：判断一段文本属于 ed2k / magnet / 裸 Hash / 未知，以及是否"完整"。
 * 严格按标准特征码：magnet info hash = 40 位 hex / 32 位 hex / 32 位 base32；
 * ed2k = ed2k://|file|文件名|大小|32位hash|/ 。
 * 挂载到 window.LinkDetector（Node 环境下为 globalThis.LinkDetector）。
 */
(function (root) {
  'use strict';

  var RE_ED2K_PREFIX = /^ed2k:\/\//i;
  var RE_ED2K_COMPLETE =
    /^ed2k:\/\/\|file\|[^|]+\|\d+\|[0-9a-fA-F]{32}\|(?:sources,[^|]+\|)?\/$/i;
  var RE_MAGNET_PREFIX = /^magnet:/i;
  var RE_MAGNET_QUERY = /^magnet:\?/i;
  var RE_XT = /xt=urn:btih:([0-9a-fA-F]{40}|[0-9a-fA-F]{32}|[a-zA-Z2-7]{32})/i;

  /** 裸 Hash 识别，只认标准长度：40 位 hex / 32 位 hex / 32 位 base32 */
  function detectBareHash(token) {
    if (typeof token !== 'string') return null;
    if (/^[0-9a-fA-F]{40}$/.test(token)) return 'btih-hex40';
    if (/^[0-9a-fA-F]{32}$/.test(token)) return 'hex32';
    if (/^[a-zA-Z2-7]{32}$/.test(token)) return 'btih-base32';
    return null;
  }

  function isCompleteEd2k(s) {
    return RE_ED2K_COMPLETE.test(s);
  }

  function isCompleteMagnet(s) {
    if (!RE_MAGNET_QUERY.test(s)) return false;
    if (/\s|["<>]/.test(s)) return false;
    return RE_XT.test(s);
  }

  /**
   * @returns {{type:'ed2k'|'magnet'|'hash'|'unknown', complete:boolean, hashKind?:string}}
   */
  function detect(candidate) {
    var s = String(candidate == null ? '' : candidate).trim();
    if (!s) return { type: 'unknown', complete: false, reason: 'empty' };

    if (RE_ED2K_PREFIX.test(s)) {
      return { type: 'ed2k', complete: isCompleteEd2k(s) };
    }
    if (RE_MAGNET_PREFIX.test(s)) {
      return { type: 'magnet', complete: isCompleteMagnet(s) };
    }
    var kind = detectBareHash(s);
    if (kind) return { type: 'hash', complete: false, hashKind: kind };
    return { type: 'unknown', complete: false };
  }

  root.LinkDetector = {
    detect: detect,
    detectBareHash: detectBareHash,
    isCompleteEd2k: isCompleteEd2k,
    isCompleteMagnet: isCompleteMagnet
  };
})(typeof window !== 'undefined' ? window : globalThis);
