export interface Config {
  hotkey: string;
  autostart: boolean;
  openOnStart: string | null;
  preferredBrowser: string | null; // 浏览器 exe 路径，null 表示用系统默认
  urls: Record<string, string>;     // 网址库：id -> url
  groups: Record<string, GroupDef>; // 分组：name -> 定义
}

export interface GroupDef {
  base: string | null;
  add: string[];    // 引用的 url id
  remove: string[]; // 引用的 url id
}

export interface BrowserInfo {
  id: string;
  name: string;
  path: string;
}

export function defaultConfig(): Config {
  return {
    hotkey: 'Ctrl+Alt+W',
    autostart: false,
    openOnStart: '工作',
    preferredBrowser: null,
    urls: {
      A: 'https://www.bing.com',
      B: 'https://github.com',
      C: 'https://stackoverflow.com',
      D: 'https://example.com',
      E: 'https://www.bilibili.com',
      F: 'https://mail.google.com',
      G: 'https://jira.example.com',
      H: 'https://grafana.example.com',
    },
    groups: {
      基础: { base: null, add: ['A', 'B', 'C', 'D', 'E'], remove: [] },
      工作: { base: '基础', add: ['F', 'G'], remove: [] },
      '工作-看板': { base: '工作', add: ['H'], remove: [] },
      摸鱼: { base: '基础', add: [], remove: ['D'] },
    },
  };
}

export function normalizeConfig(raw: unknown): Config {
  const d = defaultConfig();
  if (!raw || typeof raw !== 'object') return d;
  const o = raw as Partial<Config>;
  return {
    hotkey: typeof o.hotkey === 'string' ? o.hotkey : d.hotkey,
    autostart: typeof o.autostart === 'boolean' ? o.autostart : d.autostart,
    openOnStart: typeof o.openOnStart === 'string' ? o.openOnStart : d.openOnStart,
    preferredBrowser: typeof o.preferredBrowser === 'string' ? o.preferredBrowser : null,
    urls: o.urls && typeof o.urls === 'object' ? o.urls : d.urls,
    groups: o.groups && typeof o.groups === 'object' ? o.groups : d.groups,
  };
}
