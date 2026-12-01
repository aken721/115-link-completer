/**
 * 核心逻辑单元测试（零依赖）：node tests/core.test.js
 * 在 vm 沙箱中按顺序加载各核心模块，模拟浏览器全局对象。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const context = { console };
vm.createContext(context);
[
  'src/core/detector.js',
  'src/core/extractor.js',
  'src/core/completer.js',
  'src/core/adapter-115.js',
  'src/core/index.js'
].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, {
    filename: file
  });
});

const LC = context.LinkCompleter;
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

function process(input, overrides) {
  const settings = Object.assign({}, LC.DEFAULT_SETTINGS, overrides || {});
  return LC.processText(input, settings);
}

const HEX40 = 'a'.repeat(40);
const HEX32 = 'b'.repeat(32);
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; // 32 位 base32
const ED2K_FULL = 'ed2k://|file|movie.mp4|123456789|' + HEX32 + '|/';
const MAG_FULL = 'magnet:?xt=urn:btih:' + HEX40;

console.log('\n[裸 Hash → 完整链接]');
check('40 位 hex', process(HEX40).text, MAG_FULL);
check('32 位 hex', process(HEX32).text, 'magnet:?xt=urn:btih:' + HEX32);
check('32 位 base32', process(BASE32).text, 'magnet:?xt=urn:btih:' + BASE32);
check('被识别为已改变', process(HEX40).changed, true);

console.log('\n[完整链接原样放行]');
check('完整 magnet 不变', process(MAG_FULL).changed, false);
check('完整 ed2k 不变', process(ED2K_FULL).changed, false);
check('完整 magnet 文本一致', process(MAG_FULL).text, MAG_FULL);

console.log('\n[残缺链接修补]');
check(
  'ed2k 缺 |/ 被补全',
  process('ed2k://|file|movie.mp4|123456789|' + HEX32 + '|').text,
  ED2K_FULL
);
check(
  'ed2k 缺结尾竖线被补全',
  process('ed2k://|file|movie.mp4|123456789|' + HEX32).text,
  ED2K_FULL
);
check(
  'magnet 缺 ? 被补全',
  process('magnet:xt=urn:btih:' + HEX40).text,
  MAG_FULL
);
check(
  'magnet 参数被保留',
  process('magnet:?xt=urn:btih:' + HEX40 + '&dn=test').text,
  MAG_FULL + '&dn=test'
);
check(
  '缺 hash 的 ed2k 不被瞎改',
  process('ed2k://|file|movie.mp4').changed,
  false
);

console.log('\n[混杂文本提取]');
check(
  '提取出完整 magnet',
  process('看这个 ' + MAG_FULL + ' 不错').text,
  MAG_FULL
);
check(
  '提取裸 hash',
  process('hash 是 ' + HEX40 + ' 请查收').text,
  MAG_FULL
);
check(
  '多个链接每行一个',
  process(MAG_FULL + '\n' + ED2K_FULL).text,
  MAG_FULL + '\n' + ED2K_FULL
);
check('普通文本不处理', process('hello world').changed, false);
check(
  '关闭提取后混杂文本原样',
  process('看这个 ' + MAG_FULL + ' 不错', { extractMixedText: false }).text,
  '看这个 ' + MAG_FULL + ' 不错'
);

console.log('\n[115 适配 / 配置]');
check(
  '自定义前缀生效',
  process(HEX40, { prefix115: '115://' }).text,
  '115://' + MAG_FULL
);
check(
  '前缀不重复添加',
  process('115://' + MAG_FULL, { prefix115: '115://' }).text,
  '115://' + MAG_FULL
);
check('总开关关闭', process(HEX40, { enabled: false }).changed, false);
check(
  '裸 hash 规则关闭',
  process(HEX40, { bareHashToMagnet: false }).changed,
  false
);

console.log('\n[严格特征码 / 容错]');
check('非标准长度 Hash 不补全', process('BB9D22A831B8713A4BF60D99C').changed, false);
check(
  'hash 中的短横线被清理后补全',
  process('magnet:?xt=urn:btih:' + HEX40.slice(0, 20) + '-' + HEX40.slice(20)).text,
  MAG_FULL
);
check(
  'btih=（等号）写法被修正',
  process('magnet:?xt=urn:btih=' + HEX40).text,
  MAG_FULL
);
check(
  '超长 hash 不被截断误改',
  process('magnet:?xt=urn:btih:' + HEX40 + '0').changed,
  false
);

console.log('\n合计: ' + passed + ' 通过, ' + failed + ' 失败');
process.exitCode = failed ? 1 : 0;
