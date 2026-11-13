// @ts-nocheck —— 用 bun 自带的 test runner（零新依赖）；`bun:test` 的类型要装 @types/bun，
// 这里不做类型检查，行为由 `bun test` 保证。
//
// 只守最容易被打回的几个解析规则：采集站的数据是不可信的，实体、标签、双重转义都真出现过。

import { describe, expect, test } from "bun:test";

import { cleanText, stripHtml } from "./clean";

describe("cleanText", () => {
  test("反转义命名实体与双重转义", () => {
    expect(cleanText("A &amp; B")).toBe("A & B");
    expect(cleanText("A &amp;amp; B")).toBe("A & B");
    expect(cleanText("&nbsp;&quot;x&quot;")).toBe('"x"');
  });

  test("反转义合法数字实体", () => {
    expect(cleanText("&#x4E2D;&#25991;")).toBe("中文");
    expect(cleanText("&#20320;&#22909;")).toBe("你好");
  });

  test("越界数字实体不抛错，原样保留（回归：曾让整页解析失败）", () => {
    expect(() => cleanText("坏片名 &#99999999; 续集")).not.toThrow();
    expect(cleanText("坏片名 &#99999999; 续集")).toBe("坏片名 &#99999999; 续集");
    // 孤立代理项会产出非法 UTF-16，同样跳过
    expect(cleanText("&#xD800;")).toBe("&#xD800;");
  });

  test("折叠空白并 trim", () => {
    expect(cleanText("  a \n\t b  ")).toBe("a b");
    expect(cleanText(null)).toBe("");
    expect(cleanText(undefined)).toBe("");
  });
});

describe("stripHtml", () => {
  test("剥离标签后按 cleanText 处理", () => {
    expect(stripHtml("<p>你好<br/>世界</p>")).toBe("你好 世界");
    expect(stripHtml("<p>&nbsp;&nbsp;简介</p>")).toBe("简介");
  });
});
