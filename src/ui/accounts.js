// 设置页上「保存的账号」那一块：导出、导入。
// 平时账号加密存在这台电脑上，钥匙是浏览器生成的，带不走。这里给两条出路：
//   口令加密的文件：换电脑、重装之前导出，到新电脑上导入。加密在后台做，密码明文不到这个页面上。
//   明文清单：自己看、交接给别人用的。只有这条路会把密码明文交到页面上，所以先问一句，后台还会记一笔。

import { isSealed, MIN_PASSPHRASE } from '../core/sealed.js';
import { getSettings } from '../core/store.js';
import { allProviders } from '../providers/index.js';
import { t, tx } from '../core/i18n.js';
import { clock, day, el, saveFile, send } from './common.js';

/** 明文清单：一个平台一段，记事本就能打开。不做成表格：Excel 会把开头的 0、等号、长数字改掉，密码差一个字就没用了。 */
export function plainList(accounts, now = Date.now()) {
  const lines = [t('Litchi 投稿追踪：保存的账号'), t('导出时间：{when}', { when: `${day(now)} ${clock(now).slice(-5)}` }), t('注意：这个文件里的密码没有加密，谁拿到都能看。用完请删掉，或者放到安全的地方。')];
  for (const account of accounts) {
    lines.push('', account.site);
    if (account.url) lines.push(`  ${t('登录网址')}: ${account.url}`);
    lines.push(`  ${t('账号')}: ${account.username}`, `  ${t('密码')}: ${account.password}`);
    if (account.savedAt) lines.push(`  ${t('保存日期')}: ${day(account.savedAt)}`);
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** 在 box 里画这一块。返回一个函数，保存的账号变了就调它（只更新那行说明，正在输的口令不动）。 */
export function accountsPanel(box, { say }) {
  const note = el('p', { class: 'hint' });
  const exportButton = el('button', { type: 'button', onclick: () => show('export') }, t('导出账号'));
  const picker = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const pass = el('input', { type: 'password', autocomplete: 'new-password' });
  const again = el('input', { type: 'password', placeholder: t('再输一次'), autocomplete: 'new-password' });
  const go = el('button', { class: 'primary' });
  const help = el('p', { class: 'hint' });
  const plain = el('button', { type: 'button', class: 'link', onclick: exportPlain }, t('不加密，导出成能直接看的清单…'));
  const form = el('form', { class: 'row', hidden: true, onsubmit: submit }, pass, again, go, el('button', { type: 'button', onclick: () => show(null) }, t('取消')));
  const more = el('div', { hidden: true }, help, plain);
  let mode = null; // null、'export'、'import'
  let chosen = null; // 要导入的文件内容

  function show(next) {
    mode = next;
    pass.value = again.value = '';
    if (!next) chosen = null;
    form.hidden = more.hidden = !next;
    again.hidden = plain.hidden = next !== 'export';
    pass.placeholder = next === 'import' ? t('导出时设的口令') : t('设一个口令（至少 {n} 个字符）', { n: MIN_PASSPHRASE });
    go.textContent = next === 'import' ? t('导入') : t('导出加密文件');
    help.textContent =
      next === 'import'
        ? t('本机已经有同一个平台的账号时，哪边保存得晚用哪边。')
        : t('文件用这个口令加密，导入时要输同一个口令。口令忘了文件就打不开，没有别的办法。');
    if (next) pass.focus();
  }

  async function submit(event) {
    event.preventDefault();
    if (go.disabled) return;
    go.disabled = true; // 口令要反复算几十万次，会等上一两秒
    try {
      if (mode === 'export') {
        if (pass.value.length < MIN_PASSPHRASE) return say(t('口令至少要 {n} 个字符', { n: MIN_PASSPHRASE }));
        if (pass.value !== again.value) return say(t('两次输的口令不一样'));
        const { file, count } = await send('exportAccounts', { passphrase: pass.value });
        saveFile(`litchi-accounts-${day(Date.now())}.json`, JSON.stringify(file, null, 2), 'application/json');
        say(t('已导出 {n} 个账号。记住口令，导入时要用。', { n: count }));
      } else {
        const result = await send('importAccounts', { file: chosen, passphrase: pass.value });
        say(t('导入完成：新增 {added} 个，更新 {updated} 个。', result) + (result.kept ? t('有 {n} 个本机保存得更晚，没有动。', { n: result.kept }) : '') + (result.skipped ? t('有 {n} 个认不出来，跳过了。', { n: result.skipped }) : ''));
      }
      show(null);
    } catch (e) {
      say(tx(e.message || String(e)));
    } finally {
      go.disabled = false;
      refresh();
    }
  }

  async function exportPlain() {
    if (!confirm(t('导出的清单里账号和密码都是明文，任何拿到这个文件的人都能看到。确定导出？'))) return;
    try {
      const { accounts } = await send('exportAccountsPlain');
      // 开头加一个 BOM：老版本的记事本靠它认出这是 UTF-8，不然中文是乱码
      saveFile(`litchi-accounts-${day(Date.now())}.txt`, `﻿${plainList(accounts)}`, 'text/plain');
      say(t('已导出 {n} 个账号的明文清单，注意保管。', { n: accounts.length }));
      show(null);
    } catch (e) {
      say(tx(e.message || String(e)));
    }
  }

  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    try {
      chosen = JSON.parse(await file.text());
    } catch {
      chosen = null;
    }
    if (!isSealed(chosen, 'accounts')) return say(t('这不是 Litchi 导出的账号文件'));
    show('import');
  });

  async function refresh() {
    const [saved, settings] = await Promise.all([send('credentials').catch(() => ({})), getSettings()]);
    const names = new Map(allProviders(settings).filter((p) => p.credentialIds[0]).map((p) => [p.credentialIds[0], p.name]));
    const ids = Object.keys(saved);
    note.textContent = ids.length
      ? t('已保存 {n} 个：{sites}。', { n: ids.length, sites: ids.map((id) => names.get(id) || id).join(t('、')) })
      : t('还没有保存账号。在稿件那一页的平台卡片底部点「填账号」保存，登录失效时就能自动重新登录。');
    exportButton.disabled = !ids.length;
    if (!ids.length && mode === 'export') show(null);
  }

  box.replaceChildren(
    note,
    el('div', { class: 'row' }, exportButton, el('button', { type: 'button', onclick: () => picker.click() }, t('导入账号')), picker),
    form,
    more,
    el('p', { class: 'hint' }, t('账号平时加密存在这台电脑上，钥匙是浏览器生成的，带不走。换电脑、重装之前在这里导出，到新电脑上再导入。')),
  );
  return refresh;
}
