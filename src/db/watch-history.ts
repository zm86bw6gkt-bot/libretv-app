import type { VodItem } from "@/api/types";
import { t } from "@/i18n";

import { getDb, serializeWrite, warnDb } from "./index";
import { isResumableAt } from "./resume";

export interface WatchEntry {
  /** 站点域名（site 表主键） */
  site: string;
  vodId: string;
  name: string;
  pic: string;
  /** 第几集（0 起） */
  episodeIndex: number;
  episodeName: string;
  /** 播放位置与总时长（秒） */
  position: number;
  duration: number;
  /** ISO 时间串，同一 vod 取最新一行做「继续观看」 */
  updatedAt: string;
}

interface Row {
  site_domain: string;
  vod_id: string;
  vod_name: string | null;
  vod_pic: string | null;
  episode_index: number;
  episode_name: string | null;
  position: number | null;
  duration: number | null;
  updated_at: string | null;
}

function toEntry(row: Row): WatchEntry {
  return {
    site: row.site_domain,
    vodId: row.vod_id,
    name: row.vod_name ?? "",
    pic: row.vod_pic ?? "",
    episodeIndex: row.episode_index,
    episodeName: row.episode_name ?? "",
    position: row.position ?? 0,
    duration: row.duration ?? 0,
    updatedAt: row.updated_at ?? "",
  };
}

/** 历史行 → 卡片用的影片摘要（集名放到海报角标，与列表页其他项目一致） */
export function watchEntryToVod(entry: WatchEntry): VodItem {
  return {
    id: entry.vodId,
    siteDomain: entry.site,
    siteName: "",
    name: entry.name,
    pic: entry.pic,
    remarks: entry.episodeName || t("episode.n", { n: entry.episodeIndex + 1 }),
    time: entry.updatedAt,
    timeAdd: "",
    typeName: "",
    actor: "",
    director: "",
  };
}

/** 该条记录是否值得「继续观看」；不值得返回 null */
export function isResumable(entry: WatchEntry | null): WatchEntry | null {
  return entry && isResumableAt(entry.position, entry.duration) ? entry : null;
}

/** 阈值本体在 db/resume.ts（无依赖、可单测）；这里转出去，调用方仍从本模块取 */
export { isResumableAt };

const RECORD_SQL = `INSERT INTO watch_history
  (site_domain, vod_id, vod_name, vod_pic, episode_index, episode_name, position, duration, updated_at)
VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
ON CONFLICT(site_domain, vod_id, episode_index) DO UPDATE SET
  vod_name = CASE WHEN excluded.vod_name <> '' THEN excluded.vod_name ELSE watch_history.vod_name END,
  vod_pic  = CASE WHEN excluded.vod_pic  <> '' THEN excluded.vod_pic  ELSE watch_history.vod_pic  END,
  episode_name = CASE WHEN excluded.episode_name <> '' THEN excluded.episode_name ELSE watch_history.episode_name END,
  updated_at = excluded.updated_at`;

/**
 * 开播/切集时登记一行（主键含 episode_index，同集重复打开只刷 updated_at，
 * 不动已存的 position/duration）。
 */
export async function recordPlay(entry: {
  site: string;
  vodId: string;
  name: string;
  pic: string;
  episodeIndex: number;
  episodeName: string;
}): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      RECORD_SQL,
      entry.site,
      entry.vodId,
      entry.name,
      entry.pic,
      entry.episodeIndex,
      entry.episodeName,
      new Date().toISOString(),
    );
  });
  // 上限 100 行（xq.md）：不清理的话一行一集，看久了「继续观看」要在全表上做窗口排序。
  // 必须在 serializeWrite 之外调，否则会等自己排的那队——直接死锁。
  void pruneHistory().catch((e: unknown) => warnDb("裁剪观看记录", e));
}

/** 播放中落库进度：只更新已存在的行，避免凭空造出没有标题的记录 */
export async function saveProgress(opts: {
  site: string;
  vodId: string;
  episodeIndex: number;
  position: number;
  duration: number;
}): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `UPDATE watch_history SET position = ?, duration = ?, updated_at = ?
       WHERE site_domain = ? AND vod_id = ? AND episode_index = ?`,
      Math.max(0, Math.floor(opts.position)),
      Math.max(0, Math.floor(opts.duration)),
      new Date().toISOString(),
      opts.site,
      opts.vodId,
      opts.episodeIndex,
    );
  });
}

/** 续播位置（该集的 position/duration），没有记录返回 null */
export async function getProgress(
  site: string,
  vodId: string,
  episodeIndex: number,
): Promise<{ position: number; duration: number } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ position: number | null; duration: number | null }>(
    "SELECT position, duration FROM watch_history WHERE site_domain = ? AND vod_id = ? AND episode_index = ?",
    site,
    vodId,
    episodeIndex,
  );
  return row ? { position: row.position ?? 0, duration: row.duration ?? 0 } : null;
}

/** 每个 vod 取 updated_at 最新的一行（跨站点），用于「继续观看」列表 */
export async function listLatestPerVod(limit = 100): Promise<WatchEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM (
       SELECT *, ROW_NUMBER() OVER (PARTITION BY site_domain, vod_id ORDER BY updated_at DESC) AS rn
       FROM watch_history
     ) WHERE rn = 1 ORDER BY updated_at DESC LIMIT ?`,
    limit,
  );
  return rows.map(toEntry);
}

/** 同一 vod 的最新一集（详情页显示「继续观看 · 第N集」） */
export async function getLatestEntry(site: string, vodId: string): Promise<WatchEntry | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Row>(
    "SELECT * FROM watch_history WHERE site_domain = ? AND vod_id = ? ORDER BY updated_at DESC LIMIT 1",
    site,
    vodId,
  );
  return row ? toEntry(row) : null;
}

/** 移出观看记录：该 vod 的所有集一并删除 */
export async function removeHistory(site: string, vodId: string): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      "DELETE FROM watch_history WHERE site_domain = ? AND vod_id = ?",
      site,
      vodId,
    );
  });
}

/** xq.md：watch_history 不超过 100 条，超出时删掉 updated_at 最早的（异步、失败静默） */
export async function pruneHistory(keep = 100): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      "DELETE FROM watch_history WHERE rowid IN (SELECT rowid FROM watch_history ORDER BY updated_at DESC, rowid DESC LIMIT -1 OFFSET ?)",
      keep,
    );
  });
}
