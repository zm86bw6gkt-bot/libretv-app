import { parsePlaySources } from "@/api/playUrls";
import type { VodDetail, VodDetailRecord } from "@/api/types";

import { getDb, serializeWrite } from "./index";
import { getVodItem } from "./vod";

interface DetailRow {
  vod_area: string | null;
  vod_lang: string | null;
  vod_year: string | null;
  vod_content: string | null;
  vod_play_from: string | null;
  vod_play_url: string | null;
  updated_at: string | null;
}

const UPSERT_SQL = `INSERT INTO vod_detail
  (site_domain, vod_id, vod_area, vod_lang, vod_year, vod_content, vod_time, vod_play_from, vod_play_url, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(site_domain, vod_id) DO UPDATE SET
  vod_area = excluded.vod_area,
  vod_lang = excluded.vod_lang,
  vod_year = excluded.vod_year,
  vod_content = excluded.vod_content,
  vod_time = excluded.vod_time,
  vod_play_from = excluded.vod_play_from,
  vod_play_url = excluded.vod_play_url,
  updated_at = excluded.updated_at`;

/** 播放源 → 两列文本（$$$ 分源、# 分集、$ 分名与地址），读回时用 parsePlaySources 还原 */
function encodeSources(sources: VodDetailRecord["playSources"]): { from: string; url: string } {
  return {
    from: sources.map((s) => s.from).join("$$$"),
    url: sources.map((s) => s.episodes.map((e) => `${e.name}$${e.url}`).join("#")).join("$$$"),
  };
}

export async function upsertVodDetails(domain: string, details: VodDetailRecord[]): Promise<void> {
  if (details.length === 0) return;
  await serializeWrite(async () => {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
      const stmt = await db.prepareAsync(UPSERT_SQL);
      try {
        for (const detail of details) {
          const { from, url } = encodeSources(detail.playSources);
          await stmt.executeAsync(
            domain,
            detail.id,
            detail.area,
            detail.lang,
            detail.year,
            detail.content,
            detail.time,
            from,
            url,
            new Date().toISOString(),
          );
        }
      } finally {
        await stmt.finalizeAsync();
      }
    });
  });
}

export interface LocalVodDetail {
  detail: VodDetail;
  /** vod_detail 行的本地写入时间（毫秒戳）；没有详情行时为 null */
  updatedAt: number | null;
}

/**
 * 本地详情：vod 行 + 可选 vod_detail 行（无详情行时只有标题/海报/演员等，播放源为空列表）。
 * vod 行都没有就返回 null —— 调用方等网络结果。
 */
export async function getVodDetailLocal(
  site: string,
  vodId: string,
): Promise<LocalVodDetail | null> {
  const item = await getVodItem(site, vodId);
  if (!item) return null;

  const db = await getDb();
  const row = await db.getFirstAsync<DetailRow>(
    "SELECT vod_area, vod_lang, vod_year, vod_content, vod_play_from, vod_play_url, updated_at FROM vod_detail WHERE site_domain = ? AND vod_id = ?",
    site,
    vodId,
  );

  const parsed = row?.updated_at ? Date.parse(row.updated_at) : NaN;
  return {
    detail: {
      ...item,
      sub: "",
      area: row?.vod_area ?? "",
      lang: row?.vod_lang ?? "",
      year: row?.vod_year ?? "",
      content: row?.vod_content ?? "",
      playSources: parsePlaySources(row?.vod_play_from ?? "", row?.vod_play_url ?? ""),
    },
    updatedAt: Number.isFinite(parsed) ? parsed : null,
  };
}

/**
 * vod_detail 不超过 100 条，超出时删掉最久没更新的（异步、失败静默）。
 * 被收藏引用的行不裁：裁掉的话「我的 → 收藏」每次冷启动都会把它当成缺失再回源一遍，
 * 刚写完又被下次裁剪扔掉，等于永远在重下同一批详情。
 */
export async function pruneVodDetails(keep = 100): Promise<void> {
  await serializeWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `DELETE FROM vod_detail
       WHERE rowid IN (
         SELECT rowid FROM vod_detail ORDER BY updated_at DESC, rowid DESC LIMIT -1 OFFSET ?
       )
       AND NOT EXISTS (
         SELECT 1 FROM favorite f
         WHERE f.site_domain = vod_detail.site_domain AND f.vod_id = vod_detail.vod_id
       )`,
      keep,
    );
  });
}
