import { warnDb } from "@/db";
import { ensureSite, getSiteFrom, learnSiteFrom } from "@/db/site";
import { siteKey } from "@/db/site-key";
import { pruneVods, upsertVods } from "@/db/vod";
import { pruneVodDetails, upsertVodDetails } from "@/db/vod-detail";
import { t } from "@/i18n";
import type { VodSite } from "@/sites/types";

import { parseJsonDetails, parseJsonList } from "./json";
import type { Paged, VodDetail, VodDetailRecord, VodItem, VodQuery, VodRecord } from "./types";
import { parseXmlDetails, parseXmlList } from "./xml";

const TIMEOUT_MS = 10_000;
/** 收藏批量刷新时每次请求最多带多少个 ids */
const IDS_PER_REQUEST = 20;
/** 真实播放源标识（dbm3u8 / tym3u8 …）才回写 site_from，避免把「线路1」兜底名写进去 */
const SOURCE_KEY_RE = /^[A-Za-z0-9_-]{2,32}$/;

type Params = Record<string, string | number | undefined>;

class HttpError extends Error {}

function buildUrl(baseUrl: string, params: Params, opts: { from: string; xml: boolean }): string {
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  const base = baseUrl.replace(/\/+$/, "");
  const from = opts.from ? `/from/${encodeURIComponent(opts.from)}` : "";
  const tail = opts.xml ? "/at/xml" : "";
  return `${base}${from}${tail}?${query}`;
}

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    console.log(`请求 ${url}`);
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new HttpError(t("error.http", { status: res.status }));
    return await res.text();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof Error && e.name === "AbortError") throw new Error(t("error.timeout"));
    throw new Error(t("error.network", { message: e instanceof Error ? e.message : String(e) }));
  } finally {
    clearTimeout(timer);
  }
}

function looksXml(body: string): boolean {
  return body.trimStart().startsWith("<");
}

function snippet(body: string): string {
  return body.trim().slice(0, 120);
}

/** 按响应内容分流：站点端点不带 format 设置，XML 只作为兼容分支 */
function parseBody<T>(body: string, json: (b: string) => T, xml: (b: string) => T): T {
  if (looksXml(body)) return xml(body);
  try {
    return json(body);
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error(t("error.badBody", { snippet: snippet(body) }));
    throw e;
  }
}

const parseListBody = (body: string) => parseBody(body, parseJsonList, parseXmlList);
const parseDetailsBody = (body: string) => parseBody(body, parseJsonDetails, parseXmlDetails);

/**
 * 请求并解析：先打 JSON 端点，失败（网络/HTTP/解析）再打 `/at/xml`；
 * 两次都失败时抛首个错误，更贴近"这个地址不通"的真实原因。
 */
async function requestParsed<T>(
  site: VodSite,
  params: Params,
  parse: (body: string) => T,
): Promise<T> {
  const from = await getSiteFrom(siteKey(site)).catch(() => "");
  try {
    return parse(await fetchText(buildUrl(site.baseUrl, params, { from, xml: false })));
  } catch (first) {
    try {
      return parse(await fetchText(buildUrl(site.baseUrl, params, { from, xml: true })));
    } catch {
      throw first;
    }
  }
}

function itemOf(domain: string, siteName: string, r: VodRecord): VodItem {
  return {
    id: r.id,
    name: r.name,
    pic: r.pic,
    remarks: r.remarks,
    time: r.time,
    timeAdd: r.timeAdd,
    typeName: r.typeName,
    actor: r.actor,
    director: r.director,
    siteDomain: domain,
    siteName,
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * 裁剪是「异步删除」，失败只告警。
 * 一次首拉 5 页、多站点搜索每站写一次库，若每批写完都扫一遍全表，写队列会被无谓的 DELETE 占满；
 * 这里排队去重：一轮写入结束前只裁一次，正在裁时再来的请求直接合并掉。
 */
let pruning: Promise<void> | null = null;

function pruneSoon(): void {
  if (pruning) return;
  pruning = Promise.all([
    pruneVods().catch((e: unknown) => warnDb("裁剪 vod", e)),
    pruneVodDetails().catch((e: unknown) => warnDb("裁剪 vod_detail", e)),
  ]).then(() => {
    pruning = null;
  });
}

/** 列表入库：vod 表 + site 行（顺带刷新站点名） */
async function writeList(
  domain: string,
  siteName: string,
  records: VodRecord[],
): Promise<VodItem[]> {
  const items = records.map((r) => itemOf(domain, siteName, r));
  if (items.length === 0) return items;
  try {
    await ensureSite(domain, siteName);
    await upsertVods(domain, items);
    pruneSoon();
  } catch (e) {
    warnDb("写入影片", e);
  }
  return items;
}

/** 详情入库：vod + vod_detail 两张表，并把 m3u8 源标识回写到 site.site_from */
async function writeDetails(
  domain: string,
  siteName: string,
  records: VodDetailRecord[],
): Promise<void> {
  if (records.length === 0) return;
  try {
    await ensureSite(domain, siteName);
    await upsertVods(domain, records.map((r) => itemOf(domain, siteName, r)));
    await upsertVodDetails(domain, records);
    pruneSoon();

    const from = pickSiteFrom(records);
    if (from) await learnSiteFrom(domain, from);
  } catch (e) {
    warnDb("写入详情", e);
  }
}

/** 从详情里挑出要写入 site_from 的源标识（优先名字里带 m3u8 的） */
function pickSiteFrom(records: VodDetailRecord[]): string {
  const froms = records
    .flatMap((r) => r.playSources.map((s) => s.from))
    .filter((f) => SOURCE_KEY_RE.test(f));
  return froms.find((f) => f.toLowerCase().includes("m3u8")) ?? froms[0] ?? "";
}

/**
 * 列表/搜索：`ac=detail`（列表接口不给 vod_pic，必须走 detail）。
 * 响应里的片单同步写入 vod 表。
 */
export async function fetchVodList(site: VodSite, query: VodQuery = {}): Promise<Paged<VodItem>> {
  const domain = siteKey(site);
  const page = await requestParsed(
    site,
    { ac: "detail", pg: query.pg ?? 1 },
    parseListBody,
  );
  const list = await writeList(domain, site.name, page.list);
  return { ...page, list };
}

/** `ac=detail&ids=a,b,c` 批量取详情（收藏刷新 / 详情页复用），按 20 个一组分块 */
export async function fetchVodDetailsBatch(site: VodSite, ids: string[]): Promise<VodDetail[]> {
  if (ids.length === 0) return [];
  const domain = siteKey(site);
  const records: VodDetailRecord[] = [];
  for (const group of chunk(ids, IDS_PER_REQUEST)) {
    const part = await requestParsed(site, { ac: "detail", ids: group.join(",") }, parseDetailsBody);
    records.push(...part);
  }
  await writeDetails(domain, site.name, records);
  return records.map((r) => ({ ...r, siteDomain: domain, siteName: site.name }));
}

/** 详情页用：单个 id 的详情 */
export async function fetchVodDetail(site: VodSite, id: string): Promise<VodDetail> {
  const [detail] = await fetchVodDetailsBatch(site, [id]);
  if (!detail) throw new Error(t("error.noVod", { reason: `ids=${id}` }));
  return detail;
}

export interface SearchOutcome {
  items: VodItem[];
  /** 失败站点的「站点名：原因」，用于结果页小字提示，不打断其它站点 */
  errors: string[];
}

async function searchOneSite(site: VodSite, keyword: string): Promise<VodItem[]> {
  const domain = siteKey(site);
  const records = await requestParsed(
    site,
    { ac: "detail", wd: keyword, pg: 1 },
    parseDetailsBody,
  );
  // 搜索命中同时入库 vod 与 vod_detail（xq.md #4）
  await writeDetails(domain, site.name, records);
  return records.map((r) => itemOf(domain, site.name, r));
}

/** 多站点并行搜索（Promise.all + allSettled 语义：单站失败不阻塞其它站） */
export async function searchAllSites(
  keyword: string,
  sites: VodSite[],
): Promise<SearchOutcome> {
  const kw = keyword.trim();
  if (!kw || sites.length === 0) return { items: [], errors: [] };

  const settled = await Promise.allSettled(sites.map((site) => searchOneSite(site, kw)));
  const items: VodItem[] = [];
  const errors: string[] = [];
  settled.forEach((result, i) => {
    if (result.status === "fulfilled") {
      items.push(...result.value);
      return;
    }
    const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
    errors.push(`${sites[i].name}：${reason}`);
  });

  items.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  return { items, errors };
}

export interface TestResult {
  /** 实际拿到的响应格式（站点无 format 配置，全靠嗅探） */
  format: "json" | "xml";
  total: number;
}

/** 连通性测试：返回探测到的响应格式与条目总数 */
export async function testSite(site: VodSite): Promise<TestResult> {
  const from = await getSiteFrom(siteKey(site)).catch(() => "");
  const attempt = async (xml: boolean): Promise<TestResult> => {
    const body = await fetchText(buildUrl(site.baseUrl, { ac: "detail", pg: 1 }, { from, xml }));
    return { format: looksXml(body) ? "xml" : "json", total: parseListBody(body).total };
  };
  try {
    return await attempt(false);
  } catch {
    return await attempt(true);
  }
}
