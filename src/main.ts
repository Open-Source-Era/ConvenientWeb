import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { BrowserInfo, Config } from './types';
import { defaultConfig, normalizeConfig } from './types';
import { resolveGroup, validateUrl } from './groups';
import './styles.css';

const app = document.getElementById('app')!;

let config: Config = defaultConfig();
let browsers: BrowserInfo[] = [];
let defaultBrowser: BrowserInfo | null = null;
let selectedGroup: string | null = null;
let toastTimer: number | undefined;

function toast(msg: string, isError = false) {
  const el = document.getElementById('toast');
  if (!el) {
    console.warn('[toast]', msg);
    return;
  }
  el.textContent = msg;
  el.className = isError ? 'toast show error' : 'toast show';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.className = 'toast'), 2600);
}

async function save() {
  await invoke('write_config', { content: JSON.stringify(config, null, 2) });
}

async function syncSettings() {
  try {
    await invoke('register_hotkey', { shortcut: config.hotkey });
  } catch (e) {
    toast(String(e), true);
  }
  try {
    await invoke('set_autostart', { enabled: config.autostart });
  } catch (e) {
    toast(String(e), true);
  }
}

function browserLabel(): string {
  if (!config.preferredBrowser) {
    return defaultBrowser ? `系统默认（${defaultBrowser.name}）` : '系统默认';
  }
  const found = browsers.find((b) => b.path === config.preferredBrowser);
  return found ? found.name : config.preferredBrowser;
}

function render() {
  const groupNames = Object.keys(config.groups);
  if (!selectedGroup || !config.groups[selectedGroup]) {
    selectedGroup = groupNames[0] ?? null;
  }

  const active = selectedGroup ? resolveGroup(config, selectedGroup) : null;

  app.innerHTML = `
    <div class="header">
      <div class="brand">
        <span class="logo">CW</span>
        <div>
          <div class="title">ConvenientWeb</div>
          <div class="subtitle">一键打开固定网页</div>
        </div>
      </div>
      <div class="corner-meta">
        <div class="corner-badge" title="开源拾光录">
          <span class="corner-badge-dot"></span>开源拾光录
        </div>
        <div class="corner-qq" data-copy-qq title="点击复制 QQ 反馈群号">QQ反馈群：1141432976</div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">分组 <span class="hint">点击分组名一键打开</span></div>
      <div class="group-list">
        ${groupNames.map((name) => {
          const r = resolveGroup(config, name);
          const cnt = r.error ? '!' : r.urls.length;
          return `<div class="group-row ${name === selectedGroup ? 'active' : ''}" data-group="${esc(name)}">
            <button class="group-open" data-open="${esc(name)}" title="打开这一组">
              <span class="play">▶</span><span class="gname">${esc(name)}</span>
              <span class="count ${r.error ? 'err' : ''}">${cnt}</span>
            </button>
            <button class="mini-btn" data-select="${esc(name)}" title="编辑组内差异">编辑</button>
          </div>`;
        }).join('')}
      </div>
      <div class="add-row">
        <input id="new-group" type="text" placeholder="新分组名" />
        <button class="primary" id="btn-add-group">新建分组</button>
      </div>
    </div>

    ${selectedGroup ? renderGroupEditor(selectedGroup, active) : ''}

    <div class="section">
      <div class="section-title">网址库 <span class="hint">网址只维护一份，分组只引用</span></div>
      <div class="url-list">
        ${Object.entries(config.urls).map(([id, url]) => `
          <div class="url-row">
            <span class="url-id">${esc(id)}</span>
            <span class="url-text" title="${esc(url)}">${esc(url)}</span>
            <button class="mini-btn danger" data-delurl="${esc(id)}" title="删除">×</button>
          </div>`).join('')}
      </div>
      <div class="add-row">
        <input id="new-url" type="text" placeholder="https://example.com" />
        <button class="primary" id="btn-add-url">添加网址</button>
      </div>
    </div>

    <div class="section">
      <div class="section-title">设置</div>
      <div class="setting-row">
        <label>打开用浏览器</label>
        <select id="sel-browser">
          <option value="">系统默认（${esc(defaultBrowser?.name ?? '未检测到')}）</option>
          ${browsers.map((b) => `<option value="${esc(b.path)}" ${config.preferredBrowser === b.path ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
        </select>
      </div>
      <div class="setting-row">
        <label>呼出快捷键</label>
        <input id="inp-hotkey" type="text" value="${esc(config.hotkey)}" placeholder="Ctrl+Alt+W" />
      </div>
      <div class="setting-row">
        <label>开机自启</label>
        <input id="chk-autostart" type="checkbox" ${config.autostart ? 'checked' : ''} />
      </div>
      <div class="setting-row">
        <label>开机自动打开分组</label>
        <select id="sel-openstart">
          <option value="">不自动打开</option>
          ${groupNames.map((n) => `<option value="${esc(n)}" ${config.openOnStart === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}
        </select>
      </div>
      <div class="setting-row">
        <label>QQ 反馈群</label>
        <div class="qq-group">
          <span class="qq-num">1141432976</span>
          <button class="mini-btn" id="btn-copy-qq" title="复制群号">复制</button>
        </div>
      </div>
      <div class="setting-row actions">
        <button class="ghost" id="btn-quit">退出程序</button>
      </div>
    </div>

    <div id="toast" class="toast"></div>
  `;
  bind();
}

function renderGroupEditor(name: string, result: ReturnType<typeof resolveGroup> | null): string {
  const def = config.groups[name];
  const resolved = result ?? { ids: [], urls: [], error: null };
  const groupNames = Object.keys(config.groups).filter((g) => g !== name);
  const urlIds = Object.keys(config.urls);
  return `
    <div class="section editor">
      <div class="section-title">编辑分组「${esc(name)}」</div>
      ${resolved.error ? `<div class="error-box">${esc(resolved.error)}</div>` : ''}
      <div class="setting-row">
        <label>继承(=)</label>
        <select id="edit-base">
          <option value="">无（独立组）</option>
          ${groupNames.map((g) => `<option value="${esc(g)}" ${def.base === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
        </select>
      </div>
      <div class="diff-row">
        <span class="diff-label">增加(+)</span>
        <div class="chips">${def.add.map((id) => `<span class="chip plus">${esc(id)} <button data-rmadd="${esc(id)}">×</button></span>`).join('') || '<span class="muted">无</span>'}</div>
        <select id="edit-add"><option value="">+ 添加网址</option>${urlIds.map((id) => `<option value="${esc(id)}">${esc(id)} · ${esc(config.urls[id])}</option>`).join('')}</select>
      </div>
      <div class="diff-row">
        <span class="diff-label">排除(-)</span>
        <div class="chips">${def.remove.map((id) => `<span class="chip minus">${esc(id)} <button data-rmremove="${esc(id)}">×</button></span>`).join('') || '<span class="muted">无</span>'}</div>
        <select id="edit-remove"><option value="">+ 排除网址</option>${urlIds.map((id) => `<option value="${esc(id)}">${esc(id)} · ${esc(config.urls[id])}</option>`).join('')}</select>
      </div>
      <div class="preview">展开结果 (${resolved.ids.length})：${resolved.ids.map((id) => `<code>${esc(id)}</code>`).join(' ') || '<span class="muted">空</span>'}</div>
      <div class="editor-actions">
        <button class="ghost" id="btn-rename-group">重命名</button>
        <button class="ghost danger" id="btn-del-group">删除分组</button>
      </div>
    </div>
  `;
}

function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function bind() {
  const q = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

  q('btn-quit')?.addEventListener('click', () => invoke('quit_app'));
  const copyQQ = async () => {
    try {
      await navigator.clipboard.writeText('1141432976');
      toast('已复制群号 1141432976');
    } catch {
      toast('群号：1141432976');
    }
  };
  q('btn-copy-qq')?.addEventListener('click', copyQQ);
  app.querySelectorAll<HTMLElement>('[data-copy-qq]').forEach((el) => {
    el.addEventListener('click', copyQQ);
  });
  // ESC 隐藏到托盘（替代原「隐藏到托盘」按钮）
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') getCurrentWindow().hide();
  });

  const addGroup = async () => {
    const input = q<HTMLInputElement>('new-group')!;
    const name = input.value.trim();
    if (!name) return toast('请输入分组名', true);
    if (config.groups[name]) return toast('分组名已存在', true);
    config.groups[name] = { base: null, add: [], remove: [] };
    selectedGroup = name;
    await save();
    render();
    toast(`已新建分组「${name}」`);
  };
  q('btn-add-group')?.addEventListener('click', addGroup);
  q<HTMLInputElement>('new-group')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addGroup();
  });

  app.querySelectorAll<HTMLElement>('[data-open]').forEach((el) => {
    el.addEventListener('click', async () => {
      const name = el.dataset.open!;
      const r = resolveGroup(config, name);
      if (r.error) return toast(r.error, true);
      if (!r.urls.length) return toast('这一组没有网址', true);
      try {
        await invoke('open_urls', { browser: config.preferredBrowser, urls: r.urls });
        toast(`已打开「${name}」的 ${r.urls.length} 个网页`);
      } catch (e) {
        toast(String(e), true);
      }
    });
  });

  app.querySelectorAll<HTMLElement>('[data-select]').forEach((el) => {
    el.addEventListener('click', () => {
      selectedGroup = el.dataset.select!;
      render();
    });
  });

  q('btn-add-url')?.addEventListener('click', async () => {
    const input = q<HTMLInputElement>('new-url')!;
    const url = input.value.trim();
    const err = validateUrl(url);
    if (err) return toast(err, true);
    // 生成简短唯一 id
    let id = '';
    for (let i = 0; i < 1000; i++) {
      const c = String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
      if (!config.urls[c]) { id = c; break; }
    }
    if (!id) return toast('网址库已满', true);
    config.urls[id] = url;
    await save();
    render();
    toast(`已添加 ${id}`);
  });

  app.querySelectorAll<HTMLElement>('[data-delurl]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.dataset.delurl!;
      delete config.urls[id];
      for (const g of Object.values(config.groups)) {
        g.add = g.add.filter((x) => x !== id);
        g.remove = g.remove.filter((x) => x !== id);
      }
      await save();
      render();
    });
  });

  q<HTMLSelectElement>('edit-base')?.addEventListener('change', async (e) => {
    const g = config.groups[selectedGroup!];
    g.base = (e.target as HTMLSelectElement).value || null;
    await save(); render();
  });
  q<HTMLSelectElement>('edit-add')?.addEventListener('change', async (e) => {
    const id = (e.target as HTMLSelectElement).value;
    if (!id) return;
    const g = config.groups[selectedGroup!];
    g.remove = g.remove.filter((x) => x !== id);
    if (!g.add.includes(id)) g.add.push(id);
    await save(); render();
  });
  q<HTMLSelectElement>('edit-remove')?.addEventListener('change', async (e) => {
    const id = (e.target as HTMLSelectElement).value;
    if (!id) return;
    const g = config.groups[selectedGroup!];
    g.add = g.add.filter((x) => x !== id);
    if (!g.remove.includes(id)) g.remove.push(id);
    await save(); render();
  });
  app.querySelectorAll<HTMLElement>('[data-rmadd]').forEach((el) => {
    el.addEventListener('click', async () => {
      const g = config.groups[selectedGroup!];
      g.add = g.add.filter((x) => x !== el.dataset.rmadd);
      await save(); render();
    });
  });
  app.querySelectorAll<HTMLElement>('[data-rmremove]').forEach((el) => {
    el.addEventListener('click', async () => {
      const g = config.groups[selectedGroup!];
      g.remove = g.remove.filter((x) => x !== el.dataset.rmremove);
      await save(); render();
    });
  });

  q('btn-del-group')?.addEventListener('click', async () => {
    const name = selectedGroup!;
    if (!confirm(`删除分组「${name}」？`)) return;
    delete config.groups[name];
    // 清理其他组对该组的继承
    for (const g of Object.values(config.groups)) {
      if (g.base === name) g.base = null;
    }
    if (config.openOnStart === name) config.openOnStart = null;
    selectedGroup = null;
    await save(); render();
  });

  q('btn-rename-group')?.addEventListener('click', async () => {
    const old = selectedGroup!;
    const next = prompt('新的分组名', old)?.trim();
    if (!next || next === old) return;
    if (config.groups[next]) return toast('分组名已存在', true);
    const def = config.groups[old];
    delete config.groups[old];
    config.groups[next] = def;
    for (const g of Object.values(config.groups)) {
      if (g.base === old) g.base = next;
    }
    if (config.openOnStart === old) config.openOnStart = next;
    selectedGroup = next;
    await save(); render();
  });

  q<HTMLSelectElement>('sel-browser')?.addEventListener('change', async (e) => {
    config.preferredBrowser = (e.target as HTMLSelectElement).value || null;
    await save(); render();
    toast(`打开用：${browserLabel()}`);
  });
  q<HTMLInputElement>('inp-hotkey')?.addEventListener('change', async (e) => {
    config.hotkey = (e.target as HTMLInputElement).value.trim() || 'Ctrl+Alt+W';
    await save();
    try {
      await invoke('register_hotkey', { shortcut: config.hotkey });
      toast(`快捷键已设为 ${config.hotkey}`);
    } catch (err) {
      toast(String(err), true);
    }
  });
  q<HTMLInputElement>('chk-autostart')?.addEventListener('change', async (e) => {
    config.autostart = (e.target as HTMLInputElement).checked;
    await save();
    try {
      await invoke('set_autostart', { enabled: config.autostart });
    } catch (err) {
      toast(String(err), true);
    }
  });
  q<HTMLSelectElement>('sel-openstart')?.addEventListener('change', async (e) => {
    config.openOnStart = (e.target as HTMLSelectElement).value || null;
    await save();
  });
}

async function init() {
  try {
    const raw = await invoke<string | null>('read_config');
    config = normalizeConfig(raw ? JSON.parse(raw) : null);
    browsers = await invoke<BrowserInfo[]>('list_browsers');
    defaultBrowser = await invoke<BrowserInfo>('get_default_browser');
    if (!raw) await save();
    render();
    await syncSettings();
    await getCurrentWindow().setTitle('ConvenientWeb · 就绪').catch(() => {});
    // 开机自动打开指定分组
    if (config.openOnStart && config.groups[config.openOnStart]) {
      const r = resolveGroup(config, config.openOnStart);
      if (!r.error && r.urls.length) {
        await invoke('open_urls', { browser: config.preferredBrowser, urls: r.urls });
      }
    }
  } catch (e) {
    await getCurrentWindow().setTitle('ConvenientWeb · 初始化失败').catch(() => {});
    app.innerHTML = `<div style="padding:24px;color:#c00">初始化失败：${esc(String(e))}</div>`;
  }
}

init();
