const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeOnce(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = Number.parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      // 越界实体（&#99999999;）会让 String.fromCodePoint 抛 RangeError，
      // 而 parseBody 只吞 SyntaxError——一个坏片名就能让整页 20 条全部解析失败，重试也无效。
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      // 孤立代理项（&#xD800;）会产出非法 UTF-16，写库与序列化都可能出问题
      if (code >= 0xd800 && code <= 0xdfff) return match;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** 反转义（含双重转义，如 &amp;amp;）并折叠空白 */
export function cleanText(value: unknown): string {
  let out = str(value);
  out = decodeOnce(out);
  if (out.includes("&")) out = decodeOnce(out);
  return out.replace(/\s+/g, " ").trim();
}

/** 剥离 HTML 标签后按 cleanText 处理（vod_content 等富文本字段） */
export function stripHtml(value: unknown): string {
  return cleanText(str(value).replace(/<[^>]*>/g, " "));
}

export function str(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}
