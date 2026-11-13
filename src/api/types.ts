export interface Episode {
  name: string;
  url: string;
}

export interface PlaySource {
  /** 播放源名（vod_play_from，缺省时序号兜底） */
  from: string;
  episodes: Episode[];
}

/** 列表与推荐共用的影片摘要（对应 vod 表） */
export interface VodItem {
  id: string;
  /** 站点域名（site 表主键），跨站搜索/详情寻址必需 */
  siteDomain: string;
  /** 站点显示名；从库里读出来时为空，由 UI 回落到域名 */
  siteName: string;
  name: string;
  pic: string;
  remarks: string;
  /** vod_time：详情按它判断是否最新 */
  time: string;
  /** vod_time_add：接口给的入库时间戳（字符串，部分站点为空） */
  timeAdd: string;
  typeName: string;
  actor: string;
  director: string;
}

/** 解析器产出的影片摘要（还不知道属于哪个站点，由 client 补齐） */
export type VodRecord = Omit<VodItem, "siteDomain" | "siteName">;

export interface VodDetail extends VodItem {
  sub: string;
  area: string;
  lang: string;
  year: string;
  /** 纯文本简介（HTML 已剥离） */
  content: string;
  playSources: PlaySource[];
}

export type VodDetailRecord = Omit<VodDetail, "siteDomain" | "siteName">;

export interface Paged<T> {
  page: number;
  pagecount: number;
  limit: number;
  total: number;
  list: T[];
}

export interface VodQuery {
  /** 页码，从 1 开始 */
  pg?: number;
}
