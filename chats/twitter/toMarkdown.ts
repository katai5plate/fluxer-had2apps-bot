import type {
  FixTweetAPIArticle,
  FixTweetAPIArticleBlock,
  FixTweetAPIArticleMedia,
} from "../../types.ts";

const TWITTER_ROOT = "https://x.com";

/** 添付ファイル名に使えない文字を除いて、長すぎるものは切る */
export const toFileName = (title: string, fallback: string) => {
  const name = title
    .replace(/[\\/:*?"<>|\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `${name || fallback}.md`;
};

// ---------- 折り返し ----------

/** 1 行の幅（半角換算）。全角は 2 として数える */
export const WRAP_WIDTH = 72;

/** 全角（2 桁）として数える文字 */
const WIDE_REGEX =
  /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\u{1F000}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u;

const displayWidth = (text: string) => {
  let w = 0;
  for (const ch of text) w += WIDE_REGEX.test(ch) ? 2 : 1;
  return w;
};

/**
 * 折り返しの単位。リンク記法・URL・英数字の単語はひとかたまりにし、
 * 日本語などは 1 文字ずつ区切る
 */
const TOKEN_REGEX =
  /!?\[[^\]\n]*\]\([^)\s]*\)|https?:\/\/[^\s<>()]+|[\x21-\x7E]+|\s+|[\s\S]/gu;

/** 行頭に来てはいけない文字（閉じ括弧・句読点・小書き文字など） */
const NO_LINE_START = /^[、。，．,.・：；？！!?）)」』】〉》〕］}｝〙〗ー～…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々ゝゞヽヾ]/u;
/** 行末に来てはいけない文字（開き括弧） */
const NO_LINE_END = /[（(「『【〈《〔［{｛〘〖]$/u;
/** 装飾記号だけのかたまり。前後の文字から切り離すと装飾が効かなくなる */
const MARKER_ONLY = /^[*~_]+$/;

/**
 * 1 行の Markdown を幅 width で折り返す。
 * firstPrefix は 1 行目、restPrefix は 2 行目以降の頭に付ける（字下げや "> "）
 */
const wrapLine = (
  text: string,
  firstPrefix = "",
  restPrefix = firstPrefix,
  width = WRAP_WIDTH,
): string[] => {
  const tokens = text.match(TOKEN_REGEX) ?? [];

  // 間で改行してはいけないトークンどうしをまとめて「かたまり」にする
  const chunks: { text: string; space: boolean; endsWithMarker: boolean }[] =
    [];
  for (const token of tokens) {
    const space = /^\s+$/.test(token);
    const marker = MARKER_ONLY.test(token);
    const prev = chunks.at(-1);
    const glue =
      prev &&
      !space &&
      !prev.space &&
      (NO_LINE_START.test(token) || // 句読点などは前の文字にくっつける
        NO_LINE_END.test(prev.text) || // 開き括弧は次の文字にくっつける
        marker || // 装飾記号は前の文字にくっつける（閉じ記号）
        prev.endsWithMarker); // 装飾記号の直後の文字もくっつける（開き記号）
    if (prev && glue) {
      prev.text += token;
      prev.endsWithMarker = marker;
    } else {
      chunks.push({ text: token, space, endsWithMarker: marker });
    }
  }

  const lines: string[] = [];
  let line = firstPrefix;
  let col = displayWidth(firstPrefix);
  let empty = true;
  const newLine = () => {
    lines.push(line.trimEnd());
    line = restPrefix;
    col = displayWidth(restPrefix);
    empty = true;
  };
  for (const chunk of chunks) {
    const w = displayWidth(chunk.text);
    if (chunk.space) {
      if (empty) continue; // 行頭の空白は捨てる
      if (col + w > width) {
        newLine();
        continue;
      }
    } else if (col + w > width && !empty) {
      newLine();
    }
    line += chunk.text;
    col += w;
    empty = false;
  }
  lines.push(line.trimEnd());
  return lines;
};

/**
 * 改行を含む本文を折り返す。元の改行は Markdown でも消えないよう行末に空白 2 つを付け、
 * 折り返しで入れた改行はそのまま（表示時は同じ段落として扱われる）
 */
export const wrapText = (
  text: string,
  firstPrefix = "",
  restPrefix = firstPrefix,
) =>
  text
    .split("\n")
    .map((src, i) =>
      wrapLine(src, i === 0 ? firstPrefix : restPrefix, restPrefix).join("\n"),
    )
    .join("  \n");

// ---------- インライン装飾 ----------

interface InlineLink {
  from: number;
  to: number;
  href: string;
}

/** block.data の urls / mentions / hashtags / cashtags からリンクを集める */
const collectInlineLinks = (block: FixTweetAPIArticleBlock): InlineLink[] => {
  type Span = { fromIndex: number; toIndex: number; text: string };
  const spans = (key: string) =>
    Array.isArray(block.data?.[key]) ? (block.data[key] as Span[]) : [];
  return [
    ...spans("urls").map((s) => ({ ...s, href: s.text })),
    ...spans("mentions").map((s) => ({
      ...s,
      href: `${TWITTER_ROOT}/${s.text}`,
    })),
    ...spans("hashtags").map((s) => ({
      ...s,
      href: `${TWITTER_ROOT}/hashtag/${encodeURIComponent(s.text)}`,
    })),
    ...spans("cashtags").map((s) => ({
      ...s,
      href: `${TWITTER_ROOT}/search?q=%24${encodeURIComponent(s.text)}`,
    })),
  ].map((s) => ({ from: s.fromIndex, to: s.toIndex, href: s.href }));
};

const STYLE_ORDER = ["Bold", "Italic", "Strikethrough"];
const STYLE_MARKERS: Record<string, string> = {
  Bold: "**",
  Italic: "*",
  Strikethrough: "~~",
};

interface Segment {
  text: string;
  styles: Set<string>;
  link: InlineLink | null;
}

/** スタイル範囲・リンク範囲の境目で文字列を区切る */
const toSegments = (
  text: string,
  block: FixTweetAPIArticleBlock,
  links: InlineLink[],
): Segment[] => {
  const ranges = block.inlineStyleRanges ?? [];
  const cuts = new Set([0, text.length]);
  for (const r of ranges) cuts.add(r.offset).add(r.offset + r.length);
  for (const l of links) cuts.add(l.from).add(l.to);
  const points = [...cuts]
    .filter((p) => p >= 0 && p <= text.length)
    .sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]];
    if (from === to) continue;
    segments.push({
      text: text.substring(from, to),
      styles: new Set(
        ranges
          .filter((r) => r.offset <= from && to <= r.offset + r.length)
          .map((r) => r.style)
          .filter((s) => STYLE_MARKERS[s]),
      ),
      link: links.find((l) => l.from <= from && to <= l.to) ?? null,
    });
  }
  return segments;
};

/**
 * 太字・斜体・取り消し線・リンクを Markdown にする。
 * 重なった装飾は入れ子にし、記号の内側に空白が入らないようにする
 * （`**太字 **` は太字として扱われないため）
 */
const inlineMarkdown = (
  text: string,
  block: FixTweetAPIArticleBlock,
  links: InlineLink[],
) => {
  const open: string[] = [];
  let inLink: InlineLink | null = null;
  let linkStart = 0;
  let result = "";

  /** 末尾の空白の手前に閉じ記号を入れる */
  const close = (marker: string) => {
    const trailing = result.match(/\s*$/)?.[0] ?? "";
    result = result.slice(0, result.length - trailing.length) + marker + trailing;
  };
  const closeStyle = () => close(STYLE_MARKERS[open.pop()!]);
  const closeLink = () => {
    while (open.length > 0) closeStyle();
    if (inLink) {
      const label = result.slice(linkStart).trim();
      // URL がそのまま本文に書かれているなら、リンク記法にせずそのまま
      if (label === inLink.href) {
        result = result.slice(0, linkStart - 1) + result.slice(linkStart);
      } else {
        close(`](${inLink.href})`);
      }
      inLink = null;
    }
  };

  for (const seg of toSegments(text, block, links)) {
    if (seg.text.trim() === "") {
      result += seg.text;
      continue;
    }
    if (seg.link !== inLink) closeLink();
    const firstInactive = open.findIndex((s) => !seg.styles.has(s));
    if (firstInactive !== -1) while (open.length > firstInactive) closeStyle();

    const leading = seg.text.match(/^\s*/)?.[0] ?? "";
    result += leading;
    if (seg.link && !inLink) {
      result += "[";
      linkStart = result.length;
      inLink = seg.link;
    }
    for (const style of STYLE_ORDER) {
      if (seg.styles.has(style) && !open.includes(style)) {
        result += STYLE_MARKERS[style];
        open.push(style);
      }
    }
    result += seg.text.slice(leading.length);
  }
  closeLink();
  return result;
};

// ---------- 記事 ----------

const mediaUrl = (media: FixTweetAPIArticleMedia) => {
  const info = media.media_info;
  if (info.original_img_url) return info.original_img_url;
  const variants = [
    ...(info.variants ?? []),
    ...(info.video_info?.variants ?? []),
  ].filter((v) => v.url && !v.url.includes(".m3u8"));
  const best = variants.sort(
    (a, b) =>
      ((b as { bitrate?: number }).bitrate ?? 0) -
      ((a as { bitrate?: number }).bitrate ?? 0),
  )[0];
  return best?.url ?? info.media_url_https ?? null;
};

/** 引用にする（各行の頭に "> "、長い行は折り返す） */
export const quote = (text: string) => wrapText(text, "> ");

const LIST_TYPES = ["unordered-list-item", "ordered-list-item"];

/** 記事を Markdown にする（見出し・箇条書き・引用・装飾・リンク・画像・コード） */
export const articleToMarkdown = (
  article: FixTweetAPIArticle,
  meta: { authorName: string; screenName: string; url: string },
) => {
  const blocks = article.content?.blocks ?? [];
  const entityMap = Array.isArray(article.content?.entityMap)
    ? article.content.entityMap
    : Object.entries(article.content?.entityMap ?? {}).map(
        ([key, value]) => ({ key, ...(value as object) }) as never,
      );
  const mediaEntities = article.media_entities ?? [];
  const coverUrl = article.cover_media?.media_info.original_img_url;

  const head = [
    `# ${article.title}`,
    "",
    `${meta.authorName} (@${meta.screenName})`,
    meta.url,
    ...(coverUrl ? ["", `![カバー](${coverUrl})`] : []),
  ].join("\n");

  /** [種類, Markdown] の並び。箇条書きどうしは詰めて並べる */
  const items: { list: boolean; type: string; md: string }[] = [];
  const mediaCount: Record<string, number> = {};
  let orderedIndex = 0;
  let prevType = "";

  for (const block of blocks) {
    orderedIndex =
      block.type === "ordered-list-item"
        ? prevType === "ordered-list-item"
          ? orderedIndex + 1
          : 1
        : 0;
    prevType = block.type;

    // 画像・コード・埋め込みポスト
    let text = block.text;
    let handledEntity = false;
    const ranges = [...(block.entityRanges ?? [])].sort(
      (a, b) => b.offset - a.offset,
    );
    for (const range of ranges) {
      const entry = entityMap.find((e) => e.key === String(range.key));
      if (!entry) continue;
      const { type, data } = entry.value as {
        type: string;
        data: Record<string, unknown>;
      };
      if (type === "MEDIA") {
        for (const item of (data.mediaItems ?? []) as { mediaId: string }[]) {
          const m = mediaEntities.find((e) => e.media_id === item.mediaId);
          const url = m ? mediaUrl(m) : null;
          if (!m || !url) continue;
          const kind = m.media_info.__typename === "ApiImage" ? "画像" : "動画";
          mediaCount[kind] = (mediaCount[kind] ?? 0) + 1;
          const label = `${kind}${mediaCount[kind]}`;
          items.push({
            list: false,
            type: "media",
            md: kind === "画像" ? `![${label}](${url})` : `[${label}](${url})`,
          });
        }
      } else if (type === "MARKDOWN") {
        const markdown = String(data.markdown ?? "");
        items.push({
          list: false,
          type: "code",
          md: markdown.startsWith("```") ? markdown : quote(markdown),
        });
      } else if (type === "TWEET") {
        const url = `${TWITTER_ROOT}/i/status/${String(data.tweetId ?? "")}`;
        items.push({ list: false, type: "tweet", md: `[埋め込みポスト](${url})` });
      } else {
        continue;
      }
      handledEntity = true;
      text = text.substring(0, range.offset) + text.substring(range.offset + range.length);
    }
    if (handledEntity || block.type === "atomic") continue;
    if (!text.trim()) continue;

    const body = inlineMarkdown(text, block, collectInlineLinks(block));
    const isList = LIST_TYPES.includes(block.type);
    switch (block.type) {
      case "header-one":
        items.push({ list: false, type: block.type, md: `## ${body.replace(/\n+/g, " ")}` });
        break;
      case "header-two":
        items.push({ list: false, type: block.type, md: `### ${body.replace(/\n+/g, " ")}` });
        break;
      case "blockquote":
        items.push({ list: false, type: block.type, md: quote(body) });
        break;
      case "unordered-list-item":
      case "ordered-list-item": {
        const marker = block.type === "ordered-list-item" ? `${orderedIndex}. ` : "- ";
        // 折り返した行も字下げして同じ項目に含める
        const indent = " ".repeat(marker.length);
        items.push({
          list: isList,
          type: block.type,
          md: wrapText(body, marker, indent),
        });
        break;
      }
      default:
        items.push({ list: false, type: block.type, md: wrapText(body) });
    }
  }

  let md = head;
  items.forEach((item, i) => {
    const prev = items[i - 1];
    md += item.list && prev?.list ? "\n" : "\n\n";
    md += item.md;
  });
  return md + "\n";
};
