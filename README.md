<p align="center">
  <img src="assets/images/icon.png" width="96" alt="LibreTV" />
</p>

<h1 align="center">LibreTV Mobile</h1>

<p align="center">
  把任意苹果 CMS（MacCMS）接口，变成一部能用的手机 App。
  <br />
  Expo + React Native 实现的第三方客户端，Android 版已上架 Google Play。
</p>

<p align="center">
  <a href="https://play.google.com/store/apps/details?id=com.libretv.player">
    <img src="https://img.shields.io/badge/Google%20Play-下载-2ea44f?logo=googleplay&logoColor=white" alt="Google Play" />
  </a>
  <a href="https://libretv.iehong.fun">
    <img src="https://img.shields.io/badge/官网-APK%20%2F%20使用指南-4c8dff" alt="官网" />
  </a>
  <img src="https://img.shields.io/badge/Android-7.0%2B-3ddc84?logo=android&logoColor=white" alt="Android 7.0+" />
  <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT" />
</p>

<p align="center">
  <img src="assets/play-store/screenshots/01-home.png" width="196" alt="首页" />
  <img src="assets/play-store/screenshots/02-detail.png" width="196" alt="详情页" />
  <img src="assets/play-store/screenshots/03-sites.png" width="196" alt="站点管理" />
</p>

## 下载

| 渠道 | 地址 | 说明 |
| --- | --- | --- |
| Google Play | <https://play.google.com/store/apps/details?id=com.libretv.player> | 推荐，自动更新 |
| 官网 | <https://libretv.iehong.fun> | Android APK 直链、多语言使用指南 |

## 这是什么

LibreTV Mobile 是一个**播放器客户端**，不是影视站。

App 本身不提供、不存储、不分发任何影片资源，也没有内置任何采集站。你在「站点管理」里粘贴一个苹果 CMS（MacCMS）格式的接口地址，App 负责把这个接口变成可浏览、可搜索、可播放的界面：

```
接口地址 → 分类 / 搜索 / 详情 → HLS 播放 → 本地观看记录
```

首启自带一个**演示站**，内容是 Blender 开放电影（Big Buck Bunny / Sintel / Tears of Steel）与 Apple 官方 HLS 示例流，不联网，用来演示界面与播放能力。

## 功能

- **站点管理** — 粘贴任意 MacCMS 的 JSON / XML 接口地址，自动补全路径、拒绝重复站点；多站点可分别开关「参与搜索」。
- **多站点搜索** — 并行查询，本地 SQLite 命中与接口结果分区展示，离线时只出本地结果。
- **播放器** — 基于 `expo-video`，支持 m3u8 / HLS、选集正倒序、±10 秒快进快退、上下滑调亮度、按视频尺寸自动横竖屏。
- **续播** — 观看超过 30 秒且距片尾仍有 30 秒以上才记录为「可续播」，避免片头广告与片尾字幕造成误判；进度按 10 秒节流落库。
- **收藏与历史** — 全部存在设备本地（SQLite + AsyncStorage），不上传、不需要账号。
- **分享** — 生成带站点信息的分享链接，对方装了 App 可直接拉起详情页，没装则落到网页版介绍页。
- **三语界面** — 简体中文 / 繁體中文 / English，跟随系统语言。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 框架 | Expo SDK 58 / React Native 0.88 / React 19 |
| 路由 | expo-router（文件式路由，`src/app/`） |
| 播放 | expo-video（HLS） |
| 存储 | expo-sqlite（影片与详情缓存）+ AsyncStorage（站点列表、设置） |
| 解析 | fast-xml-parser（MacCMS XML） |
| 国际化 | i18n-js + expo-localization |
| 广告 | react-native-google-mobile-ads（默认使用 Google 官方测试单元） |

## 本地运行

```bash
bun install
bunx expo start
```

广告模块包含原生代码，用 Expo Go 跑会缺依赖，建议直接构建开发版：

```bash
bunx expo run:android        # 需要本地 Android SDK
bunx eas-cli build -p android --profile preview   # 或在云端构建 dev client
```

其他命令：

```bash
bun run typecheck    # tsc --noEmit
bun run lint         # expo lint
bun test             # 解析器 / 续播阈值 / 接口地址归一化的单测
```

## 配置

所有第三方服务凭证都集中在 `src/config.ts`，仓库里是占位值或官方测试值，**留空即可运行**，只是对应的可选能力会关闭：

| 常量 | 作用 | 默认 |
| --- | --- | --- |
| `IMAGE_PROXY_BASE` | 图片代理，修复部分图床的防盗链与 TLS 握手失败 | 公共 wsrv.nl 实例 |
| `SHARE_ORIGIN` | 分享链接指向的站点 | `https://example.com` |
| `SHORTLINK_API_URL` / `SHORTLINK_API_KEY` | 可选短链服务，留空则分享长链 | 空（关闭） |
| `USE_TEST_ADS` | 插屏广告使用 Google 测试单元 | `true` |

Android 应用包名与广告 App ID 在 `app.json` 的 `plugins` 里，替换成自己的即可独立发版。

## 项目结构

```
src/
├─ app/            # 路由：首页 / 搜索 / 我的 / 详情
├─ api/            # MacCMS 请求、XML 解析、清洗、图片代理
├─ db/             # SQLite schema、影片缓存、观看历史、演示数据
├─ sites/          # 站点增删改、接口地址归一化、变更订阅
├─ share/          # 分享长链与短链
├─ components/     # 播放浮层、卡片、列表等
└─ i18n/           # 三语词条与 Provider
```

## 免责声明

- 本项目是客户端软件，**不提供任何影片内容**，也不内置任何第三方采集接口。
- 接口地址由使用者自行添加，内容合法性由对应站点与使用者负责。
- 请遵守你所在地区的法律法规，仅将本软件用于你有权访问的内容。
- 本项目为个人作品，**与 LibreSpark/LibreTV 等同名项目无隶属关系**，也不代表其立场。

## License

[MIT](LICENSE)
