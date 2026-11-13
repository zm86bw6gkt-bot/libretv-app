/**
 * 分享短链解析（异步、永不 reject）。
 *
 * 长链的构造只属于 `share-link.ts`；这里负责把它交给短链服务（config.ts 的
 * SHORTLINK_API_URL，留空即关闭）压短，并处理超时、缓存与失败回退：
 * - 命中本地缓存直接返回：短链服务不去重，同一条长链每次 POST 都会新建一条记录，
 *   分享同一部影片两次没必要造两条；
 * - 任何异常（离线 / 超时 / 401 / 响应格式变化）都静默回退长链，分享流程照旧。
 *
 * 缓存 TTL 90 天：服务端 6 个月清理闲置链接，本地提前失效，避免把死链发给别人。
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import { SHORTLINK_API_KEY, SHORTLINK_API_URL } from "@/config";

import { buildShareUrl, type ShareTarget } from "./share-link";

/** 首次生成的等待上限：用户已经点了分享在等，宁可发长链也不要干等 */
const TIMEOUT_MS = 4000;
/** 缓存条数上限：按时间淘汰最旧的，单条几百字节，不会膨胀 */
const MAX_ENTRIES = 200;
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const STORAGE_KEY = "libretv.shortLinks.v1";

interface CacheEntry {
  /** 短链地址 */
  u: string;
  /** 生成时间戳（毫秒） */
  t: number;
}

type CacheMap = Record<string, CacheEntry>;

let cache: CacheMap | null = null;
let loading: Promise<CacheMap> | null = null;
/** 同一影片并发分享（双击 / 多入口）只发一次请求 */
const inflight = new Map<string, Promise<string>>();

/** 取接口地址的 origin；不用 URL 类：React Native 的实现不完整，字符串处理更稳 */
function originOf(url: string): string {
  const matched = /^https?:\/\/[^/]+/i.exec(url.trim());
  return matched ? matched[0] : "";
}

const SHORT_ORIGIN = originOf(SHORTLINK_API_URL);

/** 日志只记原因：Key、响应体都不进 logcat */
function fallback(reason: string): void {
  console.warn(`[LibreTV] 短链${reason}，改用长链`);
}

function cacheKeyOf(target: ShareTarget): string {
  return `${target.id.trim()}|${target.siteUrl.trim()}`;
}

function isFresh(entry: CacheEntry | undefined): entry is CacheEntry {
  if (!entry || !entry.u) return false;
  return Date.now() - entry.t < MAX_AGE_MS;
}

/** 短链必须落在短链服务自己的域名下，且确实比长链短（否则没有意义） */
function isShortLink(value: string, longUrl: string): boolean {
  if (!SHORT_ORIGIN || !value.startsWith(`${SHORT_ORIGIN}/`)) return false;
  if (value.length <= SHORT_ORIGIN.length + 1 || value.length >= longUrl.length) return false;
  return value.length <= 2048 && !/\s/.test(value);
}

/** 递归收集响应里的字符串（深度有限），服务端换字段名也不会解析失败 */
function collectStrings(value: unknown, out: string[], depth = 0): string[] {
  if (depth > 3 || out.length > 32) return out;
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) {
      collectStrings(item, out, depth + 1);
    }
  }
  return out;
}

/** 从响应体里挑出可用的短链（`short_url` / `shortUrl` / `url` 都能命中） */
function pickShortUrl(body: string, longUrl: string): string | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  return collectStrings(data, []).find((value) => isShortLink(value, longUrl)) ?? null;
}

async function readCache(): Promise<CacheMap> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
  const parsed: CacheMap = {};
  if (!raw) return parsed;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object") return parsed;
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const entry = value as CacheEntry | null;
      if (!entry || typeof entry.u !== "string") continue;
      parsed[key] = { u: entry.u, t: Number(entry.t) || 0 };
    }
  } catch {
    // 坏数据当作没缓存，下次分享重新生成
  }
  return parsed;
}

function ensureCache(): Promise<CacheMap> {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = readCache().then((map) => {
      cache = map;
      return map;
    });
  }
  return loading;
}

/** 写缓存：内存立即生效，落盘失败（存储满 / 只读）不影响本次分享 */
function remember(key: string, shortUrl: string): void {
  const map = cache;
  if (!map) return;
  map[key] = { u: shortUrl, t: Date.now() };
  const entries = Object.entries(map);
  if (entries.length > MAX_ENTRIES) {
    entries.sort((a, b) => a[1].t - b[1].t);
    for (const [old] of entries.slice(0, entries.length - MAX_ENTRIES)) delete map[old];
  }
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(map)).catch(() => undefined);
}

/**
 * 真正的网络请求：成功返回短链，任何失败返回 null（由调用方回退长链）。
 *
 * 不用重试：重试会在服务端重复建链，而用户此刻正在等分享面板。
 */
async function requestShortUrl(longUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(SHORTLINK_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-Key": SHORTLINK_API_KEY,
      },
      body: JSON.stringify({ url: longUrl }),
      signal: controller.signal,
    });
    if (!res.ok) {
      fallback(`生成失败（HTTP ${res.status}）`);
      return null;
    }
    const short = pickShortUrl(await res.text(), longUrl);
    if (!short) fallback("生成失败（响应里没有可用地址）");
    return short;
  } catch (e) {
    fallback(e instanceof Error && e.name === "AbortError" ? "生成超时" : "生成失败（网络异常）");
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 分享入口：返回可以直接发给对方的地址。
 *
 * 顺序：本地缓存 → 短链服务 → 任意一步失败都用 `buildShareUrl()` 的长链。
 * 由于长链由本函数自己构造，天然只会缩短 `SHARE_ORIGIN` 下的地址，不会被误用成通用短链工具。
 */
export async function resolveShareUrl(target: ShareTarget): Promise<string> {
  const longUrl = buildShareUrl(target);
  if (!SHORTLINK_API_KEY.trim()) return longUrl;

  const key = cacheKeyOf(target);
  const map = await ensureCache();
  const cached = map[key];
  if (isFresh(cached)) return cached.u;

  const running = inflight.get(key);
  if (running) return running.catch(() => longUrl);

  const job = requestShortUrl(longUrl)
    .then((short) => {
      if (short) remember(key, short);
      return short ?? longUrl;
    })
    .catch(() => longUrl)
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, job);
  return job;
}
