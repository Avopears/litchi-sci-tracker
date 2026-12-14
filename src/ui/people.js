// 常用作者信息的界面。设置页里能加、改、删、拖着调顺序；弹窗里只用来点一下复制
// （在投稿网站上填作者信息时，点工具栏图标就能拿到）。数据的存取在 core/people.js。

import { decodeText, getPeople, MAX_PEOPLE, peopleFromTable, peopleToTable, PERSON_FIELDS } from '../core/people.js';
import { t, tx } from '../core/i18n.js';
import { el, icon, saveFile, send } from './common.js';
import { glide, rowDrag } from './drag.js';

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
  let dragging = false; // 正拖着一行：这时不重画，不然手里那一行就没了
  let stale = false; // 拖的时候攒下的重画
  let moving = 0; // 挪了位置、还没存完的次数：这期间不读存储，免得闪回旧顺序
  let glideEnd = 0; // 用方向键挪的那一下，滑到什么时候算完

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

  // 从表格文件导入一批：先在这里读出来，说清楚读到了几个、第一个是谁（列认错了一眼能看出来），点了确定才加
  const picker = el('input', {
    type: 'file',
    accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain',
    hidden: true,
    onchange: async () => {
      const file = picker.files[0];
      picker.value = '';
      if (!file) return;
      if (/\.xlsx?$/i.test(file.name)) return tell(t('Excel 工作簿读不了。请在 Excel 里「另存为」CSV，再导入那个 CSV 文件。'));
      if (file.size > 2_000_000) return tell(t('这个文件太大了，不像是作者名单'));
      const found = peopleFromTable(decodeText(await file.arrayBuffer()));
      if (!found.length) return tell(t('没有从这个文件里读到作者信息。要 CSV 表格：一行一个人，列是姓名、邮箱、单位、备注。'));
      const sample = PERSON_FIELDS.filter((field) => found[0][field]).map((field) => `${t(LABELS[field])}: ${found[0][field]}`).join('\n');
      if (!confirm(`${t('读到 {n} 个人。第一个是：', { n: found.length })}\n\n${sample}\n\n${t('对的话点确定导入；列对不上就点取消，改一下表格的列名再来。')}`)) return;
      let result;
      try {
        result = await send('importPeople', { people: found });
      } catch (e) {
        return tell(tx(e.message || String(e)));
      }
      tell(
        t('导入了 {n} 个人。', { n: result.added }) +
          (result.same ? t('有 {n} 个已经有了，没有重复加。', { n: result.same }) : '') +
          (result.over ? t('名单满了（最多 {max} 个），有 {n} 个没加进去。', { max: MAX_PEOPLE, n: result.over }) : ''),
      );
      render();
    },
  });
  const importButton = el('button', { type: 'button', title: t('选一个 CSV 表格，一次加进来一批人'), onclick: () => picker.click() }, t('从表格导入…'));
  const exportButton = el(
    'button',
    {
      type: 'button',
      title: t('存成 CSV 表格，Excel 能打开；名单是空的时候存出来的是只有列名的模板'),
      // 开头的 \uFEFF 是给 Excel 看的：没有它，Excel 会把 UTF-8 的中文读成乱码
      onclick: () => saveFile(`litchi-authors-${new Date().toISOString().slice(0, 10)}.csv`, `\uFEFF${peopleToTable(people, Object.fromEntries(PERSON_FIELDS.map((field) => [field, t(LABELS[field])])))}`, 'text/csv'),
    },
    t('导出表格'),
  );

  function edit(id) {
    editing = id;
    const person = people.find((other) => other.id === id);
    for (const field of PERSON_FIELDS) inputs[field].value = person?.[field] || '';
    form.hidden = id === null;
    for (const button of [addButton, importButton, exportButton]) button.hidden = id !== null;
    if (id !== null) inputs.name.focus();
    draw();
  }

  const act = (cmd, payload) => send(cmd, payload).then(render, (e) => tell(tx(e.message || String(e))));

  function row(person) {
    const cells = PERSON_FIELDS.filter((field) => person[field]).map((field) =>
      el('button', { type: 'button', class: `copy ${field}`, title: `${t('点一下复制{what}', { what: t(LABELS[field]) })}\n${person[field]}`, onclick: (event) => copy(person[field], event.currentTarget, tell) }, person[field]),
    );
    // 每行最前面一排图标按钮，位置固定，所以每一行的姓名都从同一处开始。这一行没有的那个按钮留着空位
    const who = person.name || person.email || person.affiliation;
    const button = (glyph, label, onclick, { title = label, danger = false } = {}) => el('button', { type: 'button', class: `icon-btn${danger ? ' danger' : ''}`, title, 'aria-label': label, onclick }, icon(glyph));
    const blank = () => el('span', { class: 'icon-btn blank', 'aria-hidden': 'true' });
    // 一整行：用 Tab 隔开，贴进 Word、Excel 的作者表里正好一人一行、一项一格
    const line = ['name', 'email', 'affiliation'].map((field) => person[field]).filter(Boolean);
    const acts = [
      // 把手：看得见的「这里能拖」，触屏只能按它拖，键盘选中它以后按上下方向键挪
      editable && el('button', { type: 'button', class: 'icon-btn grip', title: t('按住拖动，调整顺序；选中后也可以按上下方向键'), 'aria-label': t('调整 {name} 的位置', { name: who }) }, icon('grip')),
      line.length > 1 ? button('copy', t('复制整行'), (event) => copy(line.join('\t'), event.currentTarget.closest('.person'), tell), { title: t('复制整行，各项用 Tab 隔开：贴进表格里正好一项一格') }) : blank(),
      ...(editable
        ? [
            button('edit', t('修改'), () => edit(person.id)),
            button('trash', t('删除'), () => confirm(t('删掉 {name}？', { name: who })) && act('deletePerson', { id: person.id }), { danger: true }),
          ]
        : []),
    ];
    return el('div', { class: `person${editing === person.id ? ' editing' : ''}`, 'data-id': person.id }, el('div', { class: 'acts' }, ...acts), el('div', { class: 'cells' }, ...cells));
  }

  const rows = () => [...list.querySelectorAll(':scope > .person')];

  function draw() {
    if (dragging) return void (stale = true);
    stale = false;
    // 重画会把按钮都换成新的：键盘正停在哪一行的哪个按钮上，画完放回去
    const active = list.contains(document.activeElement) ? document.activeElement : null;
    const home = active?.closest('.person');
    const keep = home && { id: home.dataset.id, at: [...home.querySelectorAll('button')].indexOf(active) };
    list.replaceChildren(...people.map(row));
    list.classList.toggle('sortable', editable && people.length > 1);
    list.classList.toggle('single', people.length < 2); // 只有一个人时没什么可排的（drag.js 认这个类）
    if (keep) rows().find((node) => node.dataset.id === keep.id)?.querySelectorAll('button')[keep.at]?.focus();
    if (!people.length && editable) list.append(el('p', { class: 'note' }, t('还没有记。把自己的、常合作的人的姓名、邮箱、单位记在这里，投稿填作者信息时点一下就复制。')));
    addButton.disabled = importButton.disabled = people.length >= MAX_PEOPLE;
  }

  /**
   * 把一个人挪到第 to 个。马上照新顺序摆好（连着按方向键时，下一下就从新位置算起），再去存。
   * 拖过来的那一行已经在位置上了，不用动；用方向键挪的在这里滑过去。
   */
  function move(id, to) {
    const at = people.findIndex((person) => person.id === id);
    const index = Math.max(0, Math.min(people.length - 1, to));
    if (at < 0 || index === at) return;
    people.splice(index, 0, ...people.splice(at, 1));
    const nodes = new Map(rows().map((node) => [node.dataset.id, node]));
    if ([...nodes.keys()].join() !== people.map((person) => person.id).join()) {
      const focused = document.activeElement;
      glide([...nodes.values()], () => list.prepend(...people.map((person) => nodes.get(person.id)).filter(Boolean)));
      if (focused !== document.activeElement && focused?.isConnected) focused.focus(); // 挪动会让把手丢掉焦点
      glideEnd = performance.now() + 200;
    }
    moving++;
    send('movePerson', { id, to: index })
      .catch((e) => tell(tx(e.message || String(e))))
      // 等滑完再照存储重画；没存上的话，这次重画读回原来的顺序，页面和实际存的保持一致
      .then(() => setTimeout(() => !--moving && render(), Math.max(0, glideEnd - performance.now())));
  }

  if (editable)
    rowDrag(list, {
      onState: (active) => {
        dragging = active;
        if (!active && stale) draw();
      },
      onDrop: (id, _side, index) => move(id, index),
      onNudge: (id, key) => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[key];
        if (step) move(id, people.findIndex((person) => person.id === id) + step);
      },
    });

  async function render() {
    if (moving) return people.length;
    people = await getPeople();
    if (editing && editing !== 'new' && !people.some((person) => person.id === editing)) edit(null);
    else draw();
    return people.length;
  }

  const tools = editable && [
    form,
    el('div', { class: 'row' }, addButton, importButton, exportButton, picker),
    el('p', { class: 'hint' }, t('人多的话用表格：Excel 里一行一个人，列是姓名、邮箱、单位、备注（第一行写不写列名都行），另存为 CSV，再点「从表格导入」。已经有的不会重复加。')),
  ];
  box.replaceChildren(list, ...(tools || []), ...(say ? [] : [status]));
  return render;
}
