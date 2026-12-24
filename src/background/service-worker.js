/**
 * 后台 Service Worker：
 * 1) 对新建/激活/加载完成的标签页主动注入内容脚本（覆盖 window.open 弹出的云下载窗口）
 * 2) PING 测试
 * 3) 视频地址嗅探：通过 webRequest 观察各标签页的视频/流媒体请求（m3u8 / mpd / mp4 等），
 *    供内容脚本和弹窗查询；按标签页缓存，导航时清空，15 分钟过期。
 * 内容脚本内有 __linkCompleterInjected / __linkVideoOverlayInjected 守卫，重复注入不会产生重复监听。
 * （全局快捷键已移除：系统级热键 + 剪贴板读写曾引起卡死，兜底转换改用插件弹窗按钮）
 */
try {
  importScripts(chrome.runtime.getURL('src/core/video-sniffer.js'));
} catch (e) {
  /* noop */
}

var INJECT_FILES = [
  'src/core/detector.js',
  'src/core/extractor.js',
  'src/core/completer.js',
  'src/core/adapter-115.js',
  'src/core/video-sniffer.js',
  'src/core/index.js',
  'src/content/content.js',
  'src/content/video-overlay.js'
];

var PAGE_HOOK_FILES = ['src/content/video-page-hook.js'];

var VIDEO_TTL = 15 * 60 * 1000;
var VIDEO_MAX_PER_TAB = 80;
var videoCache = {};

function getVideoSniffer() {
  return self.LinkVideoSniffer || null;
}

function pruneVideoList(list, now) {
  return (list || []).filter(function (item) {
    return item && item.url && now - item.time <= VIDEO_TTL;
  });
}

function addVideoCandidate(tabId, url, source, contentType) {
  if (tabId == null || tabId < 0 || !url) return;
  var VS = getVideoSniffer();
  if (!VS) return;
  if (!VS.isVideoUrl(url) && !VS.isVideoContentType(contentType)) return;

  var now = Date.now();
  var list = pruneVideoList(videoCache[tabId] || [], now);
  var existing = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].url === url) {
      existing = list[i];
      list.splice(i, 1);
      break;
    }
  }
  if (existing) {
    existing.time = now;
    existing.hits = (existing.hits || 1) + 1;
    if (contentType && !existing.contentType) existing.contentType = contentType;
    existing.kind = VS.videoKind(url, existing.contentType || '');
    list.unshift(existing);
  } else {
    list.unshift({
      url: url,
      source: source || 'network',
      contentType: contentType || '',
      kind: VS.videoKind(url, contentType || ''),
      time: now,
      hits: 1
    });
  }
  videoCache[tabId] = list.slice(0, VIDEO_MAX_PER_TAB);
}

function getVideoCandidates(tabId) {
  if (tabId == null || tabId < 0) return [];
  var now = Date.now();
  var list = pruneVideoList(videoCache[tabId] || [], now);
  videoCache[tabId] = list;
  return list
    .slice()
    .sort(function (a, b) {
      return b.time - a.time;
    })
    .map(function (item) {
      return {
        url: item.url,
        source: item.source,
        contentType: item.contentType,
        kind: item.kind,
        time: item.time
      };
    });
}

/* ---------- webRequest 视频请求嗅探（仅观察，不拦截） ---------- */
try {
  if (chrome.webRequest && chrome.webRequest.onBeforeRequest) {
    // 主框架导航开始时清空该标签页旧候选，避免跨页面串地址
    chrome.webRequest.onBeforeRequest.addListener(
      function (details) {
        if (details.tabId >= 0) delete videoCache[details.tabId];
      },
      { urls: ['<all_urls>'], types: ['main_frame'] },
      []
    );

    chrome.webRequest.onBeforeRequest.addListener(
      function (details) {
        if (details.tabId < 0 || !details.url) return;
        if (/^blob:/i.test(details.url)) return;
        addVideoCandidate(details.tabId, details.url, 'network', '');
      },
      {
        urls: ['<all_urls>'],
        types: ['media', 'xmlhttprequest', 'other', 'object']
      },
      []
    );

    chrome.webRequest.onHeadersReceived.addListener(
      function (details) {
        if (details.tabId < 0 || !details.url) return;
        var ct = '';
        var headers = details.responseHeaders || [];
        for (var i = 0; i < headers.length; i++) {
          if (headers[i] && /^content-type$/i.test(headers[i].name)) {
            ct = headers[i].value || '';
            break;
          }
        }
        if (ct && getVideoSniffer() && getVideoSniffer().isVideoContentType(ct)) {
          addVideoCandidate(details.tabId, details.url, 'network', ct);
        }
      },
      {
        urls: ['<all_urls>'],
        types: ['media', 'xmlhttprequest', 'other', 'object']
      },
      ['responseHeaders']
    );
  }
} catch (e) {
  /* noop */
}

chrome.tabs.onRemoved.addListener(function (tabId) {
  delete videoCache[tabId];
});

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
  try {
    chrome.scripting.executeScript(
      {
        target: { tabId: tabId, allFrames: !isWebUIUrl(url) },
        files: PAGE_HOOK_FILES,
        world: 'MAIN'
      },
      function () {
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
  if (!message) return;
  if (message.type === 'PING') {
    sendResponse({ ok: true, version: '1.6.1' });
    return;
  }
  if (message.type === 'VIDEO_SNIFFER_GET') {
    var tabId =
      sender && sender.tab && typeof sender.tab.id === 'number'
        ? sender.tab.id
        : message.tabId;
    sendResponse({ ok: true, candidates: getVideoCandidates(tabId) });
  }
});
