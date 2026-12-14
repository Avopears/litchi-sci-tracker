// 拖动排序，两处在用：
//   平台卡片（cardDrag）：按住卡片顶上那一条（标志、状态那一行）拖，两列之间也能拖。
//     页面结构：container 里是两个 .col，每个 .col 里是一串带 data-id 的 .provider 卡片。
//   常用作者信息（rowDrag）：按住一行拖，上下换位置。
//     页面结构：container 里直接是一串带 data-id 的 .person 行。
// 被拖的那个跟着鼠标走，原地留一个虚线框表示松手后落在哪；别的让位时滑过去，不是跳过去。
// 这里只管拖的过程，落在第几列第几个交给调用者去存。

const CONTROLS = 'button, a, input, label, select, textarea';
/** item：被拖的东西；handle：按住哪里能拖；controls：按在这些上面是点它们，不是拖；columns：一列一列的容器，没有就是 container 自己。 */
const CARDS = { item: '.provider', handle: '.provider > .head', controls: CONTROLS, columns: ':scope > .col' };
// 行里的小格（.copy）不算在 controls 里：点一下是复制，按住拖是排序
const ROWS = { item: '.person', handle: '.person', controls: '.icon-btn:not(.grip), a, input', columns: null };
const START = 6; // 按下后移动超过这么多像素才算拖，免得点一下也被当成拖
const EDGE = 70; // 鼠标离窗口上下边这么近时，页面自己滚
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 改一下页面（change 里挪卡片），位置变了的那些滑过去，不是跳过去。
 * 正滑到一半时再调用也行：从眼下看到的位置接着滑。
 */
export function glide(nodes, change) {
  const from = new Map(nodes.map((node) => [node, node.getBoundingClientRect()]));
  for (const node of nodes) Object.assign(node.style, { transition: 'none', transform: '' });
  change();
  if (calm()) return;
  const moved = [];
  for (const node of nodes) {
    const now = node.getBoundingClientRect();
    const was = from.get(node);
    if (Math.abs(was.left - now.left) < 1 && Math.abs(was.top - now.top) < 1) continue;
    node.style.transform = `translate(${was.left - now.left}px, ${was.top - now.top}px)`;
    moved.push(node);
  }
  void document.documentElement.offsetHeight; // 让浏览器先按「旧位置」画一帧，再过渡到新位置
  for (const node of moved) Object.assign(node.style, { transition: 'transform 0.16s ease', transform: '' });
}

/**
 * 拖过之后的那一下松手，浏览器可能还会算成一次点击（按住的和松开的是同一个小格时）：吃掉它，免得拖完顺手复制了。
 * 只管紧跟着的这一下：下次再按下鼠标，或者松手之后，就不拦了。
 */
function swallowClick() {
  const stop = (event) => {
    event.stopPropagation();
    event.preventDefault();
    off();
  };
  const off = () => {
    removeEventListener('click', stop, true);
    removeEventListener('pointerdown', off, true);
    removeEventListener('pointerup', later, true);
  };
  const later = () => setTimeout(off, 0);
  addEventListener('click', stop, true);
  addEventListener('pointerdown', off, true);
  addEventListener('pointerup', later, true);
}

/**
 * onDrop(id, side, index)：换了位置。side 是第几列，index 是它在那一列里排第几。
 * onNudge(id, key)：把手上按了方向键。
 * onState(active)：开始拖、拖完（包括取消）。拖的时候调用者不要重画。
 * 换了位置时先 onDrop 再 onState(false)：调用者重画之前已经知道新的排法，不会闪回原处。
 */
function sortDrag(container, { item, handle, controls, columns: columnSelector }, { onDrop, onNudge, onState }) {
  let drag = null;

  const columns = () => (columnSelector ? [...container.querySelectorAll(columnSelector)] : [container]);
  const others = (col) => [...col.children].filter((node) => node !== drag.card && node !== drag.slot && node.matches(item));
  const spot = () => {
    const col = drag.slot.parentElement;
    return { side: columns().indexOf(col), index: [...col.children].filter((node) => node !== drag.card && (node === drag.slot || node.matches(item))).indexOf(drag.slot) };
  };

  /** 鼠标现在指着哪一列。并排时看左右，窄屏上下叠着时看上下。 */
  function columnAt(x, y) {
    const cols = columns();
    if (cols.length < 2) return cols[0];
    const [a, b] = cols.map((col) => col.getBoundingClientRect());
    if (b.left >= a.right - 1) return x < (a.right + b.left) / 2 ? cols[0] : cols[1];
    return y < b.top ? cols[0] : cols[1];
  }

  function follow(x, y) {
    drag.card.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px)`;
    const col = columnAt(x, y);
    if (!col) return;
    const before = others(col).find((card) => {
      const rect = card.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    // 虚线框已经在这个位置时不用动（被拖的卡片还留在原处，不算数）
    const rest = [...col.children].filter((node) => node !== drag.card);
    if (drag.slot.parentElement === col && rest[rest.indexOf(drag.slot) + 1] === before) return;
    // 把虚线框挪过去，被挤开的卡片滑过去
    glide(columns().flatMap(others), () => col.insertBefore(drag.slot, before || null));
  }

  function begin() {
    const { card } = drag;
    const rect = card.getBoundingClientRect();
    const slot = document.createElement('div');
    slot.className = 'drop-slot';
    slot.style.height = `${rect.height}px`;
    card.before(slot);
    drag.slot = slot;
    container.classList.add('sorting');
    document.documentElement.classList.add('dragging-card');
    getSelection()?.removeAllRanges();
    swallowClick();
    // 另一列原来是空的话，这时才显示出来，列会变窄：卡片跟着用新的宽度
    const width = slot.getBoundingClientRect().width || rect.width;
    drag.dx = (drag.x - rect.left) * (width / rect.width);
    drag.dy = drag.y - rect.top;
    Object.assign(card.style, { width: `${width}px`, transition: 'none' });
    card.classList.add('dragging');
    // 变窄后卡片可能高了一点：虚线框跟着，松手时下面的卡片才不会再跳一下
    slot.style.height = `${card.getBoundingClientRect().height || rect.height}px`;
    drag.from = spot();
    drag.active = true;
    onState?.(true);
    drag.frame = requestAnimationFrame(autoScroll);
  }

  /** 拖到窗口上下边时页面自己滚，离边越近滚得越快。 */
  function autoScroll() {
    if (!drag?.active || drag.settling) return;
    const { lastX: x, lastY: y } = drag;
    const speed = y < EDGE ? -(EDGE - y) : y > innerHeight - EDGE ? y - (innerHeight - EDGE) : 0;
    if (speed) {
      const page = document.scrollingElement;
      const top = page.scrollTop;
      page.scrollTop = top + Math.max(-24, Math.min(24, speed / 3));
      if (page.scrollTop !== top) follow(x, y);
    }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function finish(dropped) {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', cancel);
    removeEventListener('keydown', key, true);
    removeEventListener('blur', leave);
    removeEventListener('scroll', scrolled, true);
    cancelAnimationFrame(drag.frame);
    if (!drag.active) return void (drag = null);
    const { card, slot, from } = drag;
    const to = dropped ? spot() : from;
    const done = () => {
      if (dropped) slot.replaceWith(card);
      else slot.remove();
      card.classList.remove('dragging');
      for (const node of [card, ...columns().flatMap((col) => [...col.children])]) Object.assign(node.style, { transition: '', transform: '', width: '' });
      container.classList.remove('sorting');
      document.documentElement.classList.remove('dragging-card');
      drag = null;
      if (dropped && (to.side !== from.side || to.index !== from.index)) onDrop?.(card.dataset.id, to.side, to.index);
      onState?.(false);
    };
    if (!dropped || calm()) return done();
    // 松手：卡片滑进虚线框，再落定
    drag.settling = true;
    const rect = slot.getBoundingClientRect();
    Object.assign(card.style, { transition: 'transform 0.14s ease', transform: `translate(${rect.left}px, ${rect.top}px)` });
    setTimeout(done, 150);
  }

  function move(event) {
    if (event.pointerId !== drag.pointer || drag.settling) return;
    // 鼠标键是在窗口外面松开的，松手那一下没收到：算取消，不能让卡片粘在鼠标上
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) return finish(false);
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < START) return;
      if (!drag.card.isConnected) return finish(false); // 还没拖起来，页面先重画了：这张卡片已经不在了
      begin();
    }
    event.preventDefault();
    follow(event.clientX, event.clientY);
  }
  const up = (event) => event.pointerId === drag.pointer && !drag.settling && finish(true);
  const cancel = (event) => event.pointerId === drag.pointer && !drag.settling && finish(false);
  function key(event) {
    if (event.key !== 'Escape' || !drag.active || drag.settling) return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  }
  /** 拖到一半切到别的窗口去了。 */
  const leave = () => !drag.settling && finish(false);
  /** 拖着的时候用滚轮滚页面：卡片还在鼠标下面，虚线框要重新找位置。 */
  const scrolled = () => drag.active && !drag.settling && follow(drag.lastX, drag.lastY);

  container.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0 || container.classList.contains('single')) return; // 只有一个时没什么可排的
    const head = event.target.closest?.(handle);
    if (!head || !container.contains(head)) return;
    const grip = event.target.closest('.grip');
    // 按钮、开关、链接照常用；触屏上要留着滚页面，只有把手能拖
    if (!grip && (event.target.closest(controls) || event.pointerType !== 'mouse')) return;
    drag = { card: head.closest(item), pointer: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, active: false };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', key, true);
    addEventListener('blur', leave);
    addEventListener('scroll', scrolled, { capture: true, passive: true });
  });
  // 按住的地方正好有选中的文字时，浏览器会当成拖文字，把我们的拖动打断
  container.addEventListener('dragstart', (event) => drag && event.preventDefault());

  container.addEventListener('keydown', (event) => {
    if (!event.target.matches?.('.grip') || !event.key.startsWith('Arrow') || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    onNudge?.(event.target.closest(item).dataset.id, event.key);
  });
}

export const cardDrag = (container, handlers) => sortDrag(container, CARDS, handlers);
/** 一串行上下排序。onDrop(id, 0, index)：index 是它在这一串里排第几。 */
export const rowDrag = (container, handlers) => sortDrag(container, ROWS, handlers);
