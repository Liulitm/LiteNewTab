// 打开链接的小工具

import { store } from './store.js';

export function normalizeUrl(input) {
  let v = String(input || '').trim();
  if (!v) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v;
  return v;
}

export function openUrl(url) {
  if (!url) return;
  if (store.state && store.state.settings.openInNewTab) {
    window.open(url, '_blank', 'noopener');
  } else {
    window.location.href = url;
  }
}
