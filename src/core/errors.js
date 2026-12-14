// 查询失败的几种情况。kind 决定界面怎么提示、多久以后重试（见 policy.js）。
//   signed-out  登录失效，后台也续不上
//   rejected    用保存的账号登录被拒，不再自动重试，等你改密码
//   blocked     被网站的防火墙或人机验证拦下
//   network     超时、连不上、服务器 5xx：对方或网络的问题，很快重试
//   changed     页面或接口和预想的不一样，多半是网站改版

export class ProviderError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    Object.assign(this, extra);
  }
}

export const signedOut = (message = '登录已失效', extra) => new ProviderError('signed-out', message, extra);
export const rejected = (message = '账号或密码可能不对') => new ProviderError('rejected', message);
export const blocked = (message = '请求被网站拦截') => new ProviderError('blocked', message);
export const network = (message, extra) => new ProviderError('network', message, extra);
export const changed = (message) => new ProviderError('changed', message);
