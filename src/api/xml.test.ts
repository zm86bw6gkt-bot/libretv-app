// @ts-nocheck
import { describe, expect, mock, test } from "bun:test";

// xml.ts 只用到 t() 拼错误文案；真实 i18n 会连带加载 react-native（bun 解析不了 Flow），这里换成桩
mock.module("@/i18n", () => ({ t: (key: string) => key }));
const { parseXmlDetails, parseXmlList } = await import("./xml");

/** 取自真实接口响应的片段：播放源是带 flag 属性的 dd 节点 */
const DETAIL = `<?xml version="1.0" encoding="utf-8"?>
<rss version="5.1">
  <list page="1" pagecount="3643" pagesize="20" recordcount="72850">
    <video>
      <last>2026-10-20 16:46:32</last>
      <id>69615</id>
      <name><![CDATA[用税款买的书]]></name>
      <type>日本剧</type>
      <pic>https://img.example.com/a.jpg</pic>
      <note><![CDATA[更新第32集]]></note>
      <dl>
        <dd flag="tym3u8"><![CDATA[第01集$https://vod.example.com/1/index.m3u8#第02集$https://vod.example.com/2/index.m3u8]]></dd>
      </dl>
      <des><![CDATA[<p>简介</p>]]></des>
    </video>
  </list>
</rss>`;

const LIST = `<?xml version="1.0" encoding="utf-8"?>
<rss version="5.1">
  <list page="2" pagecount="3" pagesize="20" recordcount="45">
    <video><id>1</id><name><![CDATA[甲]]></name><type>动作</type><last>2026-10-01 00:00:00</last></video>
    <video><id>2</id><name>乙</name><type>喜剧</type><last>2026-10-02 00:00:00</last></video>
  </list>
</rss>`;

describe("parseXmlDetails", () => {
  test("带 flag 属性的 dd 也能取到剧集（回归：曾全部解析成空）", () => {
    const [detail] = parseXmlDetails(DETAIL);
    expect(detail.playSources).toHaveLength(1);
    expect(detail.playSources[0].from).toBe("tym3u8");
    expect(detail.playSources[0].episodes.map((e) => e.name)).toEqual(["第01集", "第02集"]);
    expect(detail.playSources[0].episodes[1].url).toBe(
      "https://vod.example.com/2/index.m3u8",
    );
  });

  test("普通字段照常取值", () => {
    const [detail] = parseXmlDetails(DETAIL);
    expect(detail.id).toBe("69615");
    expect(detail.name).toBe("用税款买的书");
    expect(detail.remarks).toBe("更新第32集");
    expect(detail.year).toBe("");
    expect(detail.content).toBe("<p>简介</p>");
  });

  test("没有 video 时报可读错误", () => {
    expect(() => parseXmlDetails("<rss><list></list></rss>")).toThrow();
  });
});

describe("parseXmlList", () => {
  test("分页字段来自 list 节点属性", () => {
    const page = parseXmlList(LIST);
    expect(page.page).toBe(2);
    expect(page.pagecount).toBe(3);
    expect(page.limit).toBe(20);
    expect(page.total).toBe(45);
    expect(page.list.map((item) => item.name)).toEqual(["甲", "乙"]);
  });
});
