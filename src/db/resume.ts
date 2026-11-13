/**
 * 续播阈值：看过 30 秒以上、且距片尾还有 30 秒以上。
 *
 * 详情页按钮（「继续观看 · 第N集」）与播放器（要不要 seek）共用这一条规则——
 * 两边各写一份的话，改了一处就会出现「按钮说继续看、进播放器却从 0 开始」。
 * 单独成文件是为了让它没有 i18n / React Native 依赖，能被 bun test 直接覆盖。
 */

/** 少于这个秒数视作「刚点开」，不值得续播 */
const RESUME_MIN_POSITION = 30;
/** 距片尾这么近就当作已看完，不再续播 */
const RESUME_END_GAP = 30;

export function isResumableAt(position: number, duration: number): boolean {
  if (position <= RESUME_MIN_POSITION) return false;
  return !(duration > 0 && position >= duration - RESUME_END_GAP);
}
