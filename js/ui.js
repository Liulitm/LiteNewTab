// 提示条、对话框、右键菜单

const $ = (id) => document.getElementById(id);

let toastTimer = null;

export function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, ms);
}

export function btn(label, cls = 'btn') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = label;
  return b;
}

export function fieldEl(labelText, control) {
  const f = document.createElement('div');
  f.className = 'field';
  const s = document.createElement('span');
  s.textContent = labelText;
  f.append(s, control);
  return f;
}

export function textInput(placeholder, value = '') {
  const i = document.createElement('input');
  i.type = 'text';
  i.placeholder = placeholder;
  i.value = value;
  return i;
}

// ---------- 对话框 ----------
let modalCloser = null;

export function isModalOpen() {
  return !$('modal').hidden;
}

export function showModal(fill) {
  const modal = $('modal');
  const box = $('modal-box');
  box.textContent = '';
  const close = () => {
    modal.hidden = true;
    modalCloser = null;
  };
  modalCloser = close;
  fill(box, close);
  modal.hidden = false;
  const first = box.querySelector('input[type="text"]');
  if (first) first.focus();
  return close;
}

export function closeModal() {
  if (modalCloser) modalCloser();
}

export function confirmDialog({ title, note, ok = '确定', danger = false }) {
  return new Promise((resolve) => {
    showModal((box, close) => {
      const h = document.createElement('h3');
      h.textContent = title;
      box.appendChild(h);
      if (note) {
        const p = document.createElement('p');
        p.className = 'modal-note';
        p.textContent = note;
        box.appendChild(p);
      }
      const actions = document.createElement('div');
      actions.className = 'modal-actions';
      const cancel = btn('取消');
      cancel.addEventListener('click', () => {
        close();
        resolve(false);
      });
      const okBtn = btn(ok, danger ? 'btn danger' : 'btn primary');
      okBtn.addEventListener('click', () => {
        close();
        resolve(true);
      });
      actions.append(cancel, okBtn);
      box.appendChild(actions);
    });
  });
}

// ---------- 右键菜单 ----------
export function showCtxMenu(x, y, items) {
  const menu = $('ctxmenu');
  menu.textContent = '';
  for (const it of items) {
    if (it === 'sep') {
      menu.appendChild(document.createElement('hr'));
      continue;
    }
    const b = btn(it.label, it.danger ? 'danger' : '');
    b.addEventListener('click', () => {
      hideCtxMenu();
      it.onClick();
    });
    menu.appendChild(b);
  }
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - r.width - 8);
  const top = Math.min(y, window.innerHeight - r.height - 8);
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = Math.max(8, top) + 'px';
}

export function hideCtxMenu() {
  $('ctxmenu').hidden = true;
}

export function initUi() {
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.target.closest('#ctxmenu')) hideCtxMenu();
    },
    true
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideCtxMenu();
      closeModal();
    }
  });

  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  $('modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal();
  });
}
