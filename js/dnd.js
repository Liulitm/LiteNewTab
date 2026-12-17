// 拖拽排序：指针按下移动超过 6px 才开始拖，避免误触点击

let drag = null;
let suppressClickUntil = 0;
let dropHandler = null;

export function setDropHandler(fn) {
  dropHandler = fn;
}

export function isDragging() {
  return !!(drag && drag.active);
}

export function bindDrag(el, item) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    if (e.target.closest('button, input, a')) return;
    drag = { item, el, x0: e.clientX, y0: e.clientY, active: false, ghost: null, marker: null, target: null };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
}

function begin() {
  drag.active = true;
  const r = drag.el.getBoundingClientRect();
  const ghost = drag.el.cloneNode(true);
  ghost.classList.add('drag-ghost');
  // 副本会被挂到 body 下面，脱离 .dock 的样式上下文：Dock 里图标是 52px、不显示文字，
  // 到了 body 下会按宫格的 64px 算，而副本高度又锁死在原来的 52px，图标就被压扁一半。
  // 这里标一下来源，样式表里按 .drag-ghost.in-dock 还原 Dock 的尺寸规则
  if (drag.el.closest('.dock')) ghost.classList.add('in-dock');
  ghost.style.cssText =
    `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;` +
    'margin:0;pointer-events:none;z-index:999;opacity:.92;transform:scale(1.08);';
  document.body.appendChild(ghost);
  drag.ghost = ghost;
  drag.el.classList.add('dragging');
  document.body.classList.add('is-dragging');
}

function clearMarks(marker) {
  if (marker) marker.remove();
  document.querySelectorAll('.site.drop-into').forEach((n) => n.classList.remove('drop-into'));
}

function insertionPoint(container, x, y, excludeEl) {
  const kids = [...container.querySelectorAll(':scope > .site')].filter((k) => k !== excludeEl);
  for (let i = 0; i < kids.length; i++) {
    const r = kids[i].getBoundingClientRect();
    if (y < r.top) return { before: kids[i], index: i };
    if (y <= r.bottom && x < r.left + r.width / 2) return { before: kids[i], index: i };
  }
  return { before: null, index: kids.length };
}

function destOf(container) {
  if (container.classList.contains('dock')) return 'dock';
  if (container.dataset.folderId) return 'folder';
  return 'grid';
}

function inside(r, x, y) {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

// 找出指针下的落点容器和被指着的图标。
// 文件夹面板开着的时候它铺满全屏，盖在主宫格和 Dock 上面，只用 elementFromPoint 就只能点到面板自己，
// 文件夹里的图标就拖不出来。所以这里取指针下的整叠元素：
// 指针在文件夹框里只认文件夹自己的宫格（排序行为不变），出了框才认底下的主宫格和 Dock。
function locate(x, y) {
  const stack = document.elementsFromPoint(x, y);
  const panel = document.getElementById('folder-panel');
  const box = panel && !panel.hidden ? document.getElementById('folder-box') : null;
  const inBox = !!box && inside(box.getBoundingClientRect(), x, y);

  let container = null;
  for (const el of stack) {
    if (!el.classList.contains('grid') && !el.classList.contains('dock')) continue;
    if (inBox && !box.contains(el)) continue;
    container = el;
    break;
  }

  let over = null;
  if (container) {
    for (const el of stack) {
      if (el.classList.contains('site') && container.contains(el)) {
        over = el;
        break;
      }
    }
  }

  // 指针出了文件夹框就把面板调淡，好看清底下的宫格和 Dock
  document.body.classList.toggle('drag-outside-folder', !!box && !inBox);
  return { container, over };
}

function updateTarget(x, y) {
  clearMarks(drag.marker);
  drag.marker = null;
  drag.target = null;
  const { container, over } = locate(x, y);
  if (!container) return;

  const dest = destOf(container);

  // 拖到文件夹上：放进文件夹（只有落在图标中间区域才算，避免和排序冲突）
  if (over && over !== drag.el && over.dataset.type === 'folder' && dest === 'grid') {
    const r = over.getBoundingClientRect();
    const inX = x > r.left + r.width * 0.15 && x < r.right - r.width * 0.15;
    const inY = y > r.top + r.height * 0.15 && y < r.bottom - r.height * 0.15;
    if (inX && inY) {
      over.classList.add('drop-into');
      drag.target = { dest: 'grid', intoFolderId: over.dataset.id, beforeId: null, folderId: null };
      return;
    }
  }

  const { before } = insertionPoint(container, x, y, drag.el);
  const marker = document.createElement('div');
  marker.className = 'drop-marker';
  if (before) container.insertBefore(marker, before);
  else container.appendChild(marker);
  drag.marker = marker;
  drag.target = {
    dest,
    intoFolderId: null,
    beforeId: before ? before.dataset.id : null,
    folderId: container.dataset.folderId || null,
  };
}

function onMove(e) {
  if (!drag) return;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
    begin();
  }
  drag.ghost.style.transform =
    `translate(${e.clientX - drag.x0}px, ${e.clientY - drag.y0}px) scale(1.08)`;
  updateTarget(e.clientX, e.clientY);
}

function onUp() {
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onUp);
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.active) return;

  suppressClickUntil = Date.now() + 260;
  if (d.ghost) d.ghost.remove();
  d.el.classList.remove('dragging');
  document.body.classList.remove('is-dragging');
  document.body.classList.remove('drag-outside-folder');
  clearMarks(d.marker);

  if (d.target && dropHandler) dropHandler({ item: d.item, ...d.target });
}

document.addEventListener(
  'click',
  (e) => {
    if (Date.now() < suppressClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  },
  true
);
