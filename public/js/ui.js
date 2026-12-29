// Safe DOM helpers — eliminates DOM XSS by avoiding raw HTML interpolation.

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'className') node.className = String(v);
    else if (k === 'textContent') node.textContent = String(v);
    else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clearNode(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

export function formatInr(amount) {
  return '₹' + Number(amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function formatCount(n) {
  return Number(n || 0).toLocaleString('en-IN');
}

export function isStrictIsoDate(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());
}

export function formatDisplayDate(isoStr) {
  if (!isStrictIsoDate(isoStr)) return 'Today';
  const [y, m, d] = isoStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function statusBadge(status) {
  const s = String(status || 'Pending');
  const up = s.toUpperCase();
  let cls = 'badge-warn';
  if (up.includes('DONE') || up.includes('RESOLVED') || up.includes('VERIFIED')) cls = 'badge-success';
  else if (up.includes('EXCEPTION') || up.includes('RETURN')) cls = 'badge-danger';
  return el('span', { className: `badge ${cls}`, textContent: s });
}

export function showToast(message, type = 'info', durationMs = 3800) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const node = el('div', { className: `toast ${type}`, textContent: message });
  stack.appendChild(node);
  setTimeout(() => {
    node.remove();
  }, durationMs);
}

let confirmResolver = null;

export function setupConfirmDialog() {
  const dialog = document.getElementById('confirmDialog');
  const close = (val) => {
    if (dialog.open) dialog.close();
    if (confirmResolver) {
      const fn = confirmResolver;
      confirmResolver = null;
      fn(val);
    }
  };
  document.getElementById('confirmDialogOk')?.addEventListener('click', () => close(true));
  document.getElementById('confirmDialogCancel')?.addEventListener('click', () => close(false));
  document.getElementById('confirmDialogClose')?.addEventListener('click', () => close(false));
  dialog?.addEventListener('cancel', (e) => {
    e.preventDefault();
    close(false);
  });
}

export function confirmAction(title, message, okLabel = 'Confirm') {
  const dialog = document.getElementById('confirmDialog');
  document.getElementById('confirmDialogTitle').textContent = title;
  document.getElementById('confirmDialogMessage').textContent = message;
  document.getElementById('confirmDialogOk').textContent = okLabel;
  return new Promise((resolve) => {
    confirmResolver = resolve;
    dialog.showModal();
  });
}
