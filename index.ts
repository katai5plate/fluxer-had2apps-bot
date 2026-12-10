import fs from "node:fs";
import http from "node:http";
import { Client, Events } from "@fluxerjs/core";
import cc from "./chats/cc.ts";
import exception from "./chats/exception.ts";
import fluxer from "./chats/fluxer/index.ts";
import maou from "./chats/maou.ts";
import prefix from "./chats/prefix/index.ts";
import random from "./chats/random.ts";
import remove from "./chats/remove.ts";
import shop from "./chats/shop.ts";
import shuzo from "./chats/shuzo.ts";
import twitter from "./chats/twitter/index.ts";
import {
  BOT_TOKEN,
  GUILD_ID,
  PLAYING_ON,
  PRIVATE_VALUES_LOCATIONS,
} from "./constants.ts";
import type { Connect, PrivateValues } from "./types.ts";
import {
  getFromMessageUri,
  isForwarded,
  isMentioned,
  isSystemMessage,
} from "./utils.ts";

// 未移植: pixiv（本家側も工事中のため除外）

const client = new Client();

let privateValues: PrivateValues = {};

const loadPrivateValues = async (): Promise<PrivateValues> => {
  const raws = await Promise.all(
    PRIVATE_VALUES_LOCATIONS.map(async (loc) => {
      const { message } = await getFromMessageUri(client, loc);
      const raw = message.content.match(/```(?:\w+\n)?([\s\S]+?)```/)?.[1];
      if (!raw) {
        console.error("設定値が不正", loc, message.content);
        throw new Error("設定値が不正");
      }
      try {
        return JSON.parse(raw.trim()) as Record<string, unknown>;
      } catch (e) {
        console.error(e, loc, message.content);
        throw new Error("JSONが不正");
      }
    }),
  );

  fs.writeFileSync("./private-values-raws.log", JSON.stringify(raws, null, 2));

  const merged: Record<string, unknown> = {};
  for (const obj of raws) {
    for (const [rawKey, value] of Object.entries(obj)) {
      const key = rawKey.split("+")[0];
      const existing = merged[key];
      if (Array.isArray(existing) && Array.isArray(value)) {
        merged[key] = [...existing, ...value];
      } else if (
        existing !== null &&
        typeof existing === "object" &&
        !Array.isArray(existing) &&
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value)
      ) {
        merged[key] = { ...existing, ...(value as object) };
      } else {
        merged[key] = value;
      }
    }
  }

  const users = merged["USERS"] as Record<string, string> | undefined;
  const resolveAlias = (v: string): string => {
    if (!v.startsWith("@")) return v;
    const alias = v.slice(1);
    const id = Object.entries(users ?? {}).find(
      ([, name]) => name === alias,
    )?.[0];
    if (!id) console.warn(`USERS に "${alias}" が見つかりません`);
    return id ?? v;
  };
  const resolveAliasesDeep = (value: unknown): unknown => {
    if (typeof value === "string") return resolveAlias(value);
    if (Array.isArray(value)) return value.map(resolveAliasesDeep);
    if (value !== null && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value as object).map(([k, v]) => [
          resolveAlias(k),
          resolveAliasesDeep(v),
        ]),
      );
    return value;
  };

  return Object.fromEntries(
    Object.entries(merged).map(([k, v]) =>
      k === "USERS" ? [k, v] : [k, resolveAliasesDeep(v)],
    ),
  );
};

try {
  if (!BOT_TOKEN) {
    console.log("BOT_TOKEN is not defined!");
    process.exit(0);
  }

  http
    .createServer((_, res) => {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bot is ONLINE!");
    })
    .listen(3567);

  client.on(Events.Ready, async () => {
    console.log("Bot is running!\n");
    // Fluxer は Discord 式の activities（Playing ○○）を表示せず、カスタムステータスを表示する。
    // setPresence の内容は再接続時にも送り直される（client.options.presence に保存される）
    client.user?.setPresence({
      status: "online",
      customStatus: { text: PLAYING_ON, emojiName: "🎮" },
    });

    if (PRIVATE_VALUES_LOCATIONS.length > 0) {
      try {
        privateValues = await loadPrivateValues();
        console.log({ PRIVATE_VALUES_LOCATIONS, privateValues });
      } catch (e) {
        console.error("PrivateValues の読み込みに失敗", e);
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (
      message.author.id === client.user?.id ||
      message.author.bot ||
      isSystemMessage(message)
    )
      return;
    // 転送時挙動
    if (isForwarded(message)) return;

    const connect: Connect = {
      message,
      client,
      guild: client.guilds.get(GUILD_ID) ?? null,
    };

    try {
      // メンション時のメッセージ
      if (isMentioned(client, message)) {
        await maou(connect, privateValues);
      }
      // 返信しないリストに入っていないユーザーの発言
      if (
        !privateValues.NO_REPLY_USER_IDS?.find((id) => id === message.author.id)
      ) {
        await random(connect, privateValues);
      }
      // 全ユーザー向け ------------
      // Twitter 展開
      await twitter(connect, privateValues);
      // Fluxer 投稿の展開（Fluxer 限定機能）
      await fluxer(connect, privateValues);
      // アフィリンク
      await shop(connect, privateValues);
      // POSTED BY への返信
      await cc(connect, privateValues);
      // 松岡修造
      await shuzo(connect, privateValues);
      // 指示者と同じ人限定で bot の発言を消せる機能
      await remove(connect, privateValues);
      // プレフィックスコマンド
      await prefix(connect, privateValues);
    } catch (e) {
      await exception({ ...connect, error: e as Error }, privateValues);
    }
  });

  await client.login(BOT_TOKEN);
} catch (e) {
  console.log(e);
}
