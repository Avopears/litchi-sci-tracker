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

/** 往上或往下挪一位（step 是 -1 或 1）；到头了不动。 */
export const movePerson = (id, step) =>
  mutate('people', [], (saved) => {
    const list = cleanPeople(saved);
    const at = list.findIndex((person) => person.id === id);
    const to = at + (step < 0 ? -1 : 1);
    if (at < 0 || to < 0 || to >= list.length) return undefined;
    [list[at], list[to]] = [list[to], list[at]];
    return list;
  });

/** 从备份里补回来：本机已有一模一样的不重复加。返回加了几个。 */
export async function mergePeople(incoming) {
  let count = 0;
  await mutate('people', [], (saved) => {
    const list = cleanPeople(saved);
    const ids = new Set(list.map((person) => person.id));
    for (const person of cleanPeople(incoming)) {
      if (list.length >= MAX_PEOPLE || list.some(sameAs(person))) continue;
      list.push(ids.has(person.id) ? { ...person, id: newId() } : person);
      ids.add(list.at(-1).id);
      count++;
    }
    return count ? list : undefined;
  });
  return count;
}
