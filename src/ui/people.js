// 常用作者信息的界面。设置页里能加、改、删、调顺序；弹窗里只用来点一下复制
// （在投稿网站上填作者信息时，点工具栏图标就能拿到）。数据的存取在 core/people.js。

import { getPeople, MAX_PEOPLE, PERSON_FIELDS } from '../core/people.js';
import { t, tx } from '../core/i18n.js';
import { el, send } from './common.js';

const LABELS = { name: '姓名', email: '邮箱', affiliation: '单位', note: '备注' };
const PLACEHOLDERS = { name: '姓名', email: '邮箱', affiliation: '单位（投稿时怎么写就怎么记）', note: '备注：ORCID、电话、通讯地址，可不填' };

/** 复制一段文字，被点的那一格闪一下。say 用来告诉人复制了什么。 */
async function copy(value, node, say) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    return say(t('浏览器不让复制，请手动选中再复制'));
  }
  node.classList.add('copied');
  setTimeout(() => node.classList.remove('copied'), 900);
  say(t('已复制：{what}', { what: value.length > 48 ? `${value.slice(0, 48)}…` : value.replace(/\t/g, ' · ') }));
}

/**
 * 在 box 里画名单。返回一个函数，数据变了就调它重画（只重画名单，正在填的表单不动）。
 * editable：能加、改、删（设置页）。say(text)：显示一句提示；不给的话写在名单下面的一行里。
 */
export function peoplePanel(box, { editable = false, say } = {}) {
  const list = el('div', { class: 'people-list' });
  const status = el('div', { class: 'people-status', role: 'status' });
  let statusTimer = 0;
  const tell =
    say ||
    ((text) => {
      status.textContent = text;
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => (status.textContent = ''), 2500);
    });
  let people = [];
  let editing = null; // 正在改的那个人的编号；'new' 是在加新的

  const inputs = Object.fromEntries(PERSON_FIELDS.map((field) => [field, el('input', { type: 'text', placeholder: t(PLACEHOLDERS[field]), 'aria-label': t(LABELS[field]), autocomplete: 'off', spellcheck: false })]));
  const addButton = el('button', { type: 'button', onclick: () => edit('new') }, t('添加一个人'));
  const form = el(
    'form',
    {
      class: 'people-form',
      hidden: true,
      onsubmit: async (event) => {
        event.preventDefault();
        const person = Object.fromEntries(PERSON_FIELDS.map((field) => [field, inputs[field].value]));
        if (editing !== 'new') person.id = editing;
        try {
          await send('savePerson', { person });
        } catch (e) {
          return tell(tx(e.message || String(e)));
        }
        edit(null);
        render();
      },
    },
    ...PERSON_FIELDS.map((field) => inputs[field]),
    el('button', { class: 'primary' }, t('保存')),
    el('button', { type: 'button', onclick: () => edit(null) }, t('取消')),
  );

  function edit(id) {
    editing = id;
    const person = people.find((other) => other.id === id);
    for (const field of PERSON_FIELDS) inputs[field].value = person?.[field] || '';
    form.hidden = id === null;
    addButton.hidden = id !== null;
    if (id !== null) inputs.name.focus();
    draw();
  }

  const act = (cmd, payload) => send(cmd, payload).then(render, (e) => tell(tx(e.message || String(e))));

  function row(person, index) {
    const cells = PERSON_FIELDS.filter((field) => person[field]).map((field) =>
      el('button', { type: 'button', class: `copy ${field}`, title: `${t('点一下复制{what}', { what: t(LABELS[field]) })}\n${person[field]}`, onclick: (event) => copy(person[field], event.currentTarget, tell) }, person[field]),
    );
    // 一整行：用 Tab 隔开，贴进 Word、Excel 的作者表里正好一人一行、一项一格
    const line = ['name', 'email', 'affiliation'].map((field) => person[field]).filter(Boolean);
    const whole = line.length > 1 && el('button', { type: 'button', class: 'link', title: t('复制整行，各项用 Tab 隔开：贴进表格里正好一项一格'), onclick: (event) => copy(line.join('\t'), event.currentTarget.closest('.person'), tell) }, t('复制整行'));
    const tools = editable && [
      index > 0 && el('button', { type: 'button', class: 'link', title: t('往上挪一位'), 'aria-label': t('往上挪一位'), onclick: () => act('movePerson', { id: person.id, step: -1 }) }, '↑'),
      el('button', { type: 'button', class: 'link', onclick: () => edit(person.id) }, t('修改')),
      el('button', { type: 'button', class: 'link', onclick: () => confirm(t('删掉 {name}？', { name: person.name || person.email || person.affiliation })) && act('deletePerson', { id: person.id }) }, t('删除')),
    ];
    return el('div', { class: `person${editing === person.id ? ' editing' : ''}` }, el('div', { class: 'cells' }, ...cells), el('div', { class: 'acts' }, whole, ...(tools || [])));
  }

  function draw() {
    list.replaceChildren(...people.map(row));
    if (!people.length && editable) list.append(el('p', { class: 'note' }, t('还没有记。把自己的、常合作的人的姓名、邮箱、单位记在这里，投稿填作者信息时点一下就复制。')));
    addButton.disabled = people.length >= MAX_PEOPLE;
  }

  async function render() {
    people = await getPeople();
    if (editing && editing !== 'new' && !people.some((person) => person.id === editing)) edit(null);
    else draw();
    return people.length;
  }

  box.replaceChildren(list, ...(editable ? [form, el('div', { class: 'row' }, addButton)] : []), ...(say ? [] : [status]));
  return render;
}
