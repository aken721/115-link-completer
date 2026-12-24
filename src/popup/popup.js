(function () {
  'use strict';

  var KEY = 'linkCompleterSettings';
  var DEBUG_KEY = 'linkCompleterDebug';
  var KEYS = [
    'enabled',
    'bareHashToMagnet',
    'repairEd2k',
    'repairMagnet',
    'extractMixedText',
    'convertOnCopy',
    'videoSniffer',
    'adapter115',
    'showToast',
    'debug'
  ];
  var settings = Object.assign({}, window.LinkCompleter.DEFAULT_SETTINGS);

  function render() {
    KEYS.forEach(function (k) {
      var el = document.getElementById(k);
      if (el) el.checked = !!settings[k];
    });
    document.getElementById('prefix115').value = settings.prefix115 || '';
  }

  function save() {
    try {
      chrome.storage.local.set({ linkCompleterSettings: settings });
    } catch (e) {
      /* noop */
    }
  }

  function renderDebug(data) {
    var el = document.getElementById('debugOutput');
    var d = data && data[DEBUG_KEY];
    if (!d) {
      el.textContent = '暂无记录（请在页面上粘贴一次）';
      return;
    }
    el.textContent =
      '时间: ' +
      new Date(d.time).toLocaleString() +
      '\n事件: ' +
      (d.event === 'copy' ? '复制' : '粘贴') +
      '\n页面: ' +
      (d.url || '') +
      '\n框架: ' +
      (d.frame || '') +
      '  输入框: ' +
      (d.target || '') +
      '\n原文: ' +
      (d.original || '') +
      '\n补全后: ' +
      (d.result || '') +
      '\n是否改变: ' +
      (d.changed ? '是' : '否') +
      '\n动作: ' +
      ((d.actions && d.actions.join('、')) || '无');
  }

  function loadDebug() {
    try {
      chrome.storage.local.get(DEBUG_KEY, function (data) {
        renderDebug(data);
        renderFlagNotice(data);
      });
    } catch (e) {
      renderDebug(null);
      renderFlagNotice(null);
    }
  }

  /**
   * 合并版对 Chrome/Edge 也有效，所以提示始终展示，但文案明确说明只有 115 浏览器需要。
   * 用户可点「不再提示」收起。
   */
  function is115Build() {
    return true;
  }

  function renderFlagNotice(data) {
    var notice = document.getElementById('flagNotice');
    if (!is115Build() || settings.hideFlagNotice) {
      notice.style.display = 'none';
      return;
    }
    notice.style.display = '';
    var d = data && data[DEBUG_KEY];
    var covered = !!(d && /chrome:\/\/transfer-frame\//i.test(d.url || ''));

    if (covered) {
      notice.classList.add('ok');
      notice.querySelector('h2').textContent = '✅ 云下载窗口已接入';
      document.getElementById('flagStatus').textContent =
        '已检测到 chrome://transfer-frame/ 的粘贴记录，开关已生效，无需操作。';
      notice.querySelector('ol').style.display = 'none';
      notice.querySelector('.flag-hint').style.display = 'none';
      document.getElementById('openFlagsBtn').style.display = 'none';
      document.getElementById('dismissFlagBtn').style.display = 'none';
    } else {
      notice.classList.remove('ok');
      notice.querySelector('h2').textContent = '⚠️ 115 浏览器用户：开启云下载支持';
      document.getElementById('flagStatus').textContent =
        '如果你在 115 浏览器的「云下载」窗口使用本插件，请按下面步骤开启；Chrome / Edge 用户可忽略。';
      notice.querySelector('ol').style.display = '';
      notice.querySelector('.flag-hint').style.display = '';
      document.getElementById('openFlagsBtn').style.display = '';
      document.getElementById('dismissFlagBtn').style.display = '';
    }
  }

  document.getElementById('openFlagsBtn').addEventListener('click', function () {
    chrome.tabs.create({ url: 'chrome://flags/#extensions-on-chrome-urls' }, function () {
      if (chrome.runtime.lastError) {
        alert('无法直接打开，请手动在地址栏输入：chrome://flags/#extensions-on-chrome-urls');
      }
    });
  });
  document.getElementById('dismissFlagBtn').addEventListener('click', function () {
    settings.hideFlagNotice = true;
    save();
    renderFlagNotice(null);
  });

  KEYS.forEach(function (k) {
    document.getElementById(k).addEventListener('change', function (e) {
      settings[k] = e.target.checked;
      save();
    });
  });
  document.getElementById('prefix115').addEventListener('input', function (e) {
    settings.prefix115 = e.target.value.trim();
    save();
  });

  document.getElementById('testBtn').addEventListener('click', function () {
    var text = document.getElementById('testInput').value;
    var result = window.LinkCompleter.processText(text, settings);
    var out = result.changed
      ? result.text + '\n\n[补全动作] ' + (result.actions.join('、') || '115 规范化')
      : '未发生变化（完整链接原样放行 / 无可补全内容）';
    document.getElementById('testOutput').textContent = out;
  });

  // 兜底：先把剪贴板内容转换好，再到云下载窗口粘贴
  document.getElementById('clipboardBtn').addEventListener('click', function () {
    var out = document.getElementById('testOutput');
    navigator.clipboard
      .readText()
      .then(function (text) {
        var result = window.LinkCompleter.processText(text, settings);
        if (!result.changed) {
          out.textContent = '剪贴板内容无需补全 / 不符合特征码';
          return;
        }
        return navigator.clipboard.writeText(result.text).then(function () {
          out.textContent =
            '已写入剪贴板：\n' +
            result.text +
            '\n\n现在到云下载窗口粘贴即可。';
        });
      })
      .catch(function (err) {
        out.textContent = '读取/写入剪贴板失败：' + err.message;
      });
  });


  function copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(
          function () {
            return true;
          },
          function () {
            return fallbackCopy(text);
          }
        );
      }
    } catch (e) {
      /* noop */
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function renderVideoCandidates(candidates) {
    var box = document.getElementById('videoList');
    if (!box) return;
    box.textContent = '';
    if (!candidates || !candidates.length) {
      box.textContent = '暂无记录（刷新页面并播放视频后再点刷新）';
      return;
    }
    candidates.forEach(function (item) {
      if (!item || !item.url) return;
      var row = document.createElement('div');
      row.className = 'video-item';

      var kind = document.createElement('span');
      kind.className = 'video-kind';
      kind.textContent = item.kind || 'video';

      var url = document.createElement('span');
      url.className = 'video-url';
      url.textContent = item.url;
      url.title = item.url;

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '复制';
      btn.addEventListener('click', function () {
        copyToClipboard(item.url).then(function (ok) {
          btn.textContent = ok ? '已复制' : '失败';
          setTimeout(function () {
            btn.textContent = '复制';
          }, 1500);
        });
      });

      row.appendChild(kind);
      row.appendChild(url);
      row.appendChild(btn);
      box.appendChild(row);
    });
  }

  function loadVideoCandidates() {
    var box = document.getElementById('videoList');
    if (!box) return;
    box.textContent = '查询中…';
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (chrome.runtime.lastError || !tabs || !tabs[0]) {
          box.textContent = '无法获取当前标签页';
          return;
        }
        chrome.runtime.sendMessage(
          { type: 'VIDEO_SNIFFER_GET', tabId: tabs[0].id },
          function (resp) {
            if (chrome.runtime.lastError || !resp || !resp.ok) {
              box.textContent = '暂无记录（扩展刚更新后请刷新页面并播放视频）';
              return;
            }
            renderVideoCandidates(resp.candidates || []);
          }
        );
      });
    } catch (e) {
      box.textContent = '查询失败：' + (e && e.message ? e.message : e);
    }
  }

  document.getElementById('refreshVideoBtn').addEventListener('click', loadVideoCandidates);

  try {
    chrome.storage.local.get(KEY, function (data) {
      if (data && data[KEY]) {
        settings = Object.assign({}, settings, data[KEY]);
        render();
      }
    });
  } catch (e) {
    render();
  }
  render();
  loadDebug();
  loadVideoCandidates();

  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes[DEBUG_KEY]) {
        var payload = {};
        payload[DEBUG_KEY] = changes[DEBUG_KEY].newValue;
        renderDebug(payload);
        renderFlagNotice(payload);
      }
    });
  } catch (e) {
    /* noop */
  }
})();
