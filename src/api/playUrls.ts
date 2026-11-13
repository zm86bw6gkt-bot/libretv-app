import { t } from "@/i18n";

import { cleanText } from "./clean";
import type { Episode, PlaySource } from "./types";

const M3U8_RE = /\.m3u8(\?|#|$)/i;

/** 是否为 m3u8（HLS）地址 —— 应用内只播 HLS 流 */
export function isM3u8Url(url: string): boolean {
  return M3U8_RE.test(url);
}

/**
 * 只保留可播放的 m3u8 源：剧集逐条过滤，一条都不剩的源整体丢弃。
 * 详情页用它隐藏网页播放页等非 HLS 源。
 */
export function filterHlsSources(sources: PlaySource[]): PlaySource[] {
  return sources
    .map((source) => ({ ...source, episodes: source.episodes.filter((e) => isM3u8Url(e.url)) }))
    .filter((source) => source.episodes.length > 0);
}

/**
 * 解析单个播放源的剧集串："第1集$url1#第2集$url2"
 */
export function parseEpisodes(playlist: string): Episode[] {
  if (!playlist) return [];
  const episodes: Episode[] = [];
  for (const segment of playlist.split("#")) {
    const idx = segment.indexOf("$");
    if (idx < 0) continue;
    const name = cleanText(segment.slice(0, idx));
    const url = segment.slice(idx + 1).trim();
    if (!url) continue;
    episodes.push({ name: name || t("episode.n", { n: episodes.length + 1 }), url });
  }
  return episodes;
}

/**
 * 解析 vod_play_from / vod_play_url（$$$ 分隔多源，按索引对齐）。
 */
export function parsePlaySources(from: string, playUrl: string): PlaySource[] {
  const froms = from.split("$$$");
  const playlists = playUrl.split("$$$");

  const sources: PlaySource[] = [];
  for (let i = 0; i < playlists.length; i++) {
    const episodes = parseEpisodes(playlists[i] ?? "");
    if (episodes.length === 0) continue;
    sources.push({
      from: cleanText(froms[i] ?? "") || t("episode.route", { n: i + 1 }),
      episodes,
    });
  }
  return sources;
}
