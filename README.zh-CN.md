# 115 链接补全助手

[English](README.md) | [简体中文](README.zh-CN.md)

一个 Chromium 扩展，在粘贴时自动补全**不完整**的磁力（magnet）和电驴（ed2k）链接。**一个包同时支持 115 浏览器（含云下载窗口）和 Chrome / Edge 等浏览器。**

> **默认语言：英文。** 可通过上方链接切换。

## 功能

| 场景 | 示例输入 | 补全结果 |
| --- | --- | --- |
| 裸 Hash → 完整链接 | 40 位十六进制字符 | `magnet:?xt=urn:btih:<hash>` |
| 残缺电驴链接修补 | `ed2k://\|file\|a.mp4\|123\|HASH\|` | 补上 `\|/` |
| 残缺磁力链接修补 | `magnet:xt=urn:btih:<hash>` | `magnet:?xt=urn:btih:<hash>` |
| 混杂文本提取 | `看这个 magnet:?xt=... 不错` | 只保留链接 |
| 115 适配 | 上述结果 | 规范化为云下载可识别格式 |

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

## 安装（一个包通用于所有浏览器）

1. 打开扩展管理页（Chrome/115 浏览器为 `chrome://extensions/`，Edge 为 `edge://extensions/`），开启「开发者模式」。
2. 把 CRX 拖进页面，或点「加载已解压的扩展程序」选择 `*-unpacked` 目录。
3. 刷新页面后粘贴不完整链接即可。

不再区分专用版/通用版，也不需要打包开关。

### 115 浏览器云下载窗口（可选开关）

115 浏览器的「传输管理 / 云下载」窗口是 `chrome://transfer-frame/` WebUI 页面。Chromium 默认禁止扩展访问 `chrome://` URL。合并版会在运行时向该窗口注入；要允许注入，请：

1. 打开 `chrome://flags/#extensions-on-chrome-urls`
2. 将 **Extensions on chrome:// URLs** 设为 **Enabled**
3. 点 **Relaunch** 重启浏览器，再到扩展管理页重新加载插件

也可运行包内 `enable-chrome-urls-flag.bat`，它会提示你关闭浏览器并自动写入开关。

> Chrome / Edge 用户**不需要**这个开关。插件弹窗里的提示只是条件提醒，并且检测到云下载窗口真正接入后会自动显示"已接入"。

## 为什么是 `Ctrl+Shift+8`？

Chromium 禁止 `Ctrl+Alt` 组合（与 AltGr 冲突），真正全局的扩展快捷键只能是 `Ctrl+Shift+0..9`。如与本机软件冲突，可到 `chrome://extensions/shortcuts` 改绑。

## 排查"粘贴后没补全"

打开插件弹窗查看「最近一次粘贴诊断」：

- **暂无记录** → 内容脚本未注入该页面/框架：确认扩展已启用并刷新页面；115 浏览器还需确认上面的 flag 已开启。
- **有记录、是否改变=否** → 原文不符合上述严格特征码；完整链接按设计不改动。
- **有记录、是否改变=是但输入框没变化** → 请把诊断内容发我，以便适配该页面的写入方式。

## 目录结构

```
115-link-completer/
├── manifest.json                    # MV3 清单（仅 <all_urls>）
├── src/
│   ├── core/
│   │   ├── detector.js              # 特征码识别
│   │   ├── extractor.js             # 混杂文本提取
│   │   ├── completer.js             # 补全规则
│   │   ├── adapter-115.js           # 115 规范化 + 可选前缀
│   │   └── index.js                 # processText() 入口
│   ├── content/content.js           # 粘贴/复制拦截与文本插入
│   ├── background/service-worker.js # 主动注入 + WebUI 运行时注入 + 全局快捷键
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
npm test      # 运行核心单元测试
npm run icons # 重新生成图标
npm run pack  # 生成单一合并发布包
```

修改文件后到扩展管理页点「重新加载」即可生效。

## 115 专用前缀

115 云下载原生接受标准的 `magnet:?xt=urn:btih:...` 与 `ed2k://...|/` 链接，因此适配层默认只做规范化。如果你的场景需要固定前缀，可在弹窗的「115 专用前缀」输入框填写，补全时会自动加上且不会重复添加。设置保存在 `chrome.storage.local`。

## 许可

[MIT](LICENSE)
