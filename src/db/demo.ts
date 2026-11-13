import type { VodDetailRecord, VodRecord } from "@/api/types";

import { warnDb } from "./index";
import { ensureSite } from "./site";
import { upsertVodDetails } from "./vod-detail";
import { upsertVods } from "./vod";

/** 演示站点键（site 表主键 = baseUrl 域名，见 sites/store.ts 的 DEMO_SITE） */
export const DEMO_DOMAIN = "demo.libretv.app";

export const DEMO_SITE_NAME = "演示站";

/**
 * 公版演示数据：全部预置进 SQLite（site / vod / vod_detail），演示站不做任何远程请求。
 * 片源均为公开授权内容：
 * - Big Buck Bunny / Sintel / Tears of Steel：Blender 开放电影（CC-BY）
 * - Bip-Bop：Apple 官方 HLS 示例流
 */

/** 内置封面标识（解析见 api/pic.ts 的 DEMO_POSTERS） */
const POSTER_BUNNY = "asset:demo-bunny";
const POSTER_SINTEL = "asset:demo-sintel";
const POSTER_TEARS = "asset:demo-tears";
const POSTER_BIPBOP = "asset:demo-bipbop";

const VODS: VodRecord[] = [
  {
    id: "demo-big-buck-bunny",
    name: "大雄兔 Big Buck Bunny",
    pic: POSTER_BUNNY,
    remarks: "公版演示",
    time: "2026-01-06 12:00:00",
    timeAdd: "",
    typeName: "动画",
    actor: "Blender 基金会",
    director: "Sacha Goedegebure",
  },
  {
    id: "demo-sintel",
    name: "Sintel 寻找雪人",
    pic: POSTER_SINTEL,
    remarks: "公版演示",
    time: "2026-01-05 12:00:00",
    timeAdd: "",
    typeName: "动画",
    actor: "Halina Reijn",
    director: "Colin Levy",
  },
  {
    id: "demo-tears-of-steel",
    name: "钢之泪 Tears of Steel",
    pic: POSTER_TEARS,
    remarks: "公版演示",
    time: "2026-01-04 12:00:00",
    timeAdd: "",
    typeName: "科幻",
    actor: "Derek de Lint",
    director: "Ian Hubert",
  },
  {
    id: "demo-bipbop",
    name: "Apple HLS 示例流 Bip-Bop",
    pic: POSTER_BIPBOP,
    remarks: "公版演示",
    time: "2026-01-03 12:00:00",
    timeAdd: "",
    typeName: "测试",
    actor: "",
    director: "Apple",
  },
];

const DETAILS: VodDetailRecord[] = [
  {
    ...VODS[0],
    sub: "",
    area: "荷兰",
    lang: "无对白",
    year: "2008",
    content:
      "一只体型巨大的兔子为了报复欺负小动物的啮齿类恶霸，上演了一场温和又滑稽的复仇。Blender 基金会开源短片，常被用作播放器与编解码测试素材。",
    playSources: [
      { from: "公版", episodes: [{ name: "正片", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" }] },
    ],
  },
  {
    ...VODS[1],
    sub: "",
    area: "荷兰",
    lang: "英语",
    year: "2010",
    content:
      "孤独的女猎手 Sintel 踏上寻找失落的幼龙之路，穿越荒原与雪山，最终迎来令人心碎的重逢。Blender 基金会第三部开放电影。",
    playSources: [
      {
        from: "公版",
        episodes: [
          { name: "正片", url: "https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8" },
        ],
      },
    ],
  },
  {
    ...VODS[2],
    sub: "",
    area: "荷兰",
    lang: "英语",
    year: "2012",
    content:
      "一队科学家与战士回到过去，拯救被机器人摧毁的阿姆斯特丹。Blender 基金会面向 VFX 制作流程的开放电影。",
    playSources: [
      {
        from: "公版",
        episodes: [
          {
            name: "正片",
            url: "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8",
          },
        ],
      },
    ],
  },
  {
    ...VODS[3],
    sub: "",
    area: "美国",
    lang: "英语",
    year: "2016",
    content:
      "Apple 官方提供的 HLS 参考流（fMP4 高级示例），用于验证多码率切换、字幕与音轨功能。",
    playSources: [
      {
        from: "公版",
        episodes: [
          {
            name: "正片",
            url: "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8",
          },
        ],
      },
    ],
  },
];

async function seed(): Promise<void> {
  // 幂等：演示数据是静态的，直接覆盖 upsert（老安装 pic 为空也会被补上）
  await ensureSite(DEMO_DOMAIN, DEMO_SITE_NAME);
  await upsertVods(
    DEMO_DOMAIN,
    VODS.map((record) => ({ ...record, siteDomain: DEMO_DOMAIN, siteName: DEMO_SITE_NAME })),
  );
  await upsertVodDetails(DEMO_DOMAIN, DETAILS);
}

let seeding: Promise<void> | null = null;

/** 预置演示数据（幂等、进程内只跑一次；失败允许下次重试） */
export function ensureDemoData(): Promise<void> {
  if (!seeding) {
    seeding = seed().catch((e: unknown) => {
      seeding = null;
      warnDb("预置演示数据", e);
    });
  }
  return seeding;
}
