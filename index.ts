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
  EXPIRING_FILES_REFRESH_MS,
} from "./constants.ts";
import {
  createTracker,
  recordMessage,
  startupMediaCheck,
  writeReport,
} from "./tasks/expiringFiles.ts";
import { openMediaDB } from "./tasks/mediaDB.ts";
import type { Connect, PrivateValues } from "./types.ts";
import {
  getFromMessageUri,
  isForwarded,
  isMentioned,
  isSystemMessage,
  tryit,
} from "./utils.ts";

// 未移植: pixiv（本家側も工事中のため除外）

const client = new Client();

let privateValues: PrivateValues = {};
/** 添付ファイルの期限と追跡期間の記録 */
const media = openMediaDB();
const tracker = createTracker(media);
/** 再接続で Ready が再び来ても、起動時の確認は 1 回だけにする */
let mediaChecked = false;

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
    // 追跡期間は Ready から始める（この後の await の間に届く投稿も記録できるよう、最初に）
    const trackingStart = tracker.ready();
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

    // 消えそうな添付ファイルの一覧と、未追跡期間の確認（起動ごとに 1 回）。
    // y/n の入力待ちや調査で発言への反応を止めないよう、待たずに裏で走らせる
    if (!mediaChecked && GUILD_ID) {
      mediaChecked = true;
      startupMediaCheck(media, client, GUILD_ID, trackingStart).catch((e) =>
        console.error("添付ファイルの期限の確認に失敗", e),
      );
      // 一覧（ファイルと投稿）の定期更新。y/n の入力待ちとは関係なく回す
      setInterval(
        () => writeReport(media, client, GUILD_ID, tracker.currentStart()),
        EXPIRING_FILES_REFRESH_MS,
      );
    }
  });
  client.on(Events.Resumed, () => tracker.resumed());
  client.on(Events.ShardDisconnect, () => tracker.disconnected());
  // 通信エラー（WebSocket error など）。受け取らないと Node が例外として投げてプロセスごと落ちる。
  // ライブラリはこの後で自動的に接続し直すので、ここではログだけ出す
  // （詳細はライブラリが「gateway error」としてすでに出している）
  client.on(Events.Error, (e) => console.error("接続エラー（自動で接続し直します）:", e.message));
  // 通信エラーのときは ShardDisconnect が来ないまま接続し直すので、ここで切断扱いにする。
  // そうしないと、つながっていない間も追跡期間が延び続けて、取りこぼしに気づけない
  client.on(Events.ShardError, () => tracker.disconnected());

  // 添付ファイルの記録。ボット・自分・転送の投稿の添付も消えるので、下の振り分けとは別に全部記録する
  const recordSafely = (fn: () => void) =>
    tryit(async () => fn(), (e) => console.error("添付ファイルの記録に失敗", e));
  client.on(Events.MessageCreate, (message) =>
    recordSafely(() => {
      tracker.beat();
      recordMessage(media, GUILD_ID, message);
    }),
  );
  client.on(Events.MessageUpdate, (_old, message) =>
    recordSafely(() => {
      // 取得しきれていない（partial な）投稿は添付がわからないので、記録を変えない
      if (!message.partial) recordMessage(media, GUILD_ID, message);
    }),
  );
  client.on(Events.MessageDelete, (message) =>
    recordSafely(() => media.deleteMessage(message.id)),
  );
  client.on(Events.MessageDeleteBulk, ({ ids }) =>
    recordSafely(() => ids.forEach((id) => media.deleteMessage(id))),
  );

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
