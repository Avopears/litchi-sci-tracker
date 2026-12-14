// 假的 chrome.* 和假的网络，让后台代码（src/background.js）能在普通网页里整个跑起来。
// 只做了本项目用到的那些接口。

function event() {
  const listeners = [];
  return { listeners, addListener: (fn) => listeners.push(fn), fire: (...args) => listeners.map((fn) => fn(...args)) };
}

function storageArea(name, onChanged) {
  let data = {};
  const copy = (value) => (value === undefined ? undefined : structuredClone(value));
  return {
    async get(keys) {
      if (keys == null) return copy(data);
      const out = {};
      for (const key of [].concat(keys)) if (key in data) out[key] = copy(data[key]);
      return out;
    },
    async set(items) {
      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: data[key], newValue: copy(value) };
        data[key] = copy(value);
      }
      onChanged.fire(changes, name);
    },
    async remove(keys) {
      for (const key of [].concat(keys)) delete data[key];
    },
    async clear() {
      data = {};
    },
    peek: () => data,
  };
}

export function installFakeChrome() {
  const EXT = 'chrome-extension://fakeid/';
  const onChanged = event();
  const onMessage = event();
  const fake = {
    alarms: {},
    notifications: {},
    badge: { text: '' },
    tabs: new Map(),
    opened: [], // 开过的所有标签页的网址
    nextTab: 1,
    offscreen: false,
    optionsOpened: 0,
    cookies: {}, // {'<网址>|<名字>': 值}
  };

  /** 像浏览器那样把消息交给各个监听者，取第一个回答。 */
  function deliver(message, sender) {
    return new Promise((resolve) => {
      let waiting = false;
      let answered = false;
      const reply = (value) => {
        if (!answered) {
          answered = true;
          resolve(value);
        }
      };
      for (const listener of onMessage.listeners) if (listener(message, sender, reply) === true) waiting = true;
      if (!waiting && !answered) resolve(undefined);
    });
  }
  fake.fromPage = (message, page = 'src/ui/options.html') => deliver(message, { id: 'fakeid', url: EXT + page });
  fake.fromTab = (message, tabId, url) => deliver(message, { id: 'fakeid', url, frameId: 0, tab: { id: tabId, url } });

  globalThis.chrome = {
    runtime: {
      id: 'fakeid',
      getURL: (path) => EXT + path,
      getManifest: () => ({ version: '0.0.0-test' }),
      openOptionsPage: () => fake.optionsOpened++,
      sendMessage: (message) => deliver(message, { id: 'fakeid', url: `${EXT}src/background.js` }),
      onMessage,
      onInstalled: event(),
      onStartup: event(),
    },
    storage: { local: storageArea('local', onChanged), session: storageArea('session', onChanged), onChanged },
    alarms: {
      create: async (name, info) => void (fake.alarms[name] = info),
      clear: async (name) => delete fake.alarms[name],
      onAlarm: event(),
    },
    notifications: {
      create: async (id, options) => void (fake.notifications[id] = options),
      clear: async (id) => delete fake.notifications[id],
      onClicked: event(),
    },
    action: {
      setBadgeText: async ({ text }) => void (fake.badge.text = text),
      setBadgeBackgroundColor: async () => {},
      setIcon: async ({ path }) => void (fake.icon = path),
    },
    cookies: {
      get: async ({ url, name }) => (fake.cookies[`${url}|${name}`] ? { name, value: fake.cookies[`${url}|${name}`] } : null),
    },
    offscreen: {
      hasDocument: async () => fake.offscreen,
      createDocument: async () => void (fake.offscreen = true),
    },
    windows: {
      getAll: async () => [{ id: 1, incognito: false }],
      create: async () => {
        throw new Error('测试里不该开新窗口');
      },
      remove: async () => {},
    },
    tabs: {
      async create({ url, active }) {
        const tab = { id: fake.nextTab++, url, active };
        fake.tabs.set(tab.id, tab);
        fake.opened.push(url);
        return tab;
      },
      async get(id) {
        if (!fake.tabs.has(id)) throw new Error(`No tab with id: ${id}`);
        return fake.tabs.get(id);
      },
      remove: async (id) => void fake.tabs.delete(id),
      onUpdated: event(),
    },
  };
  return fake;
}

/**
 * 假的网络。respond({url, method, form}) → {status?, url?, text?, json?}，或抛错表示连不上。
 * @returns {{calls: object[]}}
 */
export function installFakeFetch(respond) {
  const net = { calls: [], respond };
  globalThis.fetch = async (url, init = {}) => {
    const request = { url: String(url), method: init.method || 'GET', form: init.body ? [...init.body.entries()] : undefined, headers: init.headers || {}, credentials: init.credentials };
    net.calls.push(request);
    const r = net.respond(request);
    if (!r) throw new TypeError(`Failed to fetch (测试没有准备 ${request.url})`);
    const body = r.text ?? (r.json !== undefined ? JSON.stringify(r.json) : '');
    const status = r.status ?? 200;
    // 204 之类的状态不能带正文
    const response = new Response([204, 205, 304].includes(status) ? null : body, { status, headers: { 'content-type': r.json !== undefined ? 'application/json' : 'text/html; charset=utf-8' } });
    Object.defineProperty(response, 'url', { value: r.url || request.url });
    Object.defineProperty(response, 'redirected', { value: !!r.url && r.url !== request.url });
    return response;
  };
  return net;
}
