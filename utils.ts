import fs from "node:fs";
import { MessageType, type Client } from "@fluxerjs/core";
import {
  NO_COMMENT,
  TWEET_IS_ERROR,
  TWEET_IS_NSFW,
  TWEET_IS_PROFILE,
  TWEET_IS_TWEET,
  TWITTER_DOMAIN_RAGEX,
  URL_REGEX,
} from "./constants.ts";
import type { FixTweetAPI, Message } from "./types.ts";

export const shuffleWord = (arr: string[]) => {
  let cumulativeWeight = 0;
  return (
    arr.find((_, i) => {
      cumulativeWeight += 1 / Math.pow(2, i);
      return (
        Math.random() *
          arr.reduce((acc, _, i) => acc + 1 / Math.pow(2, i), 0) <=
        cumulativeWeight
      );
    }) ?? ""
  );
};

/**
 * 返信・投稿のヘルパー。反応するときは「入力中…」を出す（死活確認を兼ねる）。
 * 呼び出し側ですでに withTyping で包んでいる場合は typing: false にする
 */
export const useMessage = (
  messageObj: Message,
  { typing = true }: { typing?: boolean } = {},
) => {
  const typed = <T>(fn: () => Promise<T>) =>
    typing ? withTyping(messageObj, fn) : fn();
  const reply = async (mes: string) =>
    typed(() => messageObj.reply(mes || NO_COMMENT));
  // Fluxer では message.channel が null になり得るので message.send を使う
  const post = async (mes: string | string[]) =>
    typed(() =>
      messageObj.send(
        (typeof mes === "string" ? mes : mes.join("\n")) || NO_COMMENT,
      ),
    );
  const instantPost = async (mes: string, replies: string[]) =>
    messageObj.content === mes && (await reply(shuffleWord(replies)));
  return { reply, post, instantPost, typed };
};

export const useTweet = async (
  url: string,
): Promise<
  | [typeof TWEET_IS_ERROR]
  | [typeof TWEET_IS_NSFW]
  | [typeof TWEET_IS_PROFILE, Exclude<FixTweetAPI["user"], undefined>]
  | [typeof TWEET_IS_TWEET, Exclude<FixTweetAPI["tweet"], undefined>]
> => {
  const res: FixTweetAPI | typeof TWEET_IS_ERROR | typeof TWEET_IS_NSFW =
    await (async () => {
      try {
        const u = new URL(url);
        const apiUrl =
          `https://${u.host}${u.pathname}`.replace(
            TWITTER_DOMAIN_RAGEX,
            "api.fxtwitter.com",
          ) + "/jp";
        const res = await fetch(apiUrl);
        if (res.status === 500) return TWEET_IS_NSFW;
        if (!res.ok) return TWEET_IS_ERROR;
        return await res.json();
      } catch {
        return TWEET_IS_ERROR;
      }
    })();
  if (!res) return [TWEET_IS_ERROR];
  if (res === TWEET_IS_ERROR) return [TWEET_IS_ERROR];
  if (res === TWEET_IS_NSFW) return [TWEET_IS_NSFW];
  if (!res?.tweet && res?.user) return [TWEET_IS_PROFILE, res.user];
  if (res?.tweet && !res?.user) return [TWEET_IS_TWEET, res.tweet];
  return [TWEET_IS_ERROR];
};

/** 「入力中…」表示は数秒で消えるので、この間隔で送り直す */
const TYPING_INTERVAL_MS = 8_000;

/**
 * fn を実行している間、発言のあったチャンネルに「入力中…」を出し続ける。
 * 表示に失敗しても本処理には影響させない。
 *
 * 「入力中…」は止める API がなく、ボットの投稿か時間切れでしか消えない。
 * そのため fn は投稿で終わる処理に限ること（削除やリアクションだけだと残り続ける）
 */
export const withTyping = async <T>(
  message: Message,
  fn: () => Promise<T>,
): Promise<T> => {
  const channel = await tryit(async () =>
    message.channel ?? (await message.resolveChannel()),
  );
  const type = () => (channel ? tryit(() => channel.sendTyping()) : null);
  // 最初の「入力中…」が届く前に投稿すると、投稿の後に入力中が出て残ってしまうので待つ
  await type();
  const timer = setInterval(type, TYPING_INTERVAL_MS);
  try {
    return await fn();
  } finally {
    clearInterval(timer);
  }
};

export const tryit = async <T>(
  fn: () => Promise<T>,
  err: (e: any) => void = () => {},
): Promise<T | null> => {
  try {
    return await fn();
  } catch (e) {
    err(e);
    return null;
  }
};

export const textToUrls = (text: string): string[] =>
  Array.from(text.matchAll(new RegExp(URL_REGEX, "g")), (match) => match[0]);

/** Markdown を添付ファイルにする（Fluxer ではテキストビューアで開ける） */
export const markdownFile = (name: string, markdown: string) => ({
  name,
  data: Buffer.from(markdown, "utf8"),
});

export const exportLog =(name: string, obj: object) =>
  fs.writeFileSync(`${name}.log`, JSON.stringify(obj, null, 2));

/** 通常の発言・返信以外（参加通知やピン留め通知など）か */
export const isSystemMessage = (message: Message) =>
  message.author.system ||
  (message.type !== MessageType.Default && message.type !== MessageType.Reply);

/** 転送されたメッセージか */
export const isForwarded = (message: Message) =>
  message.messageSnapshots.length > 0;

/** メッセージがボット自身へのメンションを含むか */
export const isMentioned = (client: Client, message: Message) =>
  client.user != null && message.mentions.some((u) => u.id === client.user?.id);

/** 返信先のメッセージを取得（返信でなければ null） */
export const fetchReferenced = async (
  client: Client,
  message: Message,
): Promise<Message | null> => {
  if (message.referencedMessage) return message.referencedMessage;
  const id = message.messageReference?.messageId;
  if (!id) return null;
  return client.channels.fetchMessage(
    message.messageReference?.channelId ?? message.channelId,
    id,
  );
};

export const getUser = async (client: Client, id: string) =>
  client.users.fetch(id);
export const getChannel = async (client: Client, id: string) =>
  client.channels.fetch(id);
export const getFromMessageUri = async (client: Client, uri: string) => {
  const [, , c, m] = uri.match(/\/channels\/(\d+)\/(\d+)\/(\d+)/) ?? [];
  if (!c || !m) throw new Error("URLが不正");
  return { message: await client.channels.fetchMessage(c, m) };
};
