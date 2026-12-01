"""
为 115 浏览器开启 extensions-on-chrome-urls 实验开关。
浏览器运行时会在退出时覆写 Local State，因此必须先关闭浏览器再修改。
用法：python scripts/enable_chrome_urls_flag.py
"""
import json
import os
import subprocess
import time

FLAGS_KEY = 'extensions-on-chrome-urls'
STATE = os.path.join(
    os.environ.get('LOCALAPPDATA', ''),
    '115Chrome',
    'User Data',
    'Local State',
)


def browser_running():
    out = subprocess.run(
        ['tasklist', '/FI', 'IMAGENAME eq 115chrome.exe'],
        capture_output=True,
        text=True,
        errors='ignore',
    ).stdout
    return '115chrome.exe' in out.lower()


if not os.path.exists(STATE):
    print('未找到 115 浏览器配置文件:', STATE)
    raise SystemExit(1)

data = json.load(open(STATE, encoding='utf-8'))
flags = data.setdefault('browser', {}).setdefault('enabled_labs_experiments', [])
if FLAGS_KEY in flags:
    print('开关已开启，无需修改。')
    raise SystemExit(0)

if browser_running():
    print('检测到 115 浏览器正在运行。')
    print('浏览器退出时会覆盖配置，请先完全关闭 115 浏览器。')
    for _ in range(120):
        if not browser_running():
            break
        time.sleep(1)
    else:
        print('等待超时，浏览器仍在运行，未做修改。')
        raise SystemExit(1)
    print('浏览器已关闭。')

flags.append(FLAGS_KEY)
with open(STATE, 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
print('已开启 extensions-on-chrome-urls。请重新启动 115 浏览器。')
