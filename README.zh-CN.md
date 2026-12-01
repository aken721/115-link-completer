# 115 链接补全助手

[English](README.md) | [简体中文](README.zh-CN.md)

一个 Chromium 浏览器扩展，在粘贴时自动补全**不完整**的磁力（magnet）和电驴（ed2k）链接。主要面向 **115 浏览器**及其「云下载」窗口，同时提供适用于 Chrome、Edge 等浏览器的通用版。

> **默认语言：英文。** 可通过上方链接切换。

## 功能

| 场景 | 示例输入 | 补全结果 |
| --- | --- | --- |
| 裸 Hash → 完整链接 | 40 位十六进制字符 | `magnet:?xt=urn:btih:<hash>` |
| 残缺电驴链接修补 | `ed2k://\|file\|a.mp4\|123\|HASH\|` | 补上 `\|/` |
| 残缺磁力链接修补 | `magnet:xt=urn:btih:<hash>` | `magnet:?xt=urn:btih:<hash>` |
| 混杂文本提取 | `看这个 magnet:?xt=... 不错` | 只保留链接 |
| 115 适配 | 上述结果 | 规范化为 115 云下载可识别格式 |

**严格的特征码规则（不放宽长度）：**

- 磁力 info hash：**40 位 hex** / **32 位 hex** / **32 位 base32**
- 电驴：`ed2k://|file|文件名|字节大小|32位hash|/`
- 其它字符串一律视为普通文本，不补全。

**核心原则：** 完整链接原样放行；缺文件名/大小/hash 等无法可靠补全的链接也保持原样，绝不瞎猜字段。

其它能力：

- 在所有框架中拦截粘贴，包括 Shadow DOM 和 `about:blank` 框架
- 复制时转换：从网页复制 Hash 时改写系统剪贴板
- 全局快捷键 `Ctrl+Shift+8`：浏览器无焦点时也能转换系统剪贴板
- 弹窗提供逐条规则开关、剪贴板兜底按钮和诊断面板
- 可配置 115 专用前缀

## 安装

### 115 浏览器（专用版）

1. 在 115 浏览器的扩展管理页（`chrome://extensions/`）打开「开发者模式」。
2. 点「加载已解压的扩展程序」，选择项目根目录（含 `manifest.json` 的那一层）。
3. 刷新页面，然后在「云下载」输入框粘贴链接即可。

**必须开启一次开关。** 115 浏览器的「传输管理 / 云下载」窗口是 WebUI 页面 `chrome://transfer-frame/`（另有 `chrome://mini_download_frame/`）。Chromium 默认禁止扩展访问 `chrome://` URL，因此需要：

1. 打开 `chrome://flags/#extensions-on-chrome-urls`
2. 将 **Extensions on chrome:// URLs** 设为 **Enabled**
3. 点 **Relaunch** 重启浏览器，然后到扩展管理页重新加载本插件

插件弹窗首次使用时会直接显示这段指引，提供打开设置页的按钮，并在检测到云下载窗口的粘贴记录后自动切换为「已接入」状态。

> 务必**先开开关再重载插件**。否则 `manifest.json` 中的 `chrome://` 匹配项会被判为非法，插件加载失败。

### Chrome / Edge / 其它 Chromium 浏览器

使用通用版，它去掉了两条 `chrome://` 匹配项：

```bash
python scripts/pack_release.py --generic
```

然后加载生成的 `*-unpacked` 目录，或把生成的 `.crx` 拖进扩展管理页。无需开启浏览器开关。普通网页（包括 115 官网）由 `<all_urls>` 覆盖。

## 为什么是 `Ctrl+Shift+8`？

Chromium 禁止 `Ctrl+Alt` 组合（与 AltGr 冲突），真正全局的扩展快捷键只能是 `Ctrl+Shift+0..9`。如与本机软件冲突，可到 `chrome://extensions/shortcuts` 改绑。

## 排查"粘贴后没补全"

打开插件弹窗查看「最近一次粘贴诊断」：

- **暂无记录** → 内容脚本未注入该页面/框架：确认扩展已启用并刷新页面。
- **有记录、是否改变=否** → 原文不符合上述严格特征码；完整链接按设计不改动。
- **有记录、是否改变=是但输入框没变化** → 请把诊断内容发我，以便适配该页面的写入方式。

## 目录结构

```
115-link-completer/
├── manifest.json                    # MV3 清单
├── src/
│   ├── core/
│   │   ├── detector.js              # 特征码识别
│   │   ├── extractor.js             # 混杂文本提取
│   │   ├── completer.js             # 补全规则
│   │   ├── adapter-115.js           # 115 规范化 + 可选前缀
│   │   └── index.js                 # processText() 入口
│   ├── content/content.js           # 粘贴/复制拦截与文本插入
│   ├── background/service-worker.js # 主动注入 + 全局快捷键
│   ├── offscreen/                   # 后台读写系统剪贴板
│   └── popup/                       # 设置、测试、诊断
├── scripts/
│   ├── generate-icons.js            # 零依赖图标生成器
│   ├── pack_release.py              # 生成 CRX3 + ZIP + unpacked 目录
│   └── enable_chrome_urls_flag.py   # 115 浏览器开关辅助脚本
├── icons/
└── tests/core.test.js               # 零依赖单元测试
```

## 开发

```bash
npm test           # 运行核心单元测试
npm run icons      # 重新生成图标
npm run pack       # 生成 115 专用发布包
python scripts/pack_release.py --generic   # 生成通用发布包
```

修改文件后到扩展管理页点「重新加载」即可生效。

## 115 专用前缀

115 云下载原生接受标准的 `magnet:?xt=urn:btih:...` 与 `ed2k://...|/` 链接，因此适配层默认只做规范化。如果你的场景需要固定前缀，可在弹窗的「115 专用前缀」输入框填写，补全时会自动加上且不会重复添加。设置保存在 `chrome.storage.local`。

## 许可

[MIT](LICENSE)
