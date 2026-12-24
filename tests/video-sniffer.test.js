/**
 * 视频嗅探核心逻辑单元测试（零依赖）：node tests/video-sniffer.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const context = { console, URL };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(root, 'src/core/video-sniffer.js'), 'utf8'),
  context,
  { filename: 'src/core/video-sniffer.js' }
);

const VS = context.LinkVideoSniffer;
let passed = 0;
let failed = 0;

function check(name, actual, expected) {
  if (actual === expected) {
    passed++;
    console.log('  ✓ ' + name);
  } else {
    failed++;
    console.error('  ✗ ' + name + '\n    期望: ' + expected + '\n    实际: ' + actual);
  }
}

console.log('\n[视频 URL 识别]');
check('m3u8 + query', VS.isVideoUrl('https://cdn.example.com/live/index.m3u8?token=abc'), true);
check('mp4', VS.isVideoUrl('https://cdn.example.com/v/movie.mp4'), true);
check('mpd', VS.isVideoUrl('https://cdn.example.com/v/manifest.mpd'), true);
check('ts 分片', VS.isVideoUrl('https://cdn.example.com/v/seg-1.ts'), true);
check('HTML 页面', VS.isVideoUrl('https://example.com/watch/page.html'), false);
check('图片', VS.isVideoUrl('https://cdn.example.com/a.jpg'), false);
check('blob 地址排除', VS.isVideoUrl('blob:https://example.com/uuid'), false);
check('data 地址排除', VS.isVideoUrl('data:video/mp4;base64,AAAA'), false);
check('非字符串', VS.isVideoUrl(null), false);
check('无扩展名接口', VS.isVideoUrl('https://example.com/api/play?id=1'), false);

console.log('\n[Content-Type 识别]');
check('HLS 类型', VS.isVideoContentType('application/vnd.apple.mpegurl; charset=utf-8'), true);
check('DASH 类型', VS.isVideoContentType('application/dash+xml'), true);
check('mp4 类型', VS.isVideoContentType('video/mp4'), true);
check('octet-stream 不误判', VS.isVideoContentType('application/octet-stream'), false);
check('HTML 不误判', VS.isVideoContentType('text/html; charset=utf-8'), false);
check('空值不误判', VS.isVideoContentType(''), false);

console.log('\n[类型与打分]');
check('m3u8 类型', VS.videoKind('https://cdn.example.com/a.m3u8', ''), 'hls');
check('无扩展名按 Content-Type', VS.videoKind('https://cdn.example.com/play', 'application/vnd.apple.mpegurl'), 'hls');
check('mp4 类型', VS.videoKind('https://cdn.example.com/a.mp4', 'video/mp4'), 'mp4');
check(
  'HLS 优先于 mp4 与分片',
  VS.pickBestVideoUrl(
    [
      { url: 'https://cdn.example.com/v/seg.ts', time: 300 },
      { url: 'https://cdn.example.com/v/movie.mp4', time: 200 },
      { url: 'https://cdn.example.com/live/index.m3u8', time: 100 }
    ],
    {}
  ),
  'https://cdn.example.com/live/index.m3u8'
);
check(
  '同类取最新',
  VS.pickBestVideoUrl(
    [
      { url: 'https://cdn.example.com/old.m3u8', time: 100 },
      { url: 'https://cdn.example.com/new.m3u8', time: 200 }
    ],
    {}
  ),
  'https://cdn.example.com/new.m3u8'
);
check(
  'currentSrc 非 blob 优先',
  VS.pickBestVideoUrl(
    [{ url: 'https://cdn.example.com/live/index.m3u8', time: 100 }],
    { currentSrc: 'https://cdn.example.com/direct.mp4' }
  ),
  'https://cdn.example.com/direct.mp4'
);
check(
  'currentSrc 为 blob 时回溯嗅探地址',
  VS.pickBestVideoUrl(
    [
      { url: 'blob:https://example.com/uuid', time: 999 },
      { url: 'https://cdn.example.com/live/index.m3u8', time: 100 }
    ],
    { currentSrc: 'blob:https://example.com/uuid' }
  ),
  'https://cdn.example.com/live/index.m3u8'
);
check(
  'video/source 地址兜底',
  VS.pickBestVideoUrl([], { sources: ['https://cdn.example.com/v/fallback.mp4'] }),
  'https://cdn.example.com/v/fallback.mp4'
);
check(
  '无候选返回空串',
  VS.pickBestVideoUrl([{ url: 'blob:https://example.com/uuid' }], { currentSrc: 'blob:https://example.com/uuid' }),
  ''
);
check(
  '仅 content-type 标记的候选可用',
  VS.pickBestVideoUrl(
    [{ url: 'https://cdn.example.com/play', contentType: 'application/vnd.apple.mpegurl', time: 1 }],
    {}
  ),
  'https://cdn.example.com/play'
);

console.log('\n[manifest 内容脚本注入回归]');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const entries = manifest.content_scripts || [];
const seenAt = {};
let dupFound = '';
entries.forEach(function (entry, idx) {
  (entry.js || []).forEach(function (file) {
    if (Object.prototype.hasOwnProperty.call(seenAt, file)) {
      dupFound = file + ' (entry ' + seenAt[file] + ' & ' + idx + ')';
    } else {
      seenAt[file] = idx;
    }
  });
});
check('不同 content_scripts 条目间不共享同一 js 文件（避免 Chromium 按路径去重跳过隔离世界脚本）', dupFound, '');
const isoEntry = entries.find(function (e) {
  return (e.js || []).indexOf('src/content/video-overlay.js') !== -1;
});
const isoJs = (isoEntry && isoEntry.js) || [];
check(
  '隔离世界条目先加载嗅探核心库再加载 overlay',
  isoJs.indexOf('src/core/video-sniffer.js') !== -1 &&
    isoJs.indexOf('src/core/video-sniffer.js') < isoJs.indexOf('src/content/video-overlay.js'),
  true
);
check(
  'MAIN 世界条目不引用嗅探核心库',
  entries
    .filter(function (e) {
      return e.world === 'MAIN';
    })
    .every(function (e) {
      return (e.js || []).indexOf('src/core/video-sniffer.js') === -1;
    }),
  true
);
const hookSrc = fs.readFileSync(path.join(root, 'src/content/video-page-hook.js'), 'utf8');
check('page hook 自包含（不依赖 window.LinkVideoSniffer）', /window\.LinkVideoSniffer/.test(hookSrc.replace(/^\s*\*.*$/gm, '')), false);

console.log('\n合计: ' + passed + ' 通过, ' + failed + ' 失败');
process.exitCode = failed ? 1 : 0;
