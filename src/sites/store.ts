import AsyncStorage from "@react-native-async-storage/async-storage";

import { DEMO_DOMAIN, DEMO_SITE_NAME } from "@/db/demo";
import { siteKey } from "@/db/site-key";

import { t } from "@/i18n";

import { hostOf, normalizeSiteInput, sameSiteBaseUrl } from "./normalize";
import type { VodSite } from "./types";

const SITES_KEY = "libretv.sites.v1";
const ACTIVE_KEY = "libretv.activeSite.v1";
/** 用户删过演示站的标记：老用户升级补演示站时跳过 */
const DEMO_REMOVED_KEY = "libretv.demoRemoved.v1";

/** 演示站点 id（老用户升级时按它补记录） */
export const DEMO_SITE_ID = "builtin-demo";

export const DEMO_SITE: VodSite = {
  id: DEMO_SITE_ID,
  name: DEMO_SITE_NAME,
  baseUrl: `https://${DEMO_DOMAIN}/api.php/provide/vod`,
  demo: true,
};

/**
 * 内置站点：只保留演示站（上架版本不再预置任何第三方采集站）。
 * 首次启动写入；之后由用户在站点管理里增删切换。
 */
export const BUILT_IN_SITES: VodSite[] = [DEMO_SITE];

let cache: VodSite[] | null = null;

/**
 * 站点表变更订阅。
 *
 * 每个页面（首页 / 站点管理 / 搜索 / 我的 / 详情）各自持有一个 useSites 实例，
 * 只更新自己的 state。深链新增站点发生在详情页，首页那些已经挂载的实例收不到通知，
 * 于是「分享链接加的站点要重启 App 才出现」。这里把「数据变了」广播出去，
 * 所有实例一起 refresh，改动立刻可见。
 */
const listeners = new Set<() => void>();

export function subscribeSites(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitSitesChanged(): void {
  // 先拷贝再遍历：订阅回调里可能取消订阅
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      // 单个订阅者出错不影响其它页面刷新
    }
  }
}

async function persist(sites: VodSite[]): Promise<void> {
  cache = sites;
  try {
    await AsyncStorage.setItem(SITES_KEY, JSON.stringify(sites));
  } finally {
    // 写失败也要广播：内存里已经变了，页面显示应与内存一致
    emitSitesChanged();
  }
}

export async function loadSites(): Promise<VodSite[]> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(SITES_KEY).catch(() => null);
  let sites: VodSite[] = [];
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) sites = parsed as VodSite[];
    } catch {
      sites = [];
    }
  }
  // 没存过（首次启动 / 清理数据）→ 用内置站点；用户手动删空则保持空
  if (!raw) sites = BUILT_IN_SITES;
  else if (
    // 老用户升级：补上演示站记录（用户删过就不再补）
    !sites.some((s) => s.id === DEMO_SITE_ID) &&
    !(await AsyncStorage.getItem(DEMO_REMOVED_KEY).catch(() => null))
  ) {
    sites = [...sites, DEMO_SITE];
    void AsyncStorage.setItem(SITES_KEY, JSON.stringify(sites)).catch(() => undefined);
  }
  cache = sites;
  return sites;
}

/** 删掉演示站时记标记，避免下次启动又被补回来 */
async function markDemoRemoved(site: VodSite | undefined): Promise<void> {
  if (!site?.demo) return;
  try {
    await AsyncStorage.setItem(DEMO_REMOVED_KEY, "1");
  } catch {
    // 标记失败只会导致演示站下次启动被补回，无碍
  }
}

export async function addSite(name: string, rawUrl: string): Promise<VodSite> {
  const baseUrl = normalizeSiteInput(rawUrl);
  const sites = await loadSites();
  // 同一接口只留一条：host / 路径 / /at/xml 写法不同也算同一个站，否则列表里会出现
  // 两条指向同一域名（= 同一份 SQLite 数据）的记录，删掉一条另一条还在。
  const existing = sites.find((item) => sameSiteBaseUrl(item.baseUrl, baseUrl));
  if (existing) throw new Error(t("sites.exists", { name: existing.name }));

  const site: VodSite = {
    id: `site-${Date.now().toString(36)}`,
    name: name.trim() || hostOf(baseUrl),
    baseUrl,
  };
  await persist([...sites, site]);
  return site;
}

export async function updateSite(id: string, patch: Partial<Omit<VodSite, "id">>): Promise<void> {
  const sites = await loadSites();
  const nextBaseUrl = patch.baseUrl;
  if (nextBaseUrl) {
    const clash = sites.find(
      (item) => item.id !== id && sameSiteBaseUrl(item.baseUrl, nextBaseUrl),
    );
    if (clash) throw new Error(t("sites.exists", { name: clash.name }));
  }
  await persist(sites.map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

/** 删除站点；删掉的是当前站点时把 active 切到剩下的第一个（列表空了则为 null） */
export async function removeSite(id: string): Promise<void> {
  const sites = await loadSites();
  const target = sites.find((s) => s.id === id);
  const next = sites.filter((s) => s.id !== id);
  await persist(next);
  await markDemoRemoved(target);

  const activeId = await AsyncStorage.getItem(ACTIVE_KEY).catch(() => null);
  if (activeId === id) {
    if (next[0]) await AsyncStorage.setItem(ACTIVE_KEY, next[0].id);
    else await AsyncStorage.removeItem(ACTIVE_KEY);
    // 当前站点换了：persist 那次广播时 active 还没改，这里再通知一次
    emitSitesChanged();
  }
}

export async function getActiveSite(): Promise<VodSite | null> {
  const sites = await loadSites();
  if (sites.length === 0) return null;
  const activeId = await AsyncStorage.getItem(ACTIVE_KEY).catch(() => null);
  return sites.find((s) => s.id === activeId) ?? sites[0];
}

export async function setActiveSite(id: string): Promise<VodSite> {
  const sites = await loadSites();
  const site = sites.find((s) => s.id === id);
  if (!site) throw new Error(t("sites.notFound"));
  await AsyncStorage.setItem(ACTIVE_KEY, site.id);
  // 站点列表没变、只有 active 变了：单独广播，让所有页面的「当前站点」一起更新
  emitSitesChanged();
  return site;
}

/** 深链带入的站点域名：小写 host，可带端口，拒绝 http(s)://、路径等形态 */
const DEEP_LINK_HOST_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{2,5})?$/;

/** 同一域名的入库请求去重：effect 重复执行时不会写入两条站点 */
const deepLinkInflight = new Map<string, Promise<VodSite | null>>();

/**
 * 站点名是否还是「域名兜底」：分享链接只在这种状态下才有资格重命名，
 * 用户自己起的名字（哪怕是手动改成域名）一律不动。
 */
export function isDefaultSiteName(site: Pick<VodSite, "name" | "baseUrl">): boolean {
  const name = (site.name || "").trim().toLowerCase();
  return !name || name === hostOf(site.baseUrl).toLowerCase();
}

/**
 * 分享链接带入的站点：已存在则直接返回，不存在才按完整接口基址入库。
 * - 基址经 normalizeSiteInput 归一（兼容 /api/provide/vod 这类不带 api.php 的站）；
 * - 同域名已有记录但路径不对时就地纠正 baseUrl，库里仍保持「同域名一条记录」；
 * - 不切换当前站点（不写 ACTIVE_KEY），也不碰演示站删除标记；
 * - 演示站域名由内置记录负责，跳过避免被建成远程站；
 * - 非法地址 / 持久化失败返回 null，调用方静默处理。
 */
export function ensureSiteFromDeepLinkUrl(
  rawName: string,
  rawUrl: string,
): Promise<VodSite | null> {
  let baseUrl: string;
  try {
    baseUrl = normalizeSiteInput(rawUrl);
  } catch {
    return Promise.resolve(null);
  }

  const host = hostOf(baseUrl).toLowerCase();
  if (!host) return Promise.resolve(null);
  if (host === DEMO_DOMAIN) return Promise.resolve(DEMO_SITE);

  const key = `url:${baseUrl.toLowerCase()}`;
  const pending = deepLinkInflight.get(key);
  if (pending) return pending;

  const task = (async (): Promise<VodSite | null> => {
    const sites = await loadSites();
    const sharedName = rawName.trim();

    const sameUrl = sites.find((site) => sameSiteBaseUrl(site.baseUrl, baseUrl));
    if (sameUrl) {
      // 之前用旧链接（只带 site=<域名>）入库、或因取不到 site_name 而落到域名兜底：
      // 这次分享带了名字就补上，别让用户看到一串域名。自己起的名字保持原样。
      if (!sharedName || !isDefaultSiteName(sameUrl) || sameUrl.name === sharedName) return sameUrl;
      try {
        await updateSite(sameUrl.id, { name: sharedName });
        return { ...sameUrl, name: sharedName };
      } catch {
        return sameUrl;
      }
    }

    // 同域名但接口路径不同：多为历史链接按 host 入库留下的默认路径，直接纠正
    const sameHost = sites.find((site) => siteKey(site) === host && !site.demo);
    if (sameHost) {
      const name = isDefaultSiteName(sameHost) && sharedName ? sharedName : sameHost.name;
      try {
        await updateSite(sameHost.id, { baseUrl, name });
        return { ...sameHost, baseUrl, name };
      } catch {
        return null;
      }
    }

    try {
      return await addSite(sharedName || host, baseUrl);
    } catch {
      return null;
    }
  })();

  deepLinkInflight.set(key, task);
  void task.catch(() => undefined).finally(() => deepLinkInflight.delete(key));
  return task;
}

/** 旧版分享链接（只带 site=<域名>）：按默认接口路径入库 */
export function ensureSiteFromDeepLink(rawHost: string): Promise<VodSite | null> {
  const host = rawHost.trim().toLowerCase();
  if (!host || !DEEP_LINK_HOST_RE.test(host)) return Promise.resolve(null);
  return ensureSiteFromDeepLinkUrl(host, `https://${host}/api.php/provide/vod`);
}
