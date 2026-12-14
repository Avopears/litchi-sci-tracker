// 常用作者信息：投稿时反复要填的姓名、邮箱、单位（自己的，常合作的人的），记一次，以后点一下就复制。
// 存在 chrome.storage.local 的 people 里。不是密码，不加密；只在这台电脑上，备份文件里有。

import { mutate, read } from './store.js';

/** 一个人的几项，按界面上的顺序。 */
export const PERSON_FIELDS = ['name', 'email', 'affiliation', 'note'];
const LIMITS = { name: 120, email: 200, affiliation: 300, note: 400 };
export const MAX_PEOPLE = 60;

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const sameAs = (a) => (b) => PERSON_FIELDS.every((field) => a[field].toLowerCase() === b[field].toLowerCase());

/** 只留认得的几项，去掉多余的空白；一项都没填的返回 null。 */
export function cleanPerson(value) {
  if (!value || typeof value !== 'object') return null;
  const person = Object.fromEntries(PERSON_FIELDS.map((field) => [field, text(value[field], LIMITS[field])]));
  if (!PERSON_FIELDS.some((field) => person[field])) return null;
  return { id: /^[\w-]{1,40}$/.test(value.id || '') ? value.id : newId(), ...person };
}

/** 存下来的名单可能来自备份文件或旧版本：不成样子的丢掉，编号重复的只留第一个。 */
export function cleanPeople(value) {
  const seen = new Set();
  const list = [];
  for (const item of Array.isArray(value) ? value : []) {
    const person = cleanPerson(item);
    if (!person || seen.has(person.id) || list.length >= MAX_PEOPLE) continue;
    seen.add(person.id);
    list.push(person);
  }
  return list;
}

export const getPeople = async () => cleanPeople(await read('people', []));

/** 带着已有的编号来是改，没有编号是加在最后。返回存下来的那一条。 */
export async function savePerson(input) {
  const person = cleanPerson(input);
  if (!person) throw new Error('姓名、邮箱、单位至少填一项');
  await mutate('people', [], (saved) => {
    const list = cleanPeople(saved);
    const at = list.findIndex((other) => other.id === input.id);
    if (at >= 0) list[at] = person;
    else if (list.length >= MAX_PEOPLE) throw new Error(`最多记 ${MAX_PEOPLE} 个人`);
    else list.push(person);
    return list;
  });
  return person;
}

export const deletePerson = (id) => mutate('people', [], (saved) => cleanPeople(saved).filter((person) => person.id !== id));

/** 挪到第 to 个（从 0 数；比末尾还大就放到末尾）。别的人顺着让位，不是两个人对调。 */
export const movePerson = (id, to) =>
  mutate('people', [], (saved) => {
    const list = cleanPeople(saved);
    const at = list.findIndex((person) => person.id === id);
    if (at < 0 || !Number.isInteger(to)) return undefined;
    const index = Math.max(0, Math.min(list.length - 1, to));
    if (index === at) return undefined;
    list.splice(index, 0, ...list.splice(at, 1));
    return list;
  });

/**
 * 一次加进来一批（从备份里补回来，或者从表格文件导入）。本机已有一模一样的不重复加，这一批里自己重复的也只加一次。
 * 返回 { added 加了几个, same 已经有的几个, over 名单满了没加进去的几个 }。
 */
export async function addPeople(incoming) {
  let result;
  await mutate('people', [], (saved) => {
    result = { added: 0, same: 0, over: 0 };
    const list = cleanPeople(saved);
    const ids = new Set(list.map((person) => person.id));
    for (const item of (Array.isArray(incoming) ? incoming : []).slice(0, MAX_ROWS)) {
      const person = cleanPerson(item);
      if (!person) continue;
      if (list.some(sameAs(person))) result.same++;
      else if (list.length >= MAX_PEOPLE) result.over++;
      else {
        list.push(ids.has(person.id) ? { ...person, id: newId() } : person);
        ids.add(list.at(-1).id);
        result.added++;
      }
    }
    return result.added ? list : undefined;
  });
  return result;
}

export const mergePeople = async (incoming) => (await addPeople(incoming)).added;

// ---------- 表格文件（CSV）----------
// 一行一个人。列按第一行的列名认（姓名、邮箱、单位、备注，中英文都行）；没有列名就按这个顺序，
// 邮箱那一列看哪一列里有 @ 自己找。

const MAX_ROWS = 2000;
const DELIMITERS = ['\t', ',', ';'];
/** 列名（去掉空格和标点、转成小写之后）→ 是哪一项。first、last 是分开写的名和姓，拼成姓名。 */
const HEADERS = {
  name: /^(姓名|名字|作者|作者姓名|name|fullname|author|authorname)$/,
  first: /^(名|firstname|givenname|given)$/,
  last: /^(姓|lastname|familyname|surname|family)$/,
  email: /^(邮箱|邮件|电子邮箱|电子邮件|邮箱地址|email|mail|emailaddress)$/,
  affiliation: /^(单位|机构|工作单位|所在单位|学校|院校|affiliations?|institution|institute|organi[sz]ation|university)$/,
  note: /^(备注|说明|其他|notes?|remarks?|comments?|orcid)$/,
};
const headerKind = (cell) => {
  const key = cell.toLowerCase().replace(/[\s\-_.:：()（）*]/g, '');
  return Object.keys(HEADERS).find((kind) => HEADERS[kind].test(key));
};

/**
 * 文件的字节 → 文字。Excel 中文版「另存为 CSV」存出来是 GBK，「Unicode 文本」是 UTF-16，
 * 别的软件一般是 UTF-8：先看文件头，再按 UTF-8 读，读不通就按 GB18030。
 */
export function decodeText(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('gb18030').decode(data);
  }
}

/** 表格文字 → 一行行的格子。分隔符看第一行里哪种最多（逗号、Tab、分号）；引号里的分隔符和换行算内容；空行不要。 */
export function tableRows(text) {
  const first = text.split(/\r?\n/).find((line) => line.trim()) || '';
  const count = (mark) => first.split(mark).length - 1;
  const delimiter = DELIMITERS.reduce((best, mark) => (count(mark) > count(best) ? mark : best), ',');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (ch === delimiter) endCell();
    else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) endRow();
  return rows;
}

/** 表格文字 → 一批人（还没有编号，没去重；交给 addPeople）。读不出人来返回空数组。 */
export function peopleFromTable(text) {
  // 里面有控制字符或者读不成字的字节：这不是文字表格（图片、Excel 工作簿之类），不硬读
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(String(text || ''))) return [];
  const rows = tableRows(String(text || '')).slice(0, MAX_ROWS);
  if (!rows.length) return [];
  const named = rows[0].map(headerKind);
  // 第一行里有认得的列名、又没有邮箱地址，才当它是列名
  const hasHeader = named.some(Boolean) && !rows[0].some((cell) => cell.includes('@'));
  let columns = named;
  if (!hasHeader) {
    const width = Math.max(...rows.map((cells) => cells.length));
    const mails = (at) => rows.filter((cells) => /\S@\S/.test(cells[at] || '')).length;
    let emailAt = -1;
    for (let at = 0; at < width; at++) if (mails(at) > (emailAt < 0 ? 0 : mails(emailAt))) emailAt = at;
    const rest = emailAt < 0 ? [...PERSON_FIELDS] : PERSON_FIELDS.filter((field) => field !== 'email');
    columns = Array.from({ length: width }, (_, at) => (at === emailAt ? 'email' : rest.shift()));
  }
  return (hasHeader ? rows.slice(1) : rows)
    .map((cells) => {
      const got = {};
      cells.forEach((cell, at) => {
        if (columns[at] && cell) got[columns[at]] = got[columns[at]] ? `${got[columns[at]]}; ${cell}` : cell;
      });
      const [first, last] = [got.first || '', got.last || ''];
      const split = /[\u3400-\u9fff]/.test(first + last) ? last + first : [first, last].filter(Boolean).join(' '); // 中文名是姓在前、不空格
      return { name: got.name || split, email: got.email || '', affiliation: got.affiliation || '', note: got.note || '' };
    })
    .filter((person) => PERSON_FIELDS.some((field) => person[field]));
}

/** 一批人 → 表格文字（第一行是列名）。labels 是四项各自的列名。 */
export function peopleToTable(people, labels) {
  const quote = (value) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const rows = [PERSON_FIELDS.map((field) => labels[field]), ...people.map((person) => PERSON_FIELDS.map((field) => person[field] || ''))];
  return rows.map((cells) => cells.map(quote).join(',')).join('\r\n') + '\r\n';
}
