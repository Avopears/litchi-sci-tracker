# Litchi 投稿追踪

一个 Chrome / Edge 扩展：在你自己的浏览器里定时查询投稿状态，状态一变就弹通知。

目前支持这些：

| 平台 | 查询方式 | 登录失效后 |
| --- | --- | --- |
| Wiley（authors.wiley.com） | 作者看板的接口 | 后台走一遍登录跳转；不行再开一个后台标签页填表 |
| MDPI（susy.mdpi.com） | 稿件列表接口 + Dashboard + 共同作者页，三处合并（共同作者的稿件不在接口里） | 后台直接提交登录表单 |
| Optica / OSA（prism.optica.org） | 读取作者页上的稿件表（通讯作者和共同作者） | 后台直接提交登录表单 |
| Elsevier（Track your submission） | 官方追踪页用的公开接口，凭投稿确认邮件里的追踪链接查 | 不用登录 |
| AIP Publishing（*.peerx-press.org） | 读取稿件页面 | 后台直接提交登录表单 |
| SciCloud（www.scicloudcenter.com/<期刊代号>） | 读取作者页上的稿件表（共同作者页，加上菜单里别的队列） | 后台直接提交登录表单 |
| IEEE Author Portal ⚠ | 稿件列表接口，一次列出所有 IEEE 期刊的稿件 | 只提醒，不代你登录（统一登录带人机验证） |
| Springer Nature ⚠（Nature 系列、Scientific Reports、BMC） | 读取稿件列表和每篇稿件的页面 | 开后台标签页看能不能自己续上，不行再提醒 |
| Science ⚠（cts.sciencemag.org） | 稿件任务接口，用页面放在 Cookie 里的登录令牌 | 不代你登录：趁你登录着的时候查 |

带 ⚠ 的三家还没有用真实稿件验证过：认不出页面时会报「网站可能改版了」，不会编出结果。IEEE 和 Springer Nature 是按公开资料写的；Science 的登录和空列表用真实账号核对过，有稿件时的字段名来自它自己的页面脚本。

所有数据只存在你的电脑上。扩展只访问上表里的网站（Elsevier 的追踪接口架在 `tnlkuelk67.execute-api.us-east-1.amazonaws.com`，地址取自它的追踪页），不连接任何别的服务器，没有统计，没有远程代码。

> **当前状态：0.1.1，早期版本。** Wiley、MDPI、Optica、Elsevier、AIP（JAP）、SciCloud（LPE）用真实账号和稿件跑过；带 ⚠ 的三家还没有。各家网站随时可能改版，遇到问题请看设置页底部的「运行记录」，欢迎提 Issue。

## 安装

1. 下载或 `git clone` 这个仓库。
2. 打开 `chrome://extensions`（Edge 是 `edge://extensions`），打开右上角的「开发者模式」。
3. 点「加载已解压的扩展程序」，选这个文件夹。
4. 设置页会自动打开：启用你用的平台；AIP 要把期刊的投稿网址贴进去（例如 `jap.peerx-press.org`）。

`manifest.json` 里写了固定的 `key`，所以扩展的 ID 不随文件夹位置变化，移动文件夹或重新加载都不会丢数据。更新时覆盖文件后在扩展页点「重新加载」即可。

## 登录是怎么处理的

扩展用的是浏览器里已有的登录状态：你平时在这个浏览器里登录过，它就能查。

登录失效时：

- **没有保存账号**：提醒你一次，点通知打开登录页。你登录后扩展会马上再查，不用等下一次定时。
- **保存了账号**（设置页里填，可选）：自动重新登录。优先在后台完成，不打开任何窗口。只有后台走不通时才开一个**不抢焦点的后台标签页**，限时 45 秒，到点一定关掉。

为了不让账号被锁：

- 密码一轮最多提交一次。
- 同一个保存的账号连续两轮登录不上，就停用它，直到你重新保存。
- 网站明确说密码不对时，立刻停。

账号用 AES-GCM 加密后存在本机，密钥由浏览器生成、不可导出。密码只会发给对应平台自己的登录地址（`wiley.scienceconnect.io`、`auth.mdpi.com`、`prism.optica.org`、`www.scicloudcenter.com`、你添加的那个 `peerx-press.org` 网站）。详见[隐私说明](PRIVACY.md)。

## 重试

| 情况 | 多久以后再查 |
| --- | --- |
| 正常 | 你设的间隔（默认 1 小时） |
| 超时、连不上、网站 5xx | 10 分钟，之后逐次加倍，不超过间隔 |
| 被防火墙或人机验证拦下 | 30 分钟起，逐次加倍 |
| 登录失效，有保存的账号 | 2 小时后再自动登录一次 |
| 登录失效，没有账号 | 等你登录；半天后再看一眼 |

## 已知的限制

- 浏览器开着才会查。
- MDPI 的 Dashboard 和共同作者页只读第一页；稿件多到分页时会在设置页提醒。
- Wiley 用 Google、ORCID、机构账号登录的，扩展没法代你登录，失效时只能提醒。
- 遇到人机验证时不会尝试绕过，只会提醒你。
- SciCloud 的登录放久了会自己失效，没保存账号的话会经常提醒你登录。你自己名下的稿件队列（不是共同作者的）还没见过真实页面，是按菜单上的链接和表头去读的。
- Science 的投稿系统一小时不用就自己退出，登录还带人机验证。扩展不替它续期，也不保存它的登录令牌，所以只在你登录着的那段时间里查得到：你打开 cts.sciencemag.org 时会顺便查一次。它没登录是常态，不会为此发提醒。为了读到那个令牌，扩展申请了 cookies 权限，只对上面列出的网站有效。
- IEEE 只有 Author Portal 给的粗粒度状态，审稿细节在各期刊的 ScholarOne 上，这个版本不读。
- Elsevier 只覆盖审稿阶段，而且每篇稿件要贴一次追踪链接。审稿结束后追踪页会查不到，扩展会提醒你去这本期刊的 Editorial Manager 看结果；初审、修改、接收这些阶段它看不到。追踪链接等于这篇稿件的查看权限，会存在本机设置里，也会进备份文件。

## 某个平台一直连不上

如果浏览器里直接打开那个投稿网站也一直转圈，而换个网络或走代理又正常，多半是线路把大的数据包悄悄丢掉了（Path MTU 黑洞，校园网、公司网的出国线路上常见）。浏览器建立加密连接时发的第一个包正好很大，所以连接卡死；扩展用的是浏览器的网络，会跟着连不上。

扩展没有权限改系统设置。Windows 上可以用 `tools/mtu.ps1`：

```powershell
.\tools\mtu.ps1            # 只检查：探测线路能过多大的包，给出建议值
.\tools\mtu.ps1 set        # 把网卡的 MTU 改成建议值（要管理员终端）
.\tools\mtu.ps1 restore    # 改回原来的值
```

设置页底部「某个平台一直连不上？」里有不依赖脚本的命令，可以直接复制。

## 主题和语言

设置页和弹窗的右上角有两个图标按钮，点开各有三个选项：

- **主题**（图标是当前的主题：半圆、太阳或月亮）：跟随系统、浅色、深色。选了马上生效。
- **语言**（地球图标）：跟随浏览器（中文浏览器用中文，其余用英文）、中文、English。选了以后页面重新载入，包括以前存下的提示和运行记录都会换过来。

两项设置在设置页和弹窗之间是通的。

想改某句英文，或者加了新的中文文字：对照表在 `src/core/i18n-en.js`，左边是源码里的中文原文，右边是英文。测试会扫一遍源码，漏翻的句子会被报出来。投稿网站自己给的状态（比如 Under Review）不翻译，原样显示。

## 开发

没有构建步骤，没有依赖。代码是原生 ES 模块。

```
manifest.json
src/
  background.js        后台入口：定时、通知、响应界面操作
  core/                与平台无关的部分
    runner.js          查一个平台，记下结果和下次时间
    policy.js          重试时间、账号停用规则（纯函数）
    merge.js           把查询结果并进本机记录，算出变化（纯函数）
    stage.js           状态文字 → 统一的阶段
    net.js             网络请求和失败分类
    login-tab.js       后台登录标签页
    store.js vault.js  本机存储、加密的账号
  providers/           每个平台一个文件
  parse/               在 offscreen 文档里解析 HTML
  content/login-fill.js  登录页上的填表脚本（只在扩展自己开的登录标签页里干活）
  ui/                  弹窗和设置页（theme.js 在页面出现前定好深浅色）
test/                  测试，在浏览器里运行
tools/make_icons.py    生成图标
tools/make_logos.py    把出版社的官方标志整理成 src/ui/logos.js
```

### 运行测试

不需要 Node。在仓库根目录起一个静态服务器，然后用浏览器打开测试页：

```
python -m http.server 8765
```

- `http://localhost:8765/test/index.html`：全部测试。包括把整个后台放在假的 `chrome.*` 和假的网络上跑的整体测试。
- `http://localhost:8765/test/pages/ui-preview.html?page=popup`（或 `page=options`）：不装扩展预览界面。
- `http://localhost:8765/test/pages/login-sim.html?kind=react`（或 `kind=plain`）：检验填表脚本。

### 加一个平台

在 `src/providers/` 里加一个文件，导出一个对象：`id`、`name`、`home`、`userPages`、`credentialIds`、`optIn`，以及 `fetchAll(env)`。`fetchAll` 返回 `{manuscripts, complete, warnings}`，登录恢复不了时抛 `signedOut()`。然后在 `src/providers/index.js` 里登记，在 `manifest.json` 的 `host_permissions` 里加上网站。可以照着 `mdpi.js` 写。

## 致谢

这个项目的想法来自 [mituan-ai/manuscript-tracker](https://github.com/mituan-ai/manuscript-tracker)。本项目是独立编写的，没有使用它的代码。

## 出版社标志

设置页里 Wiley、MDPI、Elsevier、IEEE、Springer Nature 五家用的是它们的官方标志，原始文件来自 [Wikimedia Commons](https://commons.wikimedia.org/)（`Wiley_logo.svg`、`MDPI-logo-black.svg`、`Elsevier_wordmark.svg`、`IEEE_logo.svg`、`Springer_Nature_Logo.svg`），那里标注为公有领域、受商标保护。`tools/make_logos.py` 把它们整理成 `src/ui/logos.js`：去掉多余的内容，裁掉 IEEE 标志下面缩小后看不清的一行标语，并让接近黑色的部分在深色界面上改用浅色；图形本身没有改动。

这些标志是各出版社的商标，这里只用来标明一张卡片对应哪家出版社。本项目与这些出版社没有关系，也没有得到它们的认可。其余平台（Optica、Science、AIP、SciCloud）没有用标志，显示的是用系统字体排的名字。MIT 许可不包括这些商标。

## 许可

[MIT](LICENSE)
