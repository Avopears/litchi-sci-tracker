// 从登录页里读出登录表单，供后台直接提交（不用打开任何窗口）。

/** 页面的基准网址：有 <base href> 时相对链接以它为准。 */
export function baseOf(doc, url) {
  const declared = doc.querySelector('base[href]')?.getAttribute('href');
  try {
    return new URL(declared || url, url).href;
  } catch {
    return url;
  }
}

const SKIPPED_TYPES = new Set(['submit', 'button', 'image', 'reset', 'file']);

function valueOf(el) {
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') return el.textContent || '';
  if (tag === 'SELECT') {
    const option = el.querySelector('option[selected]') || el.querySelector('option');
    return option ? option.getAttribute('value') ?? (option.textContent || '').trim() : '';
  }
  return el.getAttribute('value') || '';
}

/**
 * 含密码框的那个表单。没有时返回 null。
 * @returns {{action: string, method: string, fields: [string, string][], userField: string|null, passField: string, submit: [string, string]|null}|null}
 */
export function loginForm(doc, url) {
  const password = doc.querySelector('input[type=password]');
  const form = password?.closest('form');
  const passField = password?.getAttribute('name');
  if (!form || !passField) return null;
  const fields = [];
  let userField = null;
  let pastPassword = false;
  for (const el of form.querySelectorAll('input, select, textarea')) {
    const name = el.getAttribute('name');
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (el === password) {
      pastPassword = true;
      fields.push([name, '']);
      continue;
    }
    if (!name || SKIPPED_TYPES.has(type)) continue;
    if ((type === 'checkbox' || type === 'radio') && !el.hasAttribute('checked')) continue;
    // 用户名：密码框之前最近的那个文本框或邮箱框
    if (!pastPassword && el.tagName.toUpperCase() === 'INPUT' && (type === 'text' || type === 'email')) userField = name;
    fields.push([name, valueOf(el)]);
  }
  const button = form.querySelector('input[type=submit][name], button[type=submit][name]');
  let action;
  try {
    action = new URL(form.getAttribute('action') || url, baseOf(doc, url)).href;
  } catch {
    return null;
  }
  return {
    action,
    method: (form.getAttribute('method') || 'get').toLowerCase(),
    fields,
    userField,
    passField,
    submit: button ? [button.getAttribute('name'), button.getAttribute('value') || ''] : null,
  };
}

/** 填上账号后的提交内容，和你在页面上点「登录」时浏览器发出的一样。 */
export function fillLogin(form, credential) {
  const pairs = form.fields.map(([name, value]) => {
    if (name === form.userField) return [name, credential.username];
    if (name === form.passField) return [name, credential.password];
    return [name, value];
  });
  if (form.submit) pairs.push(form.submit);
  return pairs;
}
