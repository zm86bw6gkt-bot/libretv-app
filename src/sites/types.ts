export interface VodSite {
  id: string;
  /** 展示名 */
  name: string;
  /** MacCMS 接口基址，如 https://example.com/api.php/provide/vod */
  baseUrl: string;
  /** 是否参与全局搜索；缺省（旧数据无该字段）视为 true */
  searchable?: boolean;
  /** 本地演示站点：数据预置在 SQLite，永不请求远程接口 */
  demo?: boolean;
}
