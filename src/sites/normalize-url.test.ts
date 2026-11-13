// @ts-nocheck —— 用 bun 自带的 test runner（零新依赖）；`bun:test` 的类型要装 @types/bun，
// 这里不做类型检查，行为由 `bun test` 保证。
//
// 站点地址形态是用户手动粘贴进来的，错一位就会请求到不存在的接口，所以每种形态都钉一个用例。

import { describe, expect, test } from "bun:test";

import { normalizeBaseUrl } from "./normalize-url";

function ok(raw: string): string {
  const result = normalizeBaseUrl(raw);
  if ("error" in result) throw new Error(`期望解析成功，实际 ${result.error}：${raw}`);
  return result.baseUrl;
}

function err(raw: string): string {
  const result = normalizeBaseUrl(raw);
  if (!("error" in result)) throw new Error(`期望解析失败，实际 ${result.baseUrl}：${raw}`);
  return result.error;
}

describe("normalizeBaseUrl", () => {
  test("裸域名补全默认接口路径", () => {
    expect(ok("example.com")).toBe("https://example.com/api.php/provide/vod");
    expect(ok("https://example.com")).toBe("https://example.com/api.php/provide/vod");
    expect(ok("  example.com/  ")).toBe("https://example.com/api.php/provide/vod");
  });

  test("去掉 /at/xml、/at/json 这类请求后缀", () => {
    expect(ok("https://example.com/api.php/provide/vod/at/xml")).toBe(
      "https://example.com/api.php/provide/vod",
    );
    expect(ok("https://example.com/api.php/provide/vod/at/json")).toBe(
      "https://example.com/api.php/provide/vod",
    );
  });

  test("反代路径原样保留，不强行补 api.php", () => {
    expect(ok("https://api.example.com/api/provide/vod/")).toBe(
      "https://api.example.com/api/provide/vod",
    );
    expect(ok("https://example.com/cms/api.php/provide/vod")).toBe(
      "https://example.com/cms/api.php/provide/vod",
    );
  });

  test("去掉 /from/<源标识>（site_from 由库里的学习结果决定）", () => {
    expect(ok("https://example.com/api.php/provide/vod/from/dbm3u8")).toBe(
      "https://example.com/api.php/provide/vod",
    );
  });

  test("认不出 MacCMS 路径时回落到默认接口", () => {
    expect(ok("https://example.com/vod")).toBe("https://example.com/api.php/provide/vod");
  });

  test("端口与 http 保持原样", () => {
    expect(ok("http://192.168.1.9:8080")).toBe(
      "http://192.168.1.9:8080/api.php/provide/vod",
    );
  });

  test("空输入 / 非法地址给出可区分的错误", () => {
    expect(err("   ")).toBe("empty");
    expect(err("https://")).toBe("bad");
  });
});
