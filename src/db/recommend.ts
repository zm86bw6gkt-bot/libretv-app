import type { VodItem } from "@/api/types";

import { getDb } from "./index";

/** 推荐理由（权重从高到低：导演 > 同名系列 > 主演 > 同类型 > 热门） */
export type RecommendReason =
  | { kind: "director" }
  | { kind: "series" }
  | { kind: "actor"; actor: string }
  | { kind: "type" }
  | { kind: "popular" };

export interface RecommendItem {
  item: VodItem;
  score: number;
  reason: RecommendReason;
}

/** 打分权重 */
const W_DIRECTOR = 6;
const W_DIRECTOR_MAX = 12;
const W_ACTOR = 2;
const W_ACTOR_MAX = 8;
const W_TYPE = 3;
const W_SERIES = 5;
const W_SERIES_PREFIX = 3;

/** 候选池：全站点 vod 表（清理后上限 3000 条，JS 打分毫秒级） */
const CANDIDATE_LIMIT = 3000;

interface VodRow {
  site_domain: string;
  vod_id: string;
  vod_name: string | null;
  vod_pic: string | null;
  vod_remarks: string | null;
  vod_time: string | null;
  vod_time_add: string | null;
  type_name: string | null;
  vod_actor: string | null;
  vod_director: string | null;
}

function toItem(row: VodRow): VodItem {
  return {
    id: row.vod_id,
    siteDomain: row.site_domain,
    siteName: "",
    name: row.vod_name ?? "",
    pic: row.vod_pic ?? "",
    remarks: row.vod_remarks ?? "",
    time: row.vod_time ?? "",
    timeAdd: row.vod_time_add ?? "",
    typeName: row.type_name ?? "",
    actor: row.vod_actor ?? "",
    director: row.vod_director ?? "",
  };
}

/** 接口常见的占位词：不是真实演职人员，不能参与「同导演 / 同主演」匹配 */
const UNKNOWN_PEOPLE = new Set([
  "未知",
  "暂无",
  "不详",
  "待定",
  "无",
  "未知导演",
  "未知演员",
  "unknown",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "-",
  "--",
]);

/** 演职人员串按常见分隔符拆开（maccms 的 vod_actor / vod_director 多为逗号或斜杠） */
function people(field: string): string[] {
  return field
    .split(/[,，、/;；|]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2 && !UNKNOWN_PEOPLE.has(part.toLowerCase()));
}

const NAME_NOISE_RE = /[《》「」【】()（）[\]·・:：\-—_　 ]/g;
const SEASON_RE = /第[一二三四五六七八九十百0-9]+[季部期集]/g;

/** 系列名指纹：《名侦探柯南》第二季 → 名侦探柯南 */
function seriesKey(name: string): string {
  return name.replace(NAME_NOISE_RE, "").replace(SEASON_RE, "").toLowerCase();
}

function overlap(a: string[], b: string[]): string[] {
  const set = new Set(b);
  return a.filter((value) => set.has(value));
}

interface Scored {
  item: VodItem;
  score: number;
  /** 命中信息，用于最后挑出展示徽标 */
  hitDirector: boolean;
  hitSeries: number;
  hitActor: string;
  hitType: boolean;
}

/**
 * 相关推荐：跨站点候选，按「同导演 / 同名系列 / 同主演 / 同类型」打分排序。
 * 排除与基准完全同名（含首尾空白差异）的条目；不足 limit 时按最近更新补齐。
 */
export async function recommendVods(base: VodDetailLike, limit = 12): Promise<RecommendItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<VodRow>(
    `SELECT * FROM vod
     WHERE TRIM(COALESCE(vod_name, '')) <> TRIM(?)
       AND (site_domain <> ? OR vod_id <> ?)
     ORDER BY vod_time DESC, rowid DESC LIMIT ?`,
    base.name,
    base.siteDomain,
    base.id,
    CANDIDATE_LIMIT,
  );
  if (rows.length === 0) return [];

  const baseDirectors = people(base.director);
  const baseActors = people(base.actor);
  const baseKey = seriesKey(base.name);

  const scored: Scored[] = [];
  for (const row of rows) {
    const item = toItem(row);
    const directors = overlap(baseDirectors, people(item.director));
    const actors = overlap(baseActors, people(item.actor));

    let score = 0;
    let hitDirector = false;
    let hitSeries = 0;
    let hitType = false;

    if (directors.length > 0) {
      hitDirector = true;
      score += Math.min(directors.length * W_DIRECTOR, W_DIRECTOR_MAX);
    }
    if (actors.length > 0) {
      score += Math.min(actors.length * W_ACTOR, W_ACTOR_MAX);
    }
    if (base.typeName && base.typeName === item.typeName) {
      hitType = true;
      score += W_TYPE;
    }
    const key = seriesKey(item.name);
    if (baseKey && key) {
      if (key === baseKey) {
        hitSeries = W_SERIES;
        score += W_SERIES;
      } else if (key.length >= 2 && (key.startsWith(baseKey) || baseKey.startsWith(key))) {
        hitSeries = W_SERIES_PREFIX;
        score += W_SERIES_PREFIX;
      }
    }

    if (score > 0) {
      scored.push({ item, score, hitDirector, hitSeries, hitActor: actors[0] ?? "", hitType });
    }
  }

  // 同分按 vod_time 倒序；两者都相同时必须返回 0，否则比较器不自洽、顺序取决于引擎
  scored.sort((a, b) => b.score - a.score || b.item.time.localeCompare(a.item.time));

  const picked: RecommendItem[] = [];
  const seen = new Set<string>([`${base.siteDomain}#${base.id}`]);
  // 同名去重：跨站点重复收录的同一部剧只保留打分最高的一条；基准本身也不允许出现
  const seenNames = new Set<string>();
  const baseName = base.name.trim();
  if (baseName) seenNames.add(baseName);
  const push = (item: VodItem, score: number, reason: RecommendReason) => {
    const key = `${item.siteDomain}#${item.id}`;
    if (seen.has(key)) return;
    const name = item.name.trim();
    if (name && seenNames.has(name)) return;
    seen.add(key);
    if (name) seenNames.add(name);
    picked.push({ item, score, reason });
  };

  for (const hit of scored) {
    if (picked.length >= limit) break;
    // 徽标按权重优先级取：导演 > 同名系列 > 主演 > 同类型
    const reason: RecommendReason = hit.hitDirector
      ? { kind: "director" }
      : hit.hitSeries > 0
        ? { kind: "series" }
        : hit.hitActor
          ? { kind: "actor", actor: hit.hitActor }
          : hit.hitType
            ? { kind: "type" }
            : { kind: "popular" };
    push(hit.item, hit.score, reason);
  }

  // 兜底：候选里没有一个沾边的，用最近更新补齐
  if (picked.length < limit) {
    for (const row of rows) {
      if (picked.length >= limit) break;
      push(toItem(row), 0, { kind: "popular" });
    }
  }

  return picked;
}

/** recommendVods 需要的基准字段（VodDetail 与 VodItem 都满足） */
export interface VodDetailLike {
  id: string;
  siteDomain: string;
  name: string;
  typeName: string;
  actor: string;
  director: string;
}
