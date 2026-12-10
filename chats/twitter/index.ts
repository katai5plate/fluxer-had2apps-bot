import {
  MESSAGE_MAX_LENGTH,
  TWEET_IS_ERROR,
  TWEET_IS_NSFW,
  TWEET_IS_PROFILE,
  TWEET_IS_TWEET,
  TWITTER_DOMAIN_RAGEX,
  TWITTER_REGEX,
} from "../../constants.ts";
import {
  textToUrls,
  tryit,
  useMessage,
  useTweet,
  withTyping,
} from "../../utils.ts";
import type {
  ChatFunction,
  FixTweetAPIArticle,
  FixTweetAPITweet,
  Message,
} from "../../types.ts";
import {
  articleToMarkdown,
  quote as quoteMarkdown,
  toFileName,
  wrapText,
} from "./toMarkdown.ts";
import {
  offLink,
  codeBlock,
  postedBy,
  tweetStatus,
  snsUser,
  link,
  code,
  bold,
} from "../../snippet.ts";
import { pollTexts } from "./pollTexts.ts";
import { mediaTexts } from "./mediaTexts.ts";

/**
 * Grok の翻訳があればそれを、なければ原文を返す。
 * Grok 失敗時の代替翻訳（provider: "bing" など）は使わない。
 */
const translatedText = (tweet: FixTweetAPITweet) =>
  tweet.translation?.provider === "grok" && tweet.translation.text?.trim()
    ? tweet.translation.text
    : tweet.text;

/** 本文が記事URLだけのポスト */
const ARTICLE_URL_REGEX = /^https:\/\/(x|twitter)\.com\/i\/article\/\d+$/;

/** 処理中に同じポストが再送信されたときに返す言葉 */
const WAITING_MESSAGE = "今やってる。まってて";

/**
 * 展開処理中のポスト（チャンネル ID + ポストの識別子）と、
 * その間に出した「今やってる。まってて」の投稿（成功時に消す）
 */
const inProgress = new Map<string, Message[]>();

/** 同じポストかを判定するキー。ドメイン違いやクエリ違いは同じものとみなす */
const workKey = (message: Message) => {
  const url = message.content.trim();
  const id =
    url.match(/\/status\/(\d+)/)?.[1] ??
    url
      .replace(/\?.*$/, "")
      .replace(/^https:\/\/(twitter|x)\.com/, "")
      .replace(/\/$/, "")
      .toLowerCase();
  return `${message.channelId}:${id}`;
};

/** Markdown を添付ファイルにする（Fluxer ではテキストビューアで開ける） */
const markdownFile = (name: string, markdown: string) => ({
  name,
  data: Buffer.from(markdown, "utf8"),
});

/** 記事ポストを「ヘッダーはテキスト、本文は Markdown ファイル」で投稿する */
const postArticle = async (
  message: Message,
  tweet: FixTweetAPITweet,
  article: FixTweetAPIArticle,
) => {
  const markdown = articleToMarkdown(article, {
    authorName: tweet.author.name,
    screenName: tweet.author.screen_name,
    url: tweet.url,
  });
  const coverUrl = article.cover_media?.media_info.original_img_url;

  await message.send({
    content: [
      postedBy(message.author),
      `${offLink(tweet.url)} ${codeBlock([
        snsUser(tweet.author.name, tweet.author.screen_name),
        `📰 ${article.title}`,
        tweetStatus(tweet),
      ])}`,
      ...(coverUrl ? [link("カバー", coverUrl)] : []),
    ].join("\n"),
    files: [markdownFile(toFileName(article.title, "article"), markdown)],
  });
};

/** 長文ポストの本文を Markdown にする */
const tweetToMarkdown = (tweet: FixTweetAPITweet) => {
  const lines = [
    `# ${tweet.author.name} (@${tweet.author.screen_name})`,
    "",
    tweet.url,
    "",
    wrapText(translatedText(tweet)),
  ];
  const poll = pollTexts(tweet.poll).filter(Boolean);
  if (poll.length) lines.push("", wrapText(poll.join("\n")));
  const { quote } = tweet;
  if (quote) {
    const quoteBody = quote.article
      ? `📰 ${quote.article.title}\n${quote.article.preview_text}`
      : translatedText(quote);
    lines.push(
      "",
      `> **${quote.author.name} (@${quote.author.screen_name})**`,
      ">",
      quoteMarkdown(quoteBody),
    );
  }
  return lines.join("\n") + "\n";
};

type TweetResult = Exclude<
  Awaited<ReturnType<typeof useTweet>>,
  [typeof TWEET_IS_ERROR]
>;

const expand = async (message: Message, [tweetType, tweet]: TweetResult) => {
  // 「入力中…」は呼び出し元（chat）で展開全体を包んで出している
  const { post } = useMessage(message, { typing: false });

  if (tweetType === TWEET_IS_NSFW) {
    const nsfwPost = await post(
      [
        postedBy(message.author),
        message.content
          .replace(TWITTER_DOMAIN_RAGEX, "twitter.com")
          .replace(/\?.+$/, ""),
      ].join("\n"),
    );
    await message.delete();
    return await nsfwPost.react("🔞");
  }

  if (tweetType === TWEET_IS_PROFILE) {
    const urls = textToUrls(tweet.description);
    await post([
      postedBy(message.author),
      offLink(tweet.url),
      bold(`${tweet.name} ${code(`@${tweet.screen_name}`)} (${tweet.id})`),
      codeBlock(tweet.description) +
        codeBlock([
          `| フォロワー: ${tweet.followers || "不明"}`,
          `| フォロー: ${tweet.following || "不明"}`,
          `| ツイート: ${tweet.tweets || "不明"}`,
          `| いいね: ${tweet.likes || "不明"}`,
          `| 場所: ${tweet.location || "なし"}`,
          `| 利用開始: ${new Date(tweet.joined).toLocaleString()}`,
          `| 誕生日: ${
            tweet.birthday
              ? `${tweet.birthday.month} 月 ${tweet.birthday.day} 日`
              : "不明"
          }`,
        ]),
      `WEBサイト: ${
        tweet.website
          ? link(tweet.website.display_url, tweet.website.url)
          : "なし"
      }`,
      [
        tweet.avatar_url ? link("サムネ", tweet.avatar_url) : "",
        tweet.banner_url ? link("背景", tweet.banner_url) : "",
      ].join(" "),
      ...(urls.length ? ["リンク：", ...urls] : []),
    ]);
    await message.delete();
    return;
  }

  // 記事ポスト：本文を画像にして投稿
  if (tweetType === TWEET_IS_TWEET && tweet.article?.content?.blocks?.length) {
    await postArticle(message, tweet, tweet.article);
    await message.delete();
    return;
  }

  // 記事だが本文データが取れなかったものは fxtwitter に任せる
  if (
    tweetType === TWEET_IS_TWEET &&
    (tweet.article || ARTICLE_URL_REGEX.test(tweet.text.trim()))
  ) {
    await post([
      postedBy(message.author),
      tweet.url.replace(TWITTER_DOMAIN_RAGEX, "fxtwitter.com"),
    ]);
    await message.delete();
    return;
  }

  if (tweetType === TWEET_IS_TWEET) {
    let mainTexts: string[] = [translatedText(tweet)];
    let mediaPreviewTexts: string[] = [];
    const { poll, quote } = tweet;

    // 投票がある
    mainTexts = [...mainTexts, ...pollTexts(poll)];

    // メディアがある
    mediaPreviewTexts = [...mediaPreviewTexts, ...mediaTexts(tweet.media)];

    // 引用がある
    if (quote) {
      mainTexts.push(
        `| ${snsUser(quote.author.name, quote.author.screen_name)}`,
      );
      // 引用が記事なら、本文（記事URLだけ）の代わりにタイトルと冒頭を出す
      const quoteLines = quote.article
        ? [`📰 ${quote.article.title}`, ...quote.article.preview_text.split(/\n/g)]
        : translatedText(quote).split(/\n/g);
      for (const text of quoteLines) {
        mainTexts.push(`| ${text}`);
      }
      if (quote.media) {
        mediaPreviewTexts = [
          ...mediaPreviewTexts,
          "引用:",
          ...mediaTexts(quote.media),
        ];
      }
    }

    // URLが添付されている
    const urls = textToUrls(mainTexts.join("\n"));
    if (urls.length) {
      mediaPreviewTexts = [...mediaPreviewTexts, "シェア:", ...urls];
    }

    const codeBlockContent = [
      snsUser(tweet.author.name, tweet.author.screen_name),
      ...mainTexts,
      tweetStatus(tweet),
    ];
    const textMessage = [
      postedBy(message.author),
      `${offLink(tweet.url)} ${codeBlock(codeBlockContent)}`,
      ...mediaPreviewTexts,
    ].join("\n");

    if (textMessage.length <= MESSAGE_MAX_LENGTH) {
      await post(textMessage);
    } else {
      // 長すぎる本文は Markdown ファイルにして添付する
      await message.send({
        content: [
          postedBy(message.author),
          `${offLink(tweet.url)} ${codeBlock([
            snsUser(tweet.author.name, tweet.author.screen_name),
            tweetStatus(tweet),
          ])}`,
          ...mediaPreviewTexts,
        ].join("\n"),
        files: [
          markdownFile(
            toFileName(
              `${tweet.author.screen_name}-${tweet.id}`,
              "tweet",
            ),
            tweetToMarkdown(tweet),
          ),
        ],
      });
    }
    await message.delete();
    return;
  }
};

const chat: ChatFunction = async ({ message }) => {
  if (!TWITTER_REGEX.test(message.content)) return;

  // 展開中に同じポストが貼られたら、それを消して待つよう伝える
  const key = workKey(message);
  const notices = inProgress.get(key);
  if (notices) {
    notices.push(
      await message.send(`<@${message.author.id}> ${WAITING_MESSAGE}`),
    );
    await message.delete();
    return;
  }

  inProgress.set(key, []);
  try {
    const result = await useTweet(message.content);
    // 取得失敗は❌を付けるだけで投稿しない。「入力中…」は投稿でしか消えないので出さない
    if (result[0] === TWEET_IS_ERROR) {
      await message.react("❌");
    } else {
      await withTyping(message, () => expand(message, result));
    }
    // 成功したら「まってて」はもう不要なので消す
    for (const notice of inProgress.get(key) ?? [])
      await tryit(() => notice.delete());
  } finally {
    inProgress.delete(key);
  }
};

export default chat;
