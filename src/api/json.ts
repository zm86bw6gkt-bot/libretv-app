import { t } from "@/i18n";

import { cleanText, str } from "./clean";
import { filterHlsSources, parsePlaySources } from "./playUrls";
import type { Paged, VodDetailRecord, VodRecord } from "./types";

type Raw = Record<string, unknown>;

function toNum(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 单元素/缺失/非对象一律归一为对象数组 */
function asArray(value: unknown): Raw[] {
  if (Array.isArray(value)) return value.filter((v): v is Raw => typeof v === "object" && v !== null);
  if (typeof value === "object" && value !== null) return [value as Raw];
  return [];
}

function toItem(o: Raw): VodRecord {
  return {
    id: str(o.vod_id),
    name: cleanText(o.vod_name),
    pic: str(o.vod_pic),
    remarks: cleanText(o.vod_remarks ?? o.vod_remark),
    time: str(o.vod_time),
    timeAdd: str(o.vod_time_add),
    typeName: cleanText(o.type_name),
    actor: cleanText(o.vod_actor),
    director: cleanText(o.vod_director),
  };
}

/** 详情只保留可播的 m3u8 源（xq.md：vod_detail 只需要 m3u8 播放源） */
function toDetail(o: Raw): VodDetailRecord {
  return {
    ...toItem(o),
    sub: cleanText(o.vod_sub),
    area: cleanText(o.vod_area),
    lang: cleanText(o.vod_lang),
    year: cleanText(o.vod_year),
    content: cleanText(o.vod_content ?? o.vod_blurb),
    playSources: filterHlsSources(
      parsePlaySources(str(o.vod_play_from), str(o.vod_play_url)),
    ),
  };
}

export function parseJsonList(body: string): Paged<VodRecord> {
  const root = JSON.parse(body) as Raw;
  const list = asArray(root.list).map(toItem);
  return {
    page: toNum(root.page, 1),
    pagecount: toNum(root.pagecount, 1),
    limit: toNum(root.limit, 20),
    total: toNum(root.total, list.length),
    list,
  };
}

/** ac=detail 的响应：按 ids 批量取时 list 可能有多条 */
export function parseJsonDetails(body: string): VodDetailRecord[] {
  const root = JSON.parse(body) as Raw;
  const items = asArray(root.list);
  if (items.length === 0) {
    throw new Error(t("error.noVod", { reason: str(root.msg) || "empty list" }));
  }
  return items.map(toDetail);
}
