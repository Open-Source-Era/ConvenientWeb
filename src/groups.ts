import type { Config } from './types';

export interface ResolutionResult {
  ids: string[];
  urls: string[];
  error: string | null;
}

/**
 * 解析「基础组 + 差异」：沿 base 继承链递归展开，并入 add，剔除 remove，按出现顺序去重。
 * 检测循环继承。
 */
export function resolveGroup(config: Config, groupName: string): ResolutionResult {
  const chain: string[] = [];
  const visiting = new Set<string>();
  const ordered: string[] = [];
  const removed = new Set<string>();

  const walk = (name: string): string | null => {
    if (visiting.has(name)) {
      return `检测到循环继承：${[...visiting, name].join(' → ')}`;
    }
    const def = config.groups[name];
    if (!def) return `分组不存在：${name}`;
    visiting.add(name);
    chain.push(name);

    if (def.base) {
      const err = walk(def.base);
      if (err) return err;
    }
    for (const id of def.add || []) {
      if (config.urls[id] && !removed.has(id) && !ordered.includes(id)) {
        ordered.push(id);
      }
    }
    for (const id of def.remove || []) {
      removed.add(id);
    }
    visiting.delete(name);
    return null;
  };

  const error = walk(groupName);
  if (error) return { ids: [], urls: [], error };

  const finalIds = ordered.filter((id) => !removed.has(id) && config.urls[id]);
  const urls = finalIds.map((id) => config.urls[id]);
  return { ids: finalIds, urls, error: null };
}

export function validateUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return '网址不能为空';
  if (!/^https?:\/\//i.test(s) && !/^file:\/\//i.test(s)) return '请输入以 http:// 或 https:// 开头的网址';
  try {
    new URL(s);
    return null;
  } catch {
    return '网址格式不正确';
  }
}
