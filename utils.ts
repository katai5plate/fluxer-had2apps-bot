import fs from "node:fs";
import { MessageType, type Client } from "@fluxerjs/core";
import { NO_COMMENT, URL_REGEX } from "./constants.ts";
import type { Message } from "./types.ts";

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

export const useMessage = (messageObj: Message) => {
  const reply = async (mes: string) => messageObj.reply(mes || NO_COMMENT);
  // Fluxer では message.channel が null になり得るので message.send を使う
  const post = async (mes: string | string[]) =>
    messageObj.send(
      (typeof mes === "string" ? mes : mes.join("\n")) || NO_COMMENT,
    );
  const instantPost = async (mes: string, replies: string[]) =>
    messageObj.content === mes && (await reply(shuffleWord(replies)));
  return { reply, post, instantPost };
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

export const exportLog = (name: string, obj: object) =>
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
