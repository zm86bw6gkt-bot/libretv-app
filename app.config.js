/**
 * 在静态 app.json 之上做「按构建类型」的差异化配置。
 *
 * 唯一目的：给 APK 构建裁掉 x86、x86_64 两个架构。
 * 通用 APK 会同时打包 4 个 ABI（127 MB），而 x86/x86_64 只服务模拟器与
 * Chromebook，手机上完全用不到；裁成 arm64-v8a + armeabi-v7a 后体积约减半。
 *
 * - AAB 构建保持 4 个 ABI：应用商店会按设备下发对应的 split，多架构不增加用户下载量，
 *   却能让 x86 设备照常安装。
 * - 本地 `expo run:android` 没有 EAS_BUILD_PROFILE，同样是 4 个 ABI，x86_64 模拟器不受影响。
 */

/** APK 构建只保留手机真实会用的架构（Android 7.0+ 的 32/64 位 ARM） */
const APK_ARCHS = ['arm64-v8a', 'armeabi-v7a'];

module.exports = ({ config }) => {
  if (process.env.EAS_BUILD_PROFILE !== 'apk') {
    return config;
  }

  return {
    ...config,
    plugins: config.plugins.map((plugin) => {
      if (!Array.isArray(plugin) || plugin[0] !== 'expo-build-properties') {
        return plugin;
      }
      const [name, options] = plugin;
      return [
        name,
        {
          ...options,
          android: { ...options.android, buildArchs: APK_ARCHS },
        },
      ];
    }),
  };
};
