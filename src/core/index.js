/**
 * 统一入口：processText(input, settings) -> { text, changed, actions }
 * 串联 detector / extractor / completer / adapter-115。
 * 挂载到 window.LinkCompleter。
 */
(function (root) {
  'use strict';
  var Detector = root.LinkDetector;
  var Extractor = root.LinkExtractor;
  var Core = root.LinkCompleterCore;
  var Adapter = root.LinkAdapter115;

  var DEFAULT_SETTINGS = {
    enabled: true,
    bareHashToMagnet: true,
    repairEd2k: true,
    repairMagnet: true,
    extractMixedText: true,
    adapter115: true,
    prefix115: '',
    showToast: true,
    debug: true,
    convertOnCopy: true,
    videoSniffer: true,
    hideFlagNotice: false
  };

  function normalizeSettings(s) {
    var out = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      out[k] =
        s && Object.prototype.hasOwnProperty.call(s, k)
          ? s[k]
          : DEFAULT_SETTINGS[k];
    });
    return out;
  }

  /**
   * 核心原则：
   * - 完整的电驴/磁力链接原样放行（changed=false，不拦截粘贴）
   * - 混杂文本中提取链接并补全，替换整段内容
   * - 无法可靠补全的残缺链接保持原样
   */
  function processText(input, rawSettings) {
    var settings = normalizeSettings(rawSettings);
    var original = String(input == null ? '' : input);
    if (!settings.enabled || !original.trim()) {
      return { text: original, changed: false, actions: [] };
    }

    var candidates = Extractor.extractCandidates(original);
    if (!candidates.length) {
      return { text: original, changed: false, actions: [] };
    }

    var actions = [];
    var outputs = candidates.map(function (c) {
      var r = Core.completeOne(c, settings);
      if (r.changed) actions.push(r.action);
      return r.text;
    });

    // 判断原始文本中除链接外是否还有实质内容
    var residue = original;
    candidates
      .slice()
      .sort(function (a, b) {
        return b.start - a.start;
      })
      .forEach(function (c) {
        residue = residue.slice(0, c.start) + residue.slice(c.end);
      });
    var hasResidue = !!residue
      .replace(/[\s,，。.;；、\-—'"“”《》()（）\[\]【】]/g, '')
      .trim();

    var result;
    if (outputs.length === 1 && !hasResidue) {
      result = outputs[0]; // 整段就是一个链接（含完整链接原样放行）
    } else if (settings.extractMixedText) {
      result = outputs.join('\n'); // 混杂文本：只保留链接，每行一个
    } else {
      result = original; // 关闭提取时，整段保持原样
      actions = [];
    }

    result = Adapter.apply(result, settings);
    return {
      text: result,
      changed: result !== original,
      actions: actions
    };
  }

  root.LinkCompleter = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    normalizeSettings: normalizeSettings,
    processText: processText,
    detector: Detector,
    extractor: Extractor,
    core: Core,
    adapter: Adapter
  };
})(typeof window !== 'undefined' ? window : globalThis);
