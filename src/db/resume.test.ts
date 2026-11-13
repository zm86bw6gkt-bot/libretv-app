// @ts-nocheck —— 用 bun 自带的 test runner（零新依赖）；`bun:test` 的类型要装 @types/bun，
// 这里不做类型检查，行为由 `bun test` 保证。
//
// 这条阈值决定「继续观看」按钮和播放器 seek 的行为，边界（30 秒 / 片尾 30 秒）各钉一个用例。

import { describe, expect, test } from "bun:test";

import { isResumableAt } from "./resume";

describe("isResumableAt", () => {
  test("刚点开（≤30 秒）不值得续播", () => {
    expect(isResumableAt(0, 1000)).toBe(false);
    expect(isResumableAt(30, 1000)).toBe(false);
    expect(isResumableAt(31, 1000)).toBe(true);
  });

  test("接近片尾（距结尾 ≤30 秒）算看完，不再续播", () => {
    expect(isResumableAt(969, 1000)).toBe(true);
    expect(isResumableAt(970, 1000)).toBe(false);
    expect(isResumableAt(1000, 1000)).toBe(false);
  });

  test("时长未知（0，如直播流）时只看已看时长", () => {
    expect(isResumableAt(60, 0)).toBe(true);
    expect(isResumableAt(10, 0)).toBe(false);
  });

  test("异常位置（负数）按不可续播处理", () => {
    expect(isResumableAt(-5, 1000)).toBe(false);
  });
});
