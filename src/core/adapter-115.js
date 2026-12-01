/**
 * 115 适配层：把补全后的链接规范化为 115 云下载可识别的形式。
 *
 * 说明：115 云下载原生接受标准 magnet:?xt=urn:btih:... 与 ed2k://...|/，
 * 因此默认只做规范化（clean），不强行加任何前缀。
 * 若你的 115 版本/场景需要在链接前加特定前缀，请在插件弹窗的
 * "115 专用前缀"里填写（如 "115://"），补全时会自动加上且不会重复添加。
 * 挂载到 window.LinkAdapter115。
 */
(function (root) {
  'use strict';

  function apply(text, settings) {
    if (!text) return text;
    var s = String(text);
    if (!settings.adapter115) return s;

    // 去掉行尾空白、折叠多余空行、去整体首尾空白
    s = s.replace(/[\t ]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

    var prefix = settings.prefix115 || '';
    if (prefix && /^(magnet:|ed2k:\/\/)/i.test(s) && s.indexOf(prefix) !== 0) {
      s = prefix + s;
    }
    return s;
  }

  root.LinkAdapter115 = { apply: apply };
})(typeof window !== 'undefined' ? window : globalThis);
