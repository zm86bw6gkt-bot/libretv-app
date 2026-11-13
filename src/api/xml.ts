import { XMLParser } from "fast-xml-parser";

import { t } from "@/i18n";

import { cleanText, str } from "./clean";
import { filterHlsSources, parseEpisodes } from "./playUrls";
import type { Paged, PlaySource, VodDetailRecord, VodRecord } from "./types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  parseTagValue: false,
  trimValues: true,
  /**
   * 带属性的节点（MacCMS 的 `<dd flag="dbm3u8">第1集$http://…</dd>`）文本会存进这里，
   * 默认名是 `#text`，而下面的 text() 读的是 `__text`；不统一就会把每个播放源都读成空串，
   * 于是 XML 那条线能刷出片名但一集都播不了。
   */
  textNodeName: "__text",
});

type X = Record<string, unknown>;

function asArray(value: unknown): X[] {
  if (Array.isArray(value)) return value.filter((v): v is X => typeof v === "object" && v !== null);
  if (typeof value === "object" && value !== null) return [value as X];
  return [];
}

/** 取节点文本：兼容字符串、{__text}、CDATA 合并后的值 */
function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    const o = value as X;
    return str(o.__text ?? o.__cdata ?? "");
  }
  return String(value);
}

function toNum(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function getListNode(root: unknown): X {
  const rss = (root as X | undefined)?.rss as X | undefined;
  const list = (rss?.list ?? (rss as X | undefined)) as X | undefined;
  if (!list || typeof list !== "object") throw new Error(t("error.badXml"));
  return list;
}

function toItem(v: X): VodRecord {
  return {
    id: text(v.id),
    name: cleanText(text(v.name)),
    pic: text(v.pic),
    remarks: cleanText(text(v.note)),
    time: text(v.last),
    timeAdd: text(v.time_add),
    typeName: cleanText(text(v.type)),
    actor: cleanText(text(v.actor)),
    director: cleanText(text(v.director)),
  };
}

/** 详情只保留可播的 m3u8 源（xq.md：vod_detail 只需要 m3u8 播放源） */
function toDetail(v: X): VodDetailRecord {
  return {
    ...toItem(v),
    sub: cleanText(text(v.sub)),
    area: cleanText(text(v.area)),
    lang: cleanText(text(v.lang)),
    year: cleanText(text(v.year)),
    content: cleanText(text(v.des)),
    playSources: filterHlsSources(parseDetailSources(v)),
  };
}

function parseDetailSources(v: X): PlaySource[] {
  const dl = v.dl as X | undefined;
  if (!dl || typeof dl !== "object") return [];
  const dds = asArray(dl.dd);
  const sources: PlaySource[] = [];
  for (let i = 0; i < dds.length; i++) {
    const dd = dds[i];
    const episodes = parseEpisodes(text(dd));
    if (episodes.length === 0) continue;
    sources.push({
      from: cleanText(str(dd.flag ?? "")) || t("episode.route", { n: i + 1 }),
      episodes,
    });
  }
  return sources;
}

export function parseXmlList(body: string): Paged<VodRecord> {
  const listNode = getListNode(parser.parse(body));
  const items = asArray(listNode.video).map(toItem);
  return {
    page: toNum(listNode.page, 1),
    pagecount: toNum(listNode.pagecount, 1),
    limit: toNum(listNode.pagesize, 20),
    total: toNum(listNode.recordcount, items.length),
    list: items,
  };
}

/** ac=detail 的响应：按 ids 批量取时 video 可能有多个 */
export function parseXmlDetails(body: string): VodDetailRecord[] {
  const listNode = getListNode(parser.parse(body));
  const items = asArray(listNode.video);
  if (items.length === 0) throw new Error(t("error.noVod", { reason: "video empty" }));
  return items.map(toDetail);
}
