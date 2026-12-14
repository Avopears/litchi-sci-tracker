// 中文 → English 对照表。左边必须和源码里的中文一字不差（test/core.test.js 会检查有没有漏的）。
// 句子里会变的部分写成 {名字}；英文里的 {s:n} 是复数的 s（n 为 1 时不加）。
// 一段网页里夹着标签的（<b>、<code>），左边写整段的 innerHTML。

export const EN = {
  // ---------- 名称、阶段 ----------
  'Litchi 投稿追踪': 'Litchi Submission Tracker',
  已投稿: 'Submitted',
  编辑处理: 'With editor',
  审稿中: 'In review',
  待决定: 'Decision pending',
  需修改: 'Revision needed',
  已接收: 'Accepted',
  出版中: 'In production',
  已发表: 'Published',
  拒稿: 'Rejected',
  已撤稿: 'Withdrawn',
  其他: 'Other',

  // ---------- 语言切换 ----------
  自动: 'Auto',
  跟随浏览器: 'Match browser',
  主题: 'Theme',
  跟随系统: 'Match system',
  浅色: 'Light',
  深色: 'Dark',
  中文: '中文',
  语言: 'Language',

  // ---------- 时间 ----------
  刚刚: 'just now',
  '{n} 分钟前': '{n} min ago',
  '{n} 小时前': '{n} h ago',
  '{n} 天前': '{n} d ago',
  '{m}月{d}日': '{m} {d}',
  '{when} 变化': 'changed {when}',
  '{when}变化': 'changed {when}',
  '下次 {time}': 'next {time}',
  '上次查询 {time}': 'Last check {time}',
  马上: 'soon',

  // ---------- 平台状态 ----------
  '查询中…': 'Checking…',
  '正常 · {when}查过': 'OK · checked {when}',
  需要登录: 'Sign-in needed',
  账号登录不上: 'Cannot sign in with the saved account',
  '被网站拦截，稍后重试': 'Blocked by the site, will retry later',
  '网络或网站暂时有问题，稍后重试': 'Network or site problem, will retry later',
  网站可能改版了: 'The site may have changed',
  出错了: 'Something went wrong',
  还没查过: 'Not checked yet',
  未启用: 'Off',
  未添加稿件: 'Nothing added',
  还没有添加稿件: 'Nothing added yet',
  没有稿件: 'No manuscripts',
  后台没有回应: 'No reply from the background service',

  // ---------- 设置页：顶部和筛选 ----------
  '定时用你浏览器里已有的登录查询投稿状态。所有数据只存在这台电脑上，不经过任何第三方服务器。':
    'Checks your submission status on a schedule, using the sign-ins already in your browser. All data stays on this computer; nothing goes through a third-party server.',
  把启用的平台都查一遍: 'Check every platform that is switched on',
  全部查一遍: 'Check all',
  平台和稿件: 'Platforms and manuscripts',
  进行中: 'In progress',
  等你修改: 'Waiting for you',
  已结束: 'Finished',
  恢复默认视图: 'Back to the default view',
  '只看{label}的稿件': 'Show only: {label}',
  只看: 'Showing only ',
  '「{label}」': '{label}',
  '，共 {n} 篇。没有这类稿件的平台暂时不显示。': ' — {n} manuscript{s:n}. Platforms without any are hidden for now.',
  '：现在没有这类稿件。': ': none right now.',
  显示全部: 'Show all',
  '现在没有进行中的稿件。': 'No manuscripts in progress right now.',
  没有进行中稿件的平台: 'Platforms with nothing in progress',
  平台: 'Platforms',
  点开看详情和设置: 'Open for details and settings',

  // ---------- 设置页：平台卡片 ----------
  收起: 'Collapse',
  现在查: 'Check now',
  移除: 'Remove',
  已移除: 'Removed',
  停用这个平台: 'Switch this platform off',
  启用这个平台: 'Switch this platform on',
  打开登录页: 'Open the sign-in page',
  '移除 {host}？它的稿件记录和保存的账号会一起删掉。': 'Remove {host}? Its manuscript records and saved account will be deleted too.',
  '启用后会按你添加的追踪链接去查。': 'When switched on, it checks the tracking links you add.',
  '启用后会用你浏览器里已有的登录去查这个平台上的稿件。': 'When switched on, it checks your manuscripts on this platform with the sign-in already in your browser. ',
  '这个平台还没有用真实稿件验证过，结果不对的话请看页面底部的运行记录。': 'This platform has not been verified with real manuscripts yet. If the results look wrong, see the activity log at the bottom of the page.',
  '用你浏览器里已有的登录去查，不保存账号。登录失效时会提醒你，去网站登录一次就恢复。':
    'Uses the sign-in already in your browser; no account is saved. You are told when it expires, and signing in on the site once brings it back.',
  '浏览器里打开这个网站也一直转圈吗？': 'Does this site also hang when you open it in the browser? ',
  '可能是网络丢大包，看怎么办': 'Your network may be dropping large packets — see what to do',
  '还没有添加稿件。把投稿确认邮件里的追踪链接贴到下面，就能在这里看到审稿进度。': 'Nothing added yet. Paste the tracking link from the submission confirmation email below to follow the review here.',
  '这个平台上没有查到稿件。': 'No manuscripts found on this platform.',
  '还没有查到结果。': 'No results yet.',
  '没有进行中的稿件。': 'Nothing in progress.',
  '已结束 {n} 篇': '{n} finished',

  // ---------- 设置页：稿件行 ----------
  打开投稿网站: 'Open the submission site',
  '（没有标题）': '(no title)',
  网站上已经查不到这篇稿件: 'This manuscript is no longer on the site',
  '（修改稿）': ' (revision)',
  共同作者: 'co-author',
  状态上次变化的时间: 'When the status last changed',
  '第 {n} 次修改稿': 'revision {n}',
  '{date} 投稿': 'submitted {date}',

  // ---------- 设置页：账号 ----------
  自动登录: 'Auto sign-in',
  '自动登录：未设置': 'Auto sign-in: not set up',
  填账号: 'Add account',
  账号: 'Username',
  密码: 'Password',
  保存: 'Save',
  取消: 'Cancel',
  删除: 'Delete',
  '{date} 保存': 'saved {date}',
  已删除保存的账号: 'Saved account deleted',
  账号已加密保存在本机: 'Account saved on this computer, encrypted',
  '可选。填了以后登录失效时会自动重新登录。': 'Optional. With an account saved, the extension signs in again by itself when the session expires. ',
  'Wiley 统一登录（wiley.scienceconnect.io）的邮箱和密码。用 Google、ORCID 等方式登录的不用填，登录失效时会提醒你自己登录。':
    'The email and password of your Wiley single sign-on (wiley.scienceconnect.io). If you sign in with Google, ORCID and the like, leave this empty; you will be reminded to sign in yourself.',
  'MDPI（auth.mdpi.com）的邮箱和密码。': 'The email and password of your MDPI account (auth.mdpi.com).',
  'Optica 投稿系统 Prism（prism.optica.org）的邮箱和密码。': 'The email and password for Prism, the Optica submission system (prism.optica.org).',
  '这本期刊投稿网站的用户名和密码。': "The username and password for this journal's submission site.",
  '这本期刊在 SciCloud（scicloudcenter.com）上的账号和密码。它的登录放久了会自己失效，建议保存。':
    "The username and password for this journal on SciCloud (scicloudcenter.com). Its session expires by itself after a while, so saving the account is recommended.",

  // ---------- 设置页：Elsevier 追踪链接 ----------
  '链接 {id}…': 'Link {id}…',
  还没查到稿件: 'not found yet',
  '不再追踪 {name}？它的记录会一起删掉。': 'Stop tracking {name}? Its record will be deleted too.',
  '贴上邮件里的 Track your submission 链接': 'Paste the "Track your submission" link from the email',
  添加: 'Add',
  '已添加 {ref}': 'Added {ref}',
  '不用登录，每篇稿件一条链接，在投稿确认邮件里。只跟到审稿结束，结果去 Editorial Manager 看。': 'No sign-in needed: one link per manuscript, from the submission confirmation email. Covers peer review only; see Editorial Manager for the decision.',

  // ---------- 设置页：设置区 ----------
  设置: 'Settings',
  查询频率: 'How often to check',
  每隔: 'Every',
  查一次: '',
  '30 分钟': '30 minutes',
  '1 小时': '1 hour',
  '2 小时': '2 hours',
  '4 小时': '4 hours',
  '12 小时': '12 hours',
  变化时弹通知: 'Notify on changes',
  已保存: 'Saved',
  '浏览器开着才会查。网络出错会在十分钟左右后自动重试，不用等到下一次。': 'Checks only run while the browser is open. After a network error it retries in about ten minutes instead of waiting for the next round.',
  添加期刊网站: 'Add a journal site',
  'jap.peerx-press.org 或 www.scicloudcenter.com/LPE': 'jap.peerx-press.org or www.scicloudcenter.com/LPE',
  'AIP（Peer X-Press）和 SciCloud 上每本期刊有自己的投稿网站，各自登录。把你投稿时用的网址贴进来。':
    'On AIP (Peer X-Press) and SciCloud every journal has its own submission site with its own sign-in. Paste the address you use to submit.',
  '已添加 {host}，正在查第一次': 'Added {host}; running the first check',
  备份: 'Backup',
  导出备份: 'Export backup',
  从备份恢复: 'Restore from backup',
  清空所有数据: 'Erase all data',
  '备份里有设置、稿件记录和 Elsevier 追踪链接，没有账号密码。恢复后账号要重新填。':
    'A backup holds settings, manuscript records and Elsevier tracking links, but no accounts or passwords. Enter accounts again after restoring.',
  '已恢复，补回 {n} 篇稿件记录': 'Restored; {n} manuscript record{s:n} brought back',
  '清空所有数据？稿件记录、设置和保存的账号都会删掉，不能恢复。': 'Erase all data? Manuscript records, settings and saved accounts will be deleted and cannot be recovered.',
  已清空: 'Erased',
  运行记录: 'Activity log',
  '还没有记录。': 'Nothing logged yet.',
  '{n} 条 · 最近一条 {when}': '{n} line{s:n} · latest {when}',

  // ---------- 设置页：网络帮助 ----------
  '某个平台一直连不上？': 'A platform never connects?',
  浏览器里打开那个网站也一直转圈时看这里: 'Read this if that site also hangs when you open it in the browser',
  '有的网络（常见于校园网、公司网的出国线路）会把大的数据包悄悄丢掉。浏览器建立加密连接时发的第一个包正好很大，所以个别国外网站一直转圈打不开，而换个网络或走代理又正常。扩展用的是浏览器的网络，会跟着一起连不上。':
    'Some networks (often campus or corporate links abroad) silently drop large packets. The first packet a browser sends to set up an encrypted connection happens to be large, so a few sites hang forever while another network or a proxy works fine. The extension uses the browser network, so it fails in the same way.',
  '办法是把网卡的 MTU 调小，让电脑不再发线路过不去的包。<b>扩展没有权限改系统设置</b>，要你在管理员终端里运行命令：右键点「开始」→「终端(管理员)」，把命令贴进去回车。改完立即生效，不用重启。':
    'The fix is to lower the MTU of your network adapter so the computer stops sending packets the line cannot carry. <b>The extension cannot change system settings</b>; run the command yourself in an administrator terminal: right-click Start → Terminal (Admin), paste the command and press Enter. It takes effect at once, no restart needed.',
  '看现在的值（默认是 1500）': 'See the current value (default 1500)',
  '改成 1400': 'Set it to 1400',
  '改回 1500': 'Set it back to 1500',
  复制: 'Copy',
  '已复制，贴到管理员终端里运行': 'Copied — paste it into an administrator terminal',
  '想先确认是不是这个原因、该改成多少：项目的 <code>tools/mtu.ps1</code> 会实际探测线路能过多大的包，给出建议值；<code>.\\mtu.ps1 set</code> 修改，<code>.\\mtu.ps1 restore</code> 恢复原值。只适用于 Windows。':
    'To check whether this is the cause and what value to use: <code>tools/mtu.ps1</code> in the project probes how large a packet the line carries and suggests a value; <code>.\\mtu.ps1 set</code> applies it and <code>.\\mtu.ps1 restore</code> puts the original back. Windows only.',

  // ---------- 弹窗 ----------
  现在就查一次: 'Check now',
  立即查询: 'Refresh',
  去登录: 'Sign in',
  去设置: 'Open settings',
  '还没有启用任何平台。': 'No platform is switched on yet.',
  '没有查到稿件。': 'No manuscripts found.',
  '还没查到结果，点「立即查询」试试。': 'No results yet — try "Refresh".',
  '{name}：{label}': '{name}: {label}',

  // ---------- 通知 ----------
  稿件: 'Manuscript',
  '原来是：{from}': 'Was: {from}',
  '（空）': '(empty)',
  '新稿件：{status}': 'New manuscript: {status}',
  已出现: 'appeared',
  稿件从网站上消失了: 'A manuscript disappeared from the site',
  '连续几次都没查到，可能被撤回或移除了。': 'It was missing several times in a row; it may have been withdrawn or removed.',
  '还有 {n} 篇稿件有变化，点开扩展看全部。': '{n} more manuscript{s:n} changed. Open the extension to see them all.',
  '{name} 需要你登录一次': '{name} needs you to sign in',
  '点这里打开登录页。': 'Click to open the sign-in page.',

  // ---------- 后台命令的报错 ----------
  没有这个平台: 'No such platform',
  没有这个期刊网站: 'No such journal site',
  '没认出这个网址。AIP 的长这样：jap.peerx-press.org；SciCloud 的长这样：www.scicloudcenter.com/LPE':
    'Address not recognised. AIP sites look like jap.peerx-press.org; SciCloud sites look like www.scicloudcenter.com/LPE',
  '没认出追踪链接。它在 Elsevier 的投稿确认邮件里，长这样：track.authorhub.elsevier.com/?uuid=…':
    'Tracking link not recognised. It is in the Elsevier submission confirmation email and looks like track.authorhub.elsevier.com/?uuid=…',
  这条链接已经添加过了: 'This link has already been added',
  'Elsevier 查不到这条链接对应的稿件。检查是否贴全；审稿已经结束的稿件也查不到。':
    'Elsevier finds no manuscript for this link. Check that it was pasted in full; manuscripts whose review has ended cannot be found either.',
  不认识的账号类型: 'Unknown account type',
  账号和密码都要填: 'Both username and password are required',
  '这不是 Litchi 的备份文件': 'This is not a Litchi backup file',
  已安装: 'Installed',

  // ---------- 通用的失败原因 ----------
  登录已失效: 'Signed out',
  账号或密码可能不对: 'The username or password may be wrong',
  请求被网站拦截: 'The site blocked the request',
  '{host} 超过 {n} 秒没有响应': '{host} did not respond within {n} s',
  '连不上 {host}': 'Cannot reach {host}',
  '{host} 要求人机验证（HTTP {code}）': '{host} asks for a human check (HTTP {code})',
  '{host} 暂时不可用（HTTP {code}）': '{host} is temporarily unavailable (HTTP {code})',
  'IndexedDB 事务失败': 'IndexedDB transaction failed',
  '账号保险箱的密钥丢了，请重新填写账号': 'The key of the account vault is gone; please enter the account again',
  '解析投稿网站返回的 HTML 页面': 'Parse the HTML pages returned by submission sites',
  '解析失败（{name}）：{why}': 'Parsing failed ({name}): {why}',
  没有回应: 'no reply',
  '没有名为 {name} 的解析器': 'No parser named {name}',
  '{name} 说账号或密码不对': '{name} says the username or password is wrong',
  '打开后台标签页，用保存的账号登录': 'Opening a background tab to sign in with the saved account',
  '打开后台标签页，看登录能否自己恢复': 'Opening a background tab to see whether the sign-in restores itself',
  '标签页登录成功，已关闭': 'Signed in through the tab; tab closed',
  '标签页登录没成功（{reason}），已关闭': 'Sign-in through the tab did not work ({reason}); tab closed',
  '用保存的账号登录 {name}，{n} 次都没成功。为了不让账号被锁，不会再自动登录。':
    'Signing in to {name} with the saved account failed {n} times. To keep the account from being locked, it will not be tried again automatically.',
  '{message} 请在设置里核对后重新保存账号，或者自己去网站登录一次。': '{message} Check the account in settings and save it again, or sign in on the site yourself.',
  查到一半登录失效了: 'The session expired halfway through the check',
  '已用保存的账号在后台重新登录': 'Signed in again in the background with the saved account',
  '登录已失效，尝试恢复': 'Signed out; trying to restore the session',
  稿件页上读不出状态: 'Cannot read the status on the manuscript page',
  '稿件超过 {n} 篇，只读了前面的': 'More than {n} manuscripts; only the first ones were read',
  无: 'none',
  没认出: 'not recognised',

  // ---------- AIP ----------
  '{host} 把请求转到了别的网站': '{host} redirected the request to another site',
  '有一个稿件文件夹没读到：{why}': 'One manuscript folder could not be read: {why}',
  '首页上没有稿件链接。页面上的链接类型：{kinds}': 'No manuscript links on the home page. Link types on the page: {kinds}',
  '{ref} 没读到：{why}': '{ref} could not be read: {why}',
  '{n} 篇': '{n} manuscript{s:n}',
  '{host} 的登录已失效，请在这个网站登录一次': 'Signed out of {host}; please sign in on that site once',
  '查到一半登录失效，从头再试一次': 'The session expired halfway; starting over once',

  // ---------- Elsevier ----------
  '审稿阶段可能已结束（追踪页已查不到）': 'Review has probably ended (no longer on the tracking page)',
  '{status}（审稿人已接受 {a}，已审回 {b}）': '{status} (reviewers accepted: {a}, reviews in: {b})',
  '（审稿人已接受 {a}，已审回 {b}）': ' (reviewers accepted: {a}, reviews in: {b})',
  'Elsevier 追踪接口的回答和预想的不一样': 'The Elsevier tracking service answered in an unexpected way',
  'Elsevier 追踪接口返回了 HTTP {code}': 'The Elsevier tracking service returned HTTP {code}',
  '追踪链接 {id} 查不到稿件：可能没贴全，或者这篇的审稿早就结束了': 'Tracking link {id} finds no manuscript: it may be incomplete, or the review ended long ago',
  '有的稿件这次没查到：{why}': 'Some manuscripts could not be checked this time: {why}',
  '{n} 篇（追踪链接 {links} 条）': '{n} manuscript{s:n} ({links} tracking link{s:links})',

  // ---------- IEEE ----------
  'IEEE Author Portal 的登录已失效，请在 ieee.submission.researchexchange.com 登录一次': 'Signed out of the IEEE Author Portal; please sign in at ieee.submission.researchexchange.com once',
  'IEEE Author Portal 的回答和预想的不一样（HTTP {code}）': 'The IEEE Author Portal answered in an unexpected way (HTTP {code})',
  '{n} 篇（接口返回 {hits} 条）；状态：{statuses}': '{n} manuscript{s:n} ({hits} returned by the service); statuses: {statuses}',
  '稿件超过 {n} 篇，只读了最近的 {n} 篇': 'More than {n} manuscripts; only the latest {n} were read',

  // ---------- MDPI ----------
  'MDPI 的令牌接口返回了没见过的内容（HTTP {code}）': 'The MDPI token service returned something unexpected (HTTP {code})',
  'MDPI 的 Dashboard 页里找不到 CSRF 令牌': 'No CSRF token found on the MDPI Dashboard page',
  'MDPI 的稿件接口返回了没见过的内容（HTTP {code}）': 'The MDPI manuscript service returned something unexpected (HTTP {code})',
  'MDPI「{list}」列表超过 {n} 篇，只读了前面的': 'The MDPI "{list}" list has more than {n} manuscripts; only the first ones were read',
  'MDPI 的{page}没读到（HTTP {code}）': 'MDPI: could not read the {page} (HTTP {code})',
  'MDPI 的{page}和预想的不一样，没认出稿件表': 'MDPI: the {page} looks different from expected; no manuscript table recognised',
  'MDPI 的{page}上有 {ids} 个稿件号，只认出 {rows} 篇': 'MDPI: the {page} shows {ids} manuscript IDs, but only {rows} were recognised',
  'MDPI 的{page}可能还有下一页，目前只读第一页': 'MDPI: the {page} may have more pages; only the first one is read for now',
  'MDPI 的{page}没读到：{why}': 'MDPI: could not read the {page}: {why}',
  共同作者页: 'co-authored page',
  '统一登录还有效，已恢复，没有用到密码': 'Single sign-on was still valid; session restored without using the password',
  '令牌被拒，尝试恢复登录': 'Token refused; trying to restore the session',
  'MDPI 的登录已失效，请在 susy.mdpi.com 登录一次': 'Signed out of MDPI; please sign in at susy.mdpi.com once',
  '{n} 篇（接口 {api}，Dashboard {dash}，共同作者页 {co}）': '{n} manuscript{s:n} (service {api}, Dashboard {dash}, co-authored page {co})',

  // ---------- Optica ----------
  'Optica 的投稿系统把请求转到了别的网站': 'The Optica submission system redirected the request to another site',
  'Optica 的登录已失效，请在 prism.optica.org 登录一次': 'Signed out of Optica; please sign in at prism.optica.org once',
  'Optica 的「{tab}」标签页没读到：{why}': 'Optica: could not read the "{tab}" tab: {why}',
  'Optica 的作者页和预想的不一样，没认出稿件表': 'Optica: the author page looks different from expected; no manuscript table recognised',
  '{n} 篇（通讯作者 {own}，共同作者 {co}）；页面上 {tables} 张稿件表、{rows} 行，标签页：{tabs}':
    '{n} manuscript{s:n} (corresponding author {own}, co-author {co}); {tables} manuscript table{s:tables} and {rows} row{s:rows} on the page; tabs: {tabs}',

  // ---------- SciCloud ----------
  'SciCloud 把 {code} 的请求转到了别处': 'SciCloud redirected the request for {code} elsewhere',
  'SciCloud {code} 的页面和预想的不一样': 'The SciCloud {code} page looks different from expected',
  'SciCloud {code} 的登录已失效，请在这个网站登录一次': 'Signed out of SciCloud {code}; please sign in on that site once',
  共同作者的稿件页上没认出稿件表: 'No manuscript table recognised on the co-authored page',
  '「{queue}」里标着 {n} 篇，但没认出稿件表': '"{queue}" shows {n} manuscript{s:n}, but no manuscript table was recognised',
  '「{queue}」没读到：{why}': 'Could not read "{queue}": {why}',
  '{n} 篇；菜单上的队列：{queues}': '{n} manuscript{s:n}; queues in the menu: {queues}',

  // ---------- Science ----------
  'Science 投稿系统一小时不用就会自己退出，现在没有登录。你登录并开着 cts.sciencemag.org 的时候，扩展会顺便查一次。':
    'The Science submission system signs you out after an hour of inactivity, and you are not signed in now. While you are signed in with cts.sciencemag.org open, the extension checks once.',
  'Science 投稿系统的回答和预想的不一样（HTTP {code}）': 'The Science submission system answered in an unexpected way (HTTP {code})',
  '{n} 篇（接口返回 {tasks} 条任务）；状态：{statuses}': '{n} manuscript{s:n} ({tasks} task{s:tasks} returned by the service); statuses: {statuses}',

  // ---------- Springer Nature ----------
  'Springer Nature 把请求转到了别的网站': 'Springer Nature redirected the request to another site',
  'Springer Nature 返回了 HTTP {code}': 'Springer Nature returned HTTP {code}',
  '登录已失效，开后台标签页看能不能自己续上': 'Signed out; opening a background tab to see whether the session renews itself',
  'Springer Nature 的登录已失效，请在 submission.springernature.com 登录一次': 'Signed out of Springer Nature; please sign in at submission.springernature.com once',
  '0 篇（列表是空的）': '0 manuscripts (the list is empty)',
  'Springer Nature 的稿件列表上没认出稿件，也不是空列表': 'No manuscripts recognised on the Springer Nature list, and it is not an empty list either',
  '稿件列表有分页，只读了第一页': 'The manuscript list has several pages; only the first one was read',
  '{what}没读到：{why}': '{what} could not be read: {why}',
  有一篇稿件: 'One manuscript',
  'Springer Nature 的稿件页上读不出状态，页面可能和预想的不一样': 'Cannot read the status on the Springer Nature manuscript pages; they may look different from expected',
  '{n} 篇（列表上 {listed} 篇）': '{n} manuscript{s:n} ({listed} on the list)',

  // ---------- Wiley ----------
  'Wiley 的稿件接口返回了没见过的内容（HTTP {code}）': 'The Wiley manuscript service returned something unexpected (HTTP {code})',
  '登录已失效，先在后台续登': 'Signed out; renewing in the background first',
  '后台续登成功，没有打开窗口': 'Renewed in the background without opening a window',
  'Wiley 的登录已失效，请在 authors.wiley.com 登录一次': 'Signed out of Wiley; please sign in at authors.wiley.com once',
  '{n} 篇（共 {cards} 张卡片，草稿不计）': '{n} manuscript{s:n} ({cards} card{s:cards} in total, drafts not counted)',
  'Wiley 有一部分稿件这次没取到（{why}）': 'Wiley: some manuscripts could not be fetched this time ({why})',
};
