// Learn more: https://docs.expo.dev/guides/customizing-metro/
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Metro 默认会 watch 整个项目（含 node_modules 与原生构建产物）。
// Android 构建会生成大量目录（android/build、node_modules/*/android/build 等），
// 在无 watchman 的机器上很容易耗尽 inotify 句柄（ENOSPC）。
// blockList 会被 Metro 转成 fileMap 的 ignorePattern，从而同时跳过打包与监听。
const nativeBuildArtifacts = [
  // <root>/android/build、<root>/android/app/build、android/.gradle、android/.cxx、android/.kotlin
  // 以及 node_modules/<pkg>/android/... 下的同名目录
  /[/\\](?:android|ios)[/\\](?:[^/\\]+[/\\])?(?:\.gradle|\.cxx|\.kotlin|build)[/\\]/,
  // Gradle 缓存与增量产物
  /[/\\]\.gradle[/\\](?:caches|daemon|native|wrapper)[/\\]/,
];

config.resolver.blockList = [
  ...(config.resolver.blockList ?? []),
  ...nativeBuildArtifacts,
];

module.exports = config;
