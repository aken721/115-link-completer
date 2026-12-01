/**
 * 后台 Service Worker：
 * 1) 对新建/激活/加载完成的标签页主动注入内容脚本（覆盖 window.open 弹出的云下载窗口）
 * 2) 全局快捷键 Ctrl+Shift+8：通过 offscreen 文档转换系统剪贴板
 * 3) PING 测试
 * 内容脚本内有 __linkCompleterInjected 守卫，重复注入不会产生重复监听。
 */
var INJECT_FILES = [
  'src/core/detector.js',
  'src/core/extractor.js',
  'src/core/completer.js',
  'src/core/adapter-115.js',
  'src/core/index.js',
  'src/content/content.js'
];

var OFFSCREEN_URL = 'src/offscreen/offscreen.html';

/**
 * 普通网页用 manifest 静态注入；chrome://transfer-frame/ 这类 WebUI 由后台运行时注入。
 * 只有 115 浏览器开启了 extensions-on-chrome-urls 开关时，这类注入才会成功；
 * 失败会被静默忽略，不影响 Chrome/Edge 等浏览器。
 */
function isInjectableUrl(url) {
  return (
    /^(https?|ftp|file):\/\//i.test(url || '') ||
    /^chrome:\/\/transfer-frame\//i.test(url || '') ||
    /^chrome:\/\/mini_download_frame\//i.test(url || '')
  );
}

function isWebUIUrl(url) {
  return /^chrome:\/\/(?:transfer-frame|mini_download_frame)\//i.test(url || '');
}

function injectIntoTab(tab, url) {
  var tabId = typeof tab === 'number' ? tab : tab && tab.id;
  if (!tabId || tabId < 0) return;
  try {
    chrome.scripting.executeScript(
      {
        target: { tabId: tabId, allFrames: !isWebUIUrl(url) },
        files: INJECT_FILES
      },
      function () {
        // 消费掉拒绝注入产生的 lastError，避免 Unchecked runtime.lastError 报错
        if (chrome.runtime.lastError) {
          /* ignore */
        }
      }
    );
  } catch (e) {
    /* noop */
  }
}

/** 只有 tabId 时先取 URL 再决定是否注入 */
function injectById(tabId) {
  if (!tabId || tabId < 0) return;
  try {
    chrome.tabs.get(tabId, function (tab) {
      if (chrome.runtime.lastError || !tab) return;
      if (isInjectableUrl(tab.url)) injectIntoTab(tabId, tab.url);
    });
  } catch (e) {
    /* noop */
  }
}

async function ensureOffscreen() {
  if (!chrome.offscreen) {
    throw new Error('当前浏览器不支持 offscreen，请改用插件弹窗的兜底按钮');
  }
  if (chrome.offscreen.hasDocument && (await chrome.offscreen.hasDocument())) {
    return;
  }
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['CLIPBOARD'],
    justification: '读取并改写系统剪贴板，把磁力 / 电驴 Hash 补全为完整链接'
  });
}

function notify(title, message) {
  try {
    chrome.notifications.create('lc-clipboard-result', {
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title: title,
      message: message
    });
  } catch (e) {
    /* noop */
  }
}

chrome.commands.onCommand.addListener(async function (command) {
  if (command !== 'convertClipboard') return;

  try {
    await ensureOffscreen();
  } catch (e) {
    notify('链接补全失败', e.message || String(e));
    return;
  }

  chrome.runtime.sendMessage({ type: 'CONVERT_CLIPBOARD' }, function (response) {
    if (chrome.runtime.lastError) {
      // 没有接收者等情况，静默处理
      return;
    }
    if (!response || !response.ok) {
      notify('链接补全失败', (response && response.error) || '未知错误');
      return;
    }
    if (!response.changed) {
      notify('无需转换', '剪贴板内容已是完整链接或不符合特征码');
      return;
    }
    notify(
      '已转换剪贴板',
      (response.text || '').slice(0, 120) + '\n现在直接粘贴即可。'
    );
  });
});

function injectAllTabs() {
  chrome.tabs.query({}, function (tabs) {
    if (chrome.runtime.lastError) return;
    tabs.forEach(function (tab) {
      if (isInjectableUrl(tab.url)) injectIntoTab(tab.id, tab.url);
    });
  });
}

chrome.runtime.onInstalled.addListener(injectAllTabs);
chrome.runtime.onStartup.addListener(injectAllTabs);

chrome.tabs.onActivated.addListener(function (info) {
  injectById(info.tabId);
});

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
  if (changeInfo.status !== 'complete') return;
  injectById(tabId);
});

chrome.windows.onFocusChanged.addListener(function (windowId) {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  chrome.tabs.query({ active: true, windowId: windowId }, function (tabs) {
    if (chrome.runtime.lastError) return;
    if (tabs && tabs[0] && isInjectableUrl(tabs[0].url)) {
      injectIntoTab(tabs[0].id, tabs[0].url);
    }
  });
});

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (message && message.type === 'PING') {
    sendResponse({ ok: true, version: '1.5.1' });
  }
});
