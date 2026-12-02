// DomuFrame admin UI (ingress). Modern browser features are allowed here.
// All URLs are relative to work under the Supervisor ingress prefix. Data is
// inserted with textContent only. Mutations send the CSRF header.
const REFRESH_MS = 15000;
const csrf = document.querySelector('meta[name="domuframe-csrf"]')?.getAttribute('content') ?? '';
const text = JSON.parse(document.querySelector('main')?.dataset.text ?? '{}');
const t = (key, params = {}) => (text[key] ?? key).replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);

/**
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {Array<Node | string>} [children]
 */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) node.append(child);
  return node;
}

async function post(url) {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf },
    body: '{}',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const formatTime = (iso) => (iso ? new Date(iso).toLocaleString() : t('admin.never'));

async function loadDevices() {
  const box = document.getElementById('devices');
  if (!box) return;
  const res = await fetch('api/v1/admin/devices', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    box.replaceChildren(el('p', { class: 'muted' }, [t('admin.actionFailed')]));
    return;
  }
  const { devices } = await res.json();
  if (devices.length === 0) {
    box.replaceChildren(el('p', { class: 'muted' }, [t('admin.noDevices')]));
    return;
  }
  const rows = devices.map((d) => {
    const button = el('button', { type: 'button', class: 'act danger' }, [t('admin.revoke')]);
    button.addEventListener('click', async () => {
      if (!window.confirm(t('admin.revokeConfirm'))) return;
      try {
        await post(`api/v1/admin/devices/${encodeURIComponent(d.id)}/revoke`);
      } catch {
        window.alert(t('admin.actionFailed'));
      }
      loadDevices();
    });
    return el('tr', {}, [
      el('td', {}, [d.label]), el('td', {}, [el('code', {}, [d.display])]),
      el('td', {}, [formatTime(d.createdAt)]), el('td', {}, [formatTime(d.lastSeenAt)]), el('td', {}, [button]),
    ]);
  });
  const head = el('tr', {}, [t('admin.device'), t('admin.display'), t('admin.created'), t('admin.lastSeen'), ''].map((h) => el('th', {}, [h])));
  box.replaceChildren(el('table', { class: 'grid' }, [el('thead', {}, [head]), el('tbody', {}, rows)]));
}

for (const button of document.querySelectorAll('[data-enrol]')) {
  button.addEventListener('click', async () => {
    const result = document.getElementById('enrol-result');
    if (!result) return;
    try {
      const data = await post(`api/v1/admin/displays/${encodeURIComponent(button.dataset.enrol ?? '')}/enrolment`);
      const code = `${data.code.slice(0, 4)}-${data.code.slice(4)}`;
      const time = new Date(data.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      // Base address of the display port as seen by tablets: settings value,
      // else the last value typed here, else this host with the display port.
      const main = document.querySelector('main');
      let stored = '';
      try { stored = localStorage.getItem('domuframe.displayBase') ?? ''; } catch { stored = ''; }
      const base = main?.dataset.displayBase || stored || `${location.protocol === 'https:' ? 'http:' : location.protocol}//${location.hostname}:${main?.dataset.displayPort ?? '8090'}`;
      const baseInput = /** @type {HTMLInputElement} */ (el('input', { value: base, 'aria-label': t('admin.qrBase'), spellcheck: 'false' }));
      const img = /** @type {HTMLImageElement} */ (el('img', { alt: 'QR' }));
      const link = el('a', { target: '_blank', rel: 'noopener noreferrer' });
      const render = () => {
        const target = `${baseInput.value.trim().replace(/\/+$/, '')}${data.path}?code=${data.code}`;
        img.src = `api/v1/admin/qr?data=${encodeURIComponent(target)}`;
        link.setAttribute('href', target);
        link.replaceChildren(target);
      };
      baseInput.addEventListener('change', () => {
        try { localStorage.setItem('domuframe.displayBase', baseInput.value.trim()); } catch { /* storage unavailable */ }
        render();
      });
      render();
      result.replaceChildren(el('div', { class: 'enrol-box' }, [
        img,
        el('div', {}, [
          el('strong', {}, [`${t('admin.enrolCode')} (${data.display}): `]),
          el('code', { class: 'code' }, [code]),
          el('p', {}, [t('admin.qrHint')]),
          el('p', {}, [link]),
          el('p', { class: 'muted' }, [t('admin.enrolHint', { path: `${data.path}`, time })]),
          el('label', { class: 'muted' }, [`${t('admin.qrBase')}: `, baseInput]),
        ]),
      ]));
    } catch {
      result.replaceChildren(t('admin.actionFailed'));
    }
    result.hidden = false;
  });
}

document.getElementById('entity-search')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const params = new URLSearchParams();
  for (const key of ['domain', 'q']) if (form.get(key)) params.set(key, String(form.get(key)));
  const box = document.getElementById('entities');
  if (!box) return;
  try {
    const res = await fetch(`api/v1/admin/entities?${params}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body?.error?.code ?? `HTTP ${res.status}`);
    }
    const { results, truncated } = await res.json();
    if (results.length === 0) {
      box.replaceChildren(el('p', { class: 'muted' }, [t('admin.noResults')]));
      return;
    }
    const rows = results.map((e) => el('tr', {}, [el('td', {}, [el('code', {}, [e.entity_id])]), el('td', {}, [e.name]), el('td', {}, [e.unit ?? ''])]));
    box.replaceChildren(el('table', { class: 'grid' }, [el('tbody', {}, rows)]), ...(truncated ? [el('p', { class: 'muted' }, [t('admin.truncated')])] : []));
  } catch (err) {
    box.replaceChildren(el('p', { class: 'muted' }, [`${t('admin.actionFailed')} (${err instanceof Error ? err.message : 'error'})`]));
  }
});

// Settings editor: validate, save (optimistic concurrency via hash), reload.
const editor = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('editor'));
const editorResult = document.getElementById('ed-result');
const dirtyBadge = document.getElementById('ed-dirty');
let baseHash = '';
let loadedText = '';

function showEditorResult(message, errors = [], bad = false) {
  if (!editorResult) return;
  const list = errors.length ? [el('ul', {}, errors.map((e) => el('li', {}, [el('code', {}, [e.path]), ` ${e.message}`])))] : [];
  editorResult.replaceChildren(message, ...list);
  editorResult.classList.toggle('bad', bad);
  editorResult.hidden = false;
}

async function loadEditor() {
  if (!editor) return;
  const res = await fetch('api/v1/admin/config/raw', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error(String(res.status));
  const data = await res.json();
  editor.value = data.yaml;
  loadedText = data.yaml;
  baseHash = data.hash;
  if (dirtyBadge) dirtyBadge.hidden = true;
}

async function sendEditor(method, url, body) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-DomuFrame-CSRF': csrf },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

editor?.addEventListener('input', () => {
  if (dirtyBadge) dirtyBadge.hidden = editor.value === loadedText;
});
editor?.addEventListener('keydown', (event) => {
  // Tab inserts two spaces (YAML forbids tab indentation).
  if (event.key !== 'Tab' || event.shiftKey) return;
  event.preventDefault();
  editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end');
  editor.dispatchEvent(new Event('input'));
});
window.addEventListener('beforeunload', (event) => {
  if (editor && editor.value !== loadedText) event.preventDefault();
});

document.getElementById('ed-check')?.addEventListener('click', async () => {
  if (!editor) return;
  const { data } = await sendEditor('POST', 'api/v1/admin/config/validate', { yaml: editor.value });
  if (data.ok) showEditorResult(t('admin.checkOk'));
  else showEditorResult(t(data.errors ? 'admin.invalid' : 'admin.actionFailed'), data.errors ?? [], true);
});

document.getElementById('ed-save')?.addEventListener('click', async () => {
  if (!editor) return;
  const { status, data } = await sendEditor('PUT', 'api/v1/admin/config', { yaml: editor.value, baseHash });
  if (status === 200) {
    loadedText = editor.value;
    baseHash = data.hash;
    if (dirtyBadge) dirtyBadge.hidden = true;
    showEditorResult(t('admin.saved'));
    // Reload to refresh profiles, notices and status rendered by the server.
    setTimeout(() => window.location.reload(), 800);
  } else if (status === 409) {
    showEditorResult(t('admin.conflict'), [], true);
  } else {
    showEditorResult(t(data.errors ? 'admin.invalid' : 'admin.actionFailed'), data.errors ?? [], true);
  }
});

document.getElementById('ed-reload')?.addEventListener('click', async () => {
  const { status, data } = await sendEditor('POST', 'api/v1/admin/config/reload', {});
  if (status === 200) {
    await loadEditor();
    showEditorResult(t('admin.reloaded'));
    setTimeout(() => window.location.reload(), 800);
  } else {
    showEditorResult(t(data.errors ? 'admin.invalid' : 'admin.actionFailed'), data.errors ?? [], true);
  }
});

loadEditor().catch(() => showEditorResult(t('admin.actionFailed'), [], true));

// Import: load a YAML file into the editor; saving still validates.
document.getElementById('ed-import')?.addEventListener('change', async (event) => {
  const input = /** @type {HTMLInputElement} */ (event.currentTarget);
  const file = input.files?.[0];
  if (!file || !editor) return;
  if (file.size > 256 * 1024) {
    showEditorResult(t('admin.invalid'), [{ path: '$', message: 'file exceeds 256 KiB' }], true);
    return;
  }
  editor.value = await file.text();
  editor.dispatchEvent(new Event('input'));
  input.value = '';
  showEditorResult(t('admin.imported'));
});

// Preview: the display page rendered by the admin listener, scaled to fit.
const preview = /** @type {HTMLIFrameElement | null} */ (document.getElementById('pv'));
const previewBox = document.getElementById('pv-box');
const pick = (id) => /** @type {HTMLSelectElement | null} */ (document.getElementById(id));

function layoutPreview() {
  if (!preview || !previewBox) return;
  const [w, h] = (pick('pv-size')?.value ?? '600x960').split('x').map(Number);
  const scale = Math.min(1, previewBox.clientWidth / w);
  preview.width = String(w);
  preview.height = String(h);
  preview.style.transform = `scale(${scale})`;
  previewBox.style.height = `${Math.round(h * scale)}px`;
}

function loadPreview() {
  const id = pick('pv-display')?.value;
  if (!preview || !id) return;
  const mode = pick('pv-mode')?.value;
  preview.src = `preview/${encodeURIComponent(id)}${mode ? `?mode=${mode}` : ''}`;
  layoutPreview();
}

for (const id of ['pv-display', 'pv-mode']) pick(id)?.addEventListener('change', loadPreview);
pick('pv-size')?.addEventListener('change', layoutPreview);
window.addEventListener('resize', layoutPreview);
loadPreview();

async function loadAudit() {
  const box = document.getElementById('audit');
  if (!box) return;
  const res = await fetch('api/v1/admin/audit', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) return;
  const { entries } = await res.json();
  if (entries.length === 0) {
    box.replaceChildren(el('p', { class: 'muted' }, [t('admin.noAudit')]));
    return;
  }
  const head = el('tr', {}, [t('admin.time'), t('admin.display'), t('admin.device'), t('admin.action'), t('admin.outcome')].map((h) => el('th', {}, [h])));
  const rows = entries.slice(0, 20).map((e) => el('tr', {}, [
    el('td', {}, [formatTime(e.at)]), el('td', {}, [el('code', {}, [e.display])]), el('td', {}, [el('code', {}, [e.device ?? '–'])]),
    el('td', {}, [e.desired === null ? e.action : `${e.action} → ${e.desired ? 'on' : 'off'}`]), el('td', {}, [el('code', {}, [e.outcome])]),
  ]));
  box.replaceChildren(el('table', { class: 'grid' }, [el('thead', {}, [head]), el('tbody', {}, rows)]));
}

loadAudit().catch(() => {});

async function refresh() {
  try {
    const res = await fetch('api/v1/admin/status', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return;
    const status = await res.json();
    for (const job of status.polling) {
      const row = document.querySelector(`tr[data-job="${CSS.escape(job.name)}"]`);
      if (!row) continue;
      const cells = row.querySelectorAll('td');
      cells[2].textContent = job.lastSuccessAt ?? '–';
      cells[3].textContent = job.lastError ?? '–';
      cells[4].textContent = String(job.consecutiveFailures);
    }
    const rss = document.getElementById('rss');
    if (rss) rss.textContent = `${Math.round(status.process.rssBytes / 1048576)} MiB`;
    await loadDevices();
    await loadAudit();
  } catch {
    // Keep the last rendered state; the page itself is server-rendered.
  }
}

loadDevices();
setInterval(refresh, REFRESH_MS);
