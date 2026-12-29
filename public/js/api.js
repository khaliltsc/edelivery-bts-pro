import { state } from './state.js';

let onUnauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedHandler = fn;
}

export async function apiRequest(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = Object.assign({}, options.headers || {});
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && state.csrfToken) {
    headers['X-CSRF-Token'] = state.csrfToken;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 25000);
  try {
    const resp = await fetch(url, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });

    if (options.expectBlob) {
      if (!resp.ok) {
        let errMsg = `Export failed (${resp.status})`;
        try {
          const j = await resp.json();
          errMsg = j.error || errMsg;
        } catch { /* non-JSON error */ }
        if (resp.status === 401 && onUnauthorizedHandler) onUnauthorizedHandler();
        return { success: false, error: errMsg, status: resp.status };
      }
      const blob = await resp.blob();
      const disp = resp.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      return { success: true, blob, fileName: match ? match[1] : 'export.xlsx' };
    }

    const data = await resp.json().catch(() => ({
      success: false,
      error: `Invalid server response (HTTP ${resp.status}).`
    }));

    if (resp.status === 401 && !options.skipAuthRedirect && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
    return { ...data, status: resp.status };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { success: false, error: 'Request timed out. Please check connectivity.' };
    }
    return { success: false, error: 'Network error. Server is unreachable.' };
  } finally {
    clearTimeout(timer);
  }
}
