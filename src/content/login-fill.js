// 只在 Wiley、MDPI、Optica、IEEE、AIP、SciCloud 的登录网站上运行。平时什么都不做：先问后台「这个标签页是不是你为了
// 重新登录开的」，不是就立刻结束。是的话，用你保存的账号填登录表单并提交。
// 密码由后台决定给不给，一次登录只给一回（见 src/core/login-tab.js）。
(() => {
  if (window.top !== window) return;

  const ask = (step, extra) =>
    chrome.runtime.sendMessage({ type: 'litchi:renewal', step, ...extra }).catch(() => null);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const visible = (el) => !!el && !el.disabled && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const firstVisible = (root, selector) => [...root.querySelectorAll(selector)].find(visible) || null;

  // React、Vue 这类框架自己记着输入框的值：直接改 el.value 它们不知道，提交出去的还是空的。
  // 要用浏览器原生的 setter 改，再发 input 事件，和真人打字时发生的事一样。
  function type(el, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    el.focus();
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const USER_FIELD = 'input[type=email], input[autocomplete=username], input[name*=user i], input[name*=email i], input[name*=login i], input[id*=email i], input[id*=user i], input[id*=login i]';
  const isText = (el) => ['text', 'email', ''].includes((el.getAttribute('type') || '').toLowerCase());

  function userFieldFor(password) {
    const scope = password.form || document;
    const candidates = [...scope.querySelectorAll('input')].filter((el) => visible(el) && isText(el));
    const before = candidates.filter((el) => el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before.pop() || null;
  }

  function submit(field) {
    const form = field.form;
    const scope = form || document;
    const button =
      firstVisible(scope, 'button[type=submit], input[type=submit]') ||
      [...scope.querySelectorAll('button')].find((b) => visible(b) && /sign in|log ?in|continue|next|登录|继续/i.test(b.textContent));
    if (button) button.click();
    else if (form) form.requestSubmit();
  }

  // 看得见、而且写着字的错误提示
  const errorShown = () =>
    [...document.querySelectorAll('[role=alert], p.Mui-error, .alert-danger, .invalid-feedback, .error-message, .loginErrorMessage')].some(
      (el) => visible(el) && el.textContent.trim().length > 3,
    );

  async function run() {
    const hello = await ask('hello');
    if (!hello?.renewal) return;

    let userSent = false;
    let passwordSentAt = 0;
    let formSince = 0;
    const until = Date.now() + 50000;
    while (Date.now() < until) {
      if (hello.reportSignedIn && document.querySelector('a[href*="form_type=logout"]')) {
        await ask('signed-in');
        return;
      }
      const password = firstVisible(document, 'input[type=password]');
      const user = password ? userFieldFor(password) : firstVisible(document, USER_FIELD);

      if (!hello.fill) {
        // 没有可填的账号。登录表单稳稳地摆了 5 秒（不是跳转途中一闪而过），就告诉后台别等了
        if (password || user) formSince ||= Date.now();
        else formSince = 0;
        if (formSince && Date.now() - formSince > 5000) return void ask('stuck');
      } else if (password && !passwordSentAt) {
        const got = await ask('password');
        if (!got?.password) return; // 后台不给（这次登录已经给过一回）
        if (user && user.value !== got.username) type(user, got.username);
        type(password, got.password);
        await wait(400);
        submit(password);
        passwordSentAt = Date.now();
      } else if (!password && user && !userSent && isText(user)) {
        // 先填邮箱、下一步才出现密码框的登录页（Wiley）
        const got = await ask('username');
        if (!got?.username) return;
        type(user, got.username);
        await wait(400);
        submit(user);
        userSent = true;
      } else if (password && passwordSentAt && Date.now() - passwordSentAt > 6000 && errorShown()) {
        // 交了密码，页面还停在登录表单上并且显示了错误
        return void ask('rejected');
      }
      await wait(600);
    }
  }

  run();
})();
