import fs from "node:fs";
import readline from "node:readline/promises";
import {
  Message as FluxerMessage,
  type Client,
  type MessageSearchOptions,
} from "@fluxerjs/core";
import {
  EXPIRING_FILES_PATH,
  EXPIRING_FILES_POST_URL,
  EXPIRY_WARN_DAYS,
  FLUXER_MESSAGE_REGEX,
  FLUXER_ORIGIN,
  MESSAGE_MAX_LENGTH,
} from "../constants.ts";
import type { Message } from "../types.ts";
import { tryit } from "../utils.ts";
import { findGaps, type AttachmentRow, type MediaDB, type Range } from "./mediaDB.ts";

/**
 * Fluxer の添付ファイルは永続しない。ファイルサイズで決まる期間が過ぎると消える
 * （小さいほど長持ち。期限が近いときに誰かが投稿を見ると延長されるが、サイズで決まる上限は超えない）。
 * https://fluxer.app/help/attachment-expiry
 *
 * 毎回全履歴を調べるとサーバーの負担になるので、
 * - 稼働中は、届いた投稿の添付をその場で SQLite に記録する
 * - 稼働していた期間（追跡期間）も記録し、起動時に「追跡できていない期間」があれば調べるか聞く。
 *   調べるときはチャンネルを巡回せず、サーバー内検索で期間内の添付付き投稿だけを取る
 * - 一覧を書き出す前に、期限の近いものだけ取り直す（誰かが見ると期限が延びるため）
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** 追跡期間の終わりを更新する間隔 */
export const HEARTBEAT_MS = 60_000;

// ---------- 投稿 → 記録 ----------

/** Fluxer の ID（スノーフレーク）から作成日時を求める。エポックは 2015-01-01 */
const FLUXER_EPOCH = 1420070400000n;
export const snowflakeToTime = (id: string) =>
  Number((BigInt(id) >> 22n) + FLUXER_EPOCH);
export const timeToSnowflake = (ms: number) =>
  ((BigInt(Math.max(0, Math.floor(ms))) - FLUXER_EPOCH) << 22n).toString();

const channelNameOf = (client: Client, channelId: string) => {
  const c = client.channels.get(channelId) as { name?: string | null } | undefined;
  return c?.name ?? channelId;
};

/** 投稿に含まれる添付（転送された投稿の中の添付を含む）を記録用の行にする */
export const toRows = (message: Message, channelName: string): AttachmentRow[] => {
  const base = {
    message_id: message.id,
    channel_id: message.channelId,
    channel_name: channelName,
    author: message.author.username,
    posted_at: message.createdAt.getTime(),
  };
  const files = [
    ...[...message.attachments.values()].map((a) => ({ a, forwarded: 0 })),
    ...message.messageSnapshots.flatMap((s) =>
      s.attachments.map((a) => ({ a, forwarded: 1 })),
    ),
  ];
  return files.map(({ a, forwarded }) => ({
    ...base,
    attachment_id: a.id,
    filename: a.filename,
    size: a.size,
    expires_at: a.expiresAt?.getTime() ?? null,
    expired: a.expired ? 1 : 0,
    forwarded,
  }));
};

/** 届いた投稿・編集された投稿を記録する（対象サーバーの投稿だけ） */
export const recordMessage = (media: MediaDB, guildId: string, message: Message) => {
  if (message.guildId !== guildId) return;
  media.replaceMessage(
    message.id,
    toRows(message, channelNameOf(message.client, message.channelId)),
  );
};

// ---------- 追跡期間 ----------

/**
 * 投稿を取りこぼさずに見ている期間を記録する。
 * Ready（接続し直し）のたびに新しい期間を始める。切断中に起きたことは届かないので、
 * 切断から次の Ready までは追跡できていない期間になる。Resumed は取りこぼしを再送してくれるので続けてよい
 */
export const createTracker = (media: MediaDB) => {
  let rangeId: number | null = null;
  let rangeStart = Date.now();
  let connected = false;
  const beat = () => {
    if (connected && rangeId !== null) media.extendRange(rangeId, Date.now());
  };
  setInterval(beat, HEARTBEAT_MS).unref();
  return {
    /** Ready：新しい追跡期間を始め、その開始時刻を返す */
    ready: () => {
      const now = Date.now();
      rangeId = media.startRange(now);
      rangeStart = now;
      connected = true;
      return now;
    },
    /** 今の追跡期間の開始時刻（定期更新で、未追跡の期間を求めるのに使う） */
    currentStart: () => rangeStart,
    resumed: () => {
      connected = true;
      beat();
    },
    disconnected: () => {
      beat();
      connected = false;
    },
    /** 投稿が届いた＝つながっている */
    beat,
  };
};

// ---------- 追跡できていない期間を調べる ----------

/**
 * サーバー内検索（POST /search/messages）で、期間内の「添付ファイルのある投稿」だけを取る。
 * GUI のサーバー内検索と同じで、チャンネル数に関係なく、ヒットした投稿の数だけ API を呼ぶ。
 * https://docs.fluxer.app/api-reference/search/search-messages
 *
 * - ボットは scope: current（context_guild_id のサーバー）だけ使える
 * - 1 ページ 25 件、page は 400 まで（1 回の検索で 1 万件まで）。超えたら、取れた一番古い投稿 ID を
 *   次の max_id にして検索し直す
 * - 回数制限は 10 秒に 20 回。POST はライブラリがリトライしないので、間隔を空けて呼び、429 なら待ってやり直す
 * - インデックスが未作成のチャンネルがあると { indexing: true } が返る。待って再試行する
 * - min_id / max_id は秒単位で比べられることがあるので、期間を前後 1 秒広げて取り、記録時に期間で絞る
 */
const SEARCH_PAGE_SIZE = 25;
/** 検索の待ち時間など。テストで短くできるよう変更可能にしてある（本番では変えない） */
export const SEARCH_TUNING = {
  /** page の上限（API の上限が 400） */
  maxPage: 400,
  /** 10 秒に 20 回の制限に収まる間隔 */
  intervalMs: 550,
  /** インデックス作成中と言われた直後の 1 回目の待ち時間（小さい範囲ならすぐ終わることがあるので短く） */
  indexingFirstWaitMs: 1_000,
  /** 2 回目以降の待ち時間 */
  indexingWaitMs: 5_000,
};
/** 待つ回数の上限（5 秒 × 60 回 = 最大 5 分。初回はチャンネルが多いぶん時間がかかりうる） */
const INDEXING_RETRIES = 60;
/** 添付のある投稿（file）と、転送（snapshot。転送の中の添付は file に含まれない可能性があるので別に取る） */
const SEARCH_HAS = ["file", "snapshot"] as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** API エラーの HTTP ステータス（ライブラリのエラーは元のエラーを cause に持つ） */
const statusOf = (e: unknown): number | undefined => {
  const err = e as { statusCode?: unknown; cause?: { statusCode?: unknown } } | null;
  const code = err?.statusCode ?? err?.cause?.statusCode;
  return typeof code === "number" ? code : undefined;
};

class IndexingError extends Error {}

/** 進捗の表示を出す間隔（これより短い間隔では、5% 進むまで出さない） */
const PROGRESS_INTERVAL_MS = 10_000;

/** 「何を何％やっているか」をログに出す。5% 進むか、10 秒たつごとに出す */
export const createProgress = (label: string, total: number) => {
  let done = 0;
  let shownPct = -1;
  let shownAt = 0;
  const show = () => {
    const pct = total ? Math.min(100, Math.floor((done / total) * 100)) : 100;
    shownPct = pct;
    shownAt = Date.now();
    console.log(`${label}: ${done}/${total} 件（${pct}%）`);
  };
  return {
    add: (n: number) => {
      done += n;
      const pct = total ? Math.floor((done / total) * 100) : 100;
      if (pct >= shownPct + 5 || Date.now() - shownAt >= PROGRESS_INTERVAL_MS)
        show();
    },
    /** 最後に必ず 100% を出す（もう出していれば出さない） */
    finish: () => {
      done = Math.max(done, total);
      if (shownPct < 100) show();
    },
  };
};

/** 検索を 1 回呼ぶ。間隔を空け、429 なら待ってやり直し、インデックス作成中なら待って再試行する */
const createSearcher = (client: Client) => {
  let last = 0;
  const call = async (options: MessageSearchOptions) => {
    for (let indexing = 0; ; ) {
      const wait = last + SEARCH_TUNING.intervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let res: Awaited<ReturnType<Client["searchMessages"]>>;
      try {
        res = await client.searchMessages(options);
      } catch (e) {
        if (statusOf(e) !== 429) throw e;
        const retryAfter = (e as { retryAfter?: number }).retryAfter ?? 5;
        await sleep(retryAfter * 1000);
        continue;
      }
      if (!("indexing" in res)) return res;
      if (++indexing > INDEXING_RETRIES) throw new IndexingError();
      const waitMs =
        indexing === 1
          ? SEARCH_TUNING.indexingFirstWaitMs
          : SEARCH_TUNING.indexingWaitMs;
      console.log(
        `検索インデックスの作成中。${waitMs / 1000} 秒後に再試行（${indexing}/${INDEXING_RETRIES}）`,
      );
      await sleep(waitMs);
    }
  };
  return call;
};

/** 1 つの期間・1 種類（file / snapshot）を、新しい順に最後まで取って記録する */
const searchGap = async (
  media: MediaDB,
  client: Client,
  search: ReturnType<typeof createSearcher>,
  /** 記録した添付（同じ投稿が「添付あり」と「転送」の両方でヒットしても 1 回と数える） */
  seen: Set<string>,
  guildId: string,
  gap: Range,
  has: (typeof SEARCH_HAS)[number],
  label: string,
) => {
  const minId = timeToSnowflake(gap.from - 1000);
  let maxId = timeToSnowflake(gap.to + 1000);
  let refetched = 0;
  // 全体の件数は最初の検索結果の total で決まる（1 万件超えで検索し直しても、分母は変えない）
  let progress: ReturnType<typeof createProgress> | null = null;
  const done = () => {
    progress?.finish();
    return { refetched };
  };
  for (;;) {
    let oldestId: string | null = null;
    let page = 1;
    for (; page <= SEARCH_TUNING.maxPage; page++) {
      const res = await search({
        contextGuildId: guildId,
        minId,
        maxId,
        has: [has],
        hitsPerPage: SEARCH_PAGE_SIZE,
        page,
        sortBy: "timestamp",
        sortOrder: "desc",
        includeNsfw: true,
      });
      progress ??= createProgress(label, res.total);
      const names = new Map(res.channels.map((c) => [c.id, c.name ?? c.id]));
      const messages = res.messages.map((data) => new FluxerMessage(client, data));
      for (const m of messages) {
        const t = m.createdAt.getTime();
        if (t < gap.from || t > gap.to) continue;
        let rows = toRows(m, names.get(m.channelId) ?? m.channelId);
        // 検索結果に期限が入っていなければ、投稿を取り直す（1 件ずつなので遅い）
        if (rows.some((r) => r.expires_at === null)) {
          const full = await tryit(() =>
            client.channels.fetchMessage(m.channelId, m.id),
          );
          if (full) {
            rows = toRows(full, names.get(m.channelId) ?? m.channelId);
            refetched++;
          }
        }
        media.replaceMessage(m.id, rows);
        for (const r of rows) seen.add(`${r.message_id}:${r.attachment_id}`);
      }
      progress.add(messages.length);
      if (messages.length) oldestId = messages.at(-1)!.id;
      if (messages.length < SEARCH_PAGE_SIZE) return done();
    }
    // 1 万件を超えた：取れた一番古い投稿より前を、検索し直す
    if (!oldestId) return done();
    console.log(`${label}: 1 万件を超えたので、続きを検索し直します`);
    maxId = oldestId;
  }
};

/** 追跡できていない期間をサーバー内検索で調べ、終わった期間を追跡済みにする */
export const scanGaps = async (
  media: MediaDB,
  client: Client,
  guildId: string,
  gaps: Range[],
) => {
  const started = Date.now();
  const search = createSearcher(client);
  const seen = new Set<string>();
  let refetched = 0;
  let unfinished = 0;
  console.log(`未追跡期間の調査を開始: ${gaps.length} 期間`);
  for (const [i, gap] of gaps.entries()) {
    const period = `[期間 ${i + 1}/${gaps.length} ${formatDate(gap.from)} 〜 ${formatDate(gap.to)}]`;
    try {
      for (const has of SEARCH_HAS) {
        const kind = has === "file" ? "添付ありの投稿" : "転送された投稿";
        const r = await searchGap(
          media,
          client,
          search,
          seen,
          guildId,
          gap,
          has,
          `${period} ${kind}`,
        );
        refetched += r.refetched;
      }
      media.addRange(gap);
    } catch (e) {
      // 調べきれなかった期間は追跡済みにしない（次回また聞く）
      unfinished++;
      if (e instanceof IndexingError)
        console.error("検索インデックスの作成が終わらないので、この期間は次回に回します");
      else console.error("未追跡期間の調査に失敗", e);
    }
  }
  console.log(
    `✅ 未追跡期間の調査が完了しました: ${gaps.length} 期間、添付 ${seen.size} 件、${Math.round((Date.now() - started) / 1000)} 秒` +
      (refetched ? `（期限が検索結果に無く、${refetched} 件を取り直した）` : "") +
      (unfinished ? `（${unfinished} 期間は失敗したので、次回また聞きます）` : ""),
  );
};

// ---------- 期限の取り直しと一覧 ----------

const isNotFound = (e: unknown) =>
  (e as { code?: string } | null)?.code === "MESSAGE_NOT_FOUND";

/**
 * 期限の近い添付がある投稿だけ取り直す（誰かが見ると期限が延びるため、記録が古い可能性がある）。
 * 投稿が消えていたら記録も消す。通信エラーなどでは記録を残す
 */
export const refreshCandidates = async (
  media: MediaDB,
  client: Client,
  guildId: string,
  now = Date.now(),
) => {
  const targets = media.candidates(now + EXPIRY_WARN_DAYS * DAY_MS);
  const progress = createProgress("期限の近い添付の取り直し", targets.length);
  for (const { message_id, channel_id } of targets) {
    progress.add(1);
    try {
      const m = await client.channels.fetchMessage(channel_id, message_id);
      recordMessage(media, guildId, m);
    } catch (e) {
      if (isNotFound(e)) media.deleteMessage(message_id);
      else console.error(`添付の期限の取り直しに失敗 ${channel_id}/${message_id}`, e);
    }
  }
  if (targets.length) progress.finish();
  return targets.length;
};

const formatDate = (ms: number) =>
  new Date(ms).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.ceil(bytes / 1024)}KB`;

/** 期間の長さを読みやすく（1 日以上は日、未満は時間・分） */
export const formatDuration = (ms: number) =>
  ms >= DAY_MS
    ? `${(ms / DAY_MS).toFixed(1)} 日`
    : ms >= 60 * 60 * 1000
      ? `${(ms / 3600000).toFixed(1)} 時間`
      : `${Math.max(1, Math.round(ms / 60000))} 分`;

const messageUrl = (guildId: string, r: AttachmentRow) =>
  `${FLUXER_ORIGIN}/channels/${guildId}/${r.channel_id}/${r.message_id}`;

const daysLeft = (r: AttachmentRow, now: number) =>
  Math.max(0, Math.ceil((r.expires_at! - now) / DAY_MS));

/** 一覧の材料（期限の近い順に並べた「もうすぐ消える」と、期限切れの件数など） */
const summarize = (rows: AttachmentRow[], gaps: Range[], now: number) => {
  const limit = now + EXPIRY_WARN_DAYS * DAY_MS;
  const soon = rows
    .filter((r) => !r.expired && r.expires_at !== null && r.expires_at <= limit)
    .sort((a, b) => a.expires_at! - b.expires_at!);
  return {
    total: rows.length,
    soon,
    within7: soon.filter((r) => r.expires_at! <= now + 7 * DAY_MS).length,
    // 新しく投稿されたものから並べる
    expired: rows
      .filter((r) => r.expired)
      .sort((a, b) => b.posted_at - a.posted_at),
    untracked: gaps.length
      ? `${formatDuration(gaps.reduce((sum, g) => sum + g.to - g.from, 0))}（${gaps.length} 期間。この間の添付は一覧に入っていない）`
      : "なし",
  };
};

/** 一覧の Markdown を作る（ファイルと、投稿の添付に使う） */
export const createExpiringFilesDoc = (
  guildId: string,
  rows: AttachmentRow[],
  gaps: Range[],
  now = Date.now(),
) => {
  const s = summarize(rows, gaps, now);
  const item = (head: string, r: AttachmentRow) =>
    [
      `- ${head}`,
      `  - ${r.filename}（${formatSize(r.size)}）${r.forwarded ? " ※転送" : ""}`,
      `  - #${r.channel_name} @${r.author} ${formatDate(r.posted_at)}`,
      `  - ${messageUrl(guildId, r)}`,
    ].join("\n");
  return [
    "# 消えそうな添付ファイル",
    "",
    `作成日時: ${formatDate(now)}`,
    `記録済みの添付ファイル: ${s.total} 件`,
    `未追跡の期間: ${s.untracked}`,
    "",
    `## ${EXPIRY_WARN_DAYS} 日以内に消える（${s.soon.length} 件）`,
    "",
    ...(s.soon.length
      ? s.soon.map((r) =>
          item(`残り ${daysLeft(r, now)} 日（${formatDate(r.expires_at!)}）`, r),
        )
      : ["なし"]),
    "",
    `## 期限切れ（${s.expired.length} 件）`,
    "",
    ...(s.expired.length ? s.expired.map((r) => item("期限切れ", r)) : ["なし"]),
    "",
  ].join("\n");
};

/**
 * 一覧の投稿の本文（2000 文字まで）。要約のあとに、期限の近い順に入るだけ載せる。
 * ファイルは添付しない（添付も期限付きの添付ファイルなので、それ自体が一覧に載ってしまう）。
 * リンクは <> で囲んでプレビューを出さない
 */
export const createExpiringFilesPost = (
  guildId: string,
  rows: AttachmentRow[],
  gaps: Range[],
  now = Date.now(),
) => {
  const s = summarize(rows, gaps, now);
  const head = [
    `**消えそうな添付ファイル**（${formatDate(now)} 更新）`,
    `- ${EXPIRY_WARN_DAYS} 日以内に消える: ${s.soon.length} 件（うち 7 日以内 ${s.within7} 件）`,
    `- 期限切れ: ${s.expired.length} 件`,
    `- 記録済み: ${s.total} 件`,
    `- 未追跡の期間: ${s.untracked}`,
  ].join("\n");
  if (!s.soon.length) return head;

  const foot = (shown: number) =>
    shown < s.soon.length
      ? `\n…ほか ${s.soon.length - shown} 件（文字数の上限のため省略）`
      : "";
  const lines = s.soon.map(
    (r) =>
      `- あと ${daysLeft(r, now)} 日 ${r.filename}（${formatSize(r.size)}） #${r.channel_name} <${messageUrl(guildId, r)}>`,
  );
  // 2000 文字に収まるだけ、期限の近い順に載せる（省略の注記の分も空けておく）
  let body = `${head}\n\n**期限の近い順**`;
  let shown = 0;
  for (const line of lines) {
    const next = `${body}\n${line}`;
    if ((next + foot(shown + 1)).length > MESSAGE_MAX_LENGTH) break;
    body = next;
    shown++;
  }
  return body + foot(shown);
};

/** 一覧の投稿（alexo? post で作ったボット自身の投稿）の本文を書き換える */
const updateExpiringFilesPost = async (client: Client, content: string) => {
  const [, , channelId, messageId] =
    EXPIRING_FILES_POST_URL.match(FLUXER_MESSAGE_REGEX) ?? [];
  if (!channelId || !messageId) {
    console.error("INFO_LOCATIONS の一覧の投稿 URL が正しくないので、書き換えません");
    return;
  }
  const message = await client.channels.fetchMessage(channelId, messageId);
  if (message.author.id !== client.user?.id) {
    console.error("一覧の投稿がボット自身の投稿ではないので、書き換えられません（alexo? post で作った投稿を指定する）");
    return;
  }
  await message.edit({ content });
};

/** 同時に走らないよう、一覧の更新は 1 つずつ順番に行う */
let reportQueue: Promise<void> = Promise.resolve();

/**
 * 期限の近いものを取り直してから、一覧を書き出す（ファイルと、設定があれば投稿）。
 * trackingStart は今回の追跡期間の開始時刻（それより前の未追跡の期間を一覧に書く）
 */
export const writeReport = (
  media: MediaDB,
  client: Client,
  guildId: string,
  trackingStart: number,
) => {
  const run = async () => {
    const refreshed = await refreshCandidates(media, client, guildId);
    const gaps = findGaps(media.ranges(), snowflakeToTime(guildId), trackingStart);
    const rows = media.allRows();
    const now = Date.now();
    const markdown = createExpiringFilesDoc(guildId, rows, gaps, now);
    fs.writeFileSync(EXPIRING_FILES_PATH, markdown);
    console.log(
      `✅ 消えそうな添付ファイルの一覧を更新しました（取り直し ${refreshed} 件）→ ${EXPIRING_FILES_PATH}`,
    );
    if (!EXPIRING_FILES_POST_URL) return;
    await updateExpiringFilesPost(
      client,
      createExpiringFilesPost(guildId, rows, gaps, now),
    );
    console.log("✅ 消えそうな添付ファイルの一覧の投稿を書き換えました");
  };
  reportQueue = reportQueue
    .then(run)
    .catch((e) => console.error("消えそうな添付ファイルの一覧の更新に失敗", e));
  return reportQueue;
};

// ---------- 起動時の流れ ----------

/** y/n を聞く。端末につながっていない（サービスとして動かしている）ときは聞かずに null */
const ask = async (question: string) => {
  if (!process.stdin.isTTY) return null;
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const answer = await rl.question(question);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
};

/**
 * 起動時：一覧を書き出し、未追跡の期間があれば調べるか聞く。
 * trackingStart は今回の追跡期間の開始時刻（それ以降は届く投稿で記録できる）
 */
export const startupMediaCheck = async (
  media: MediaDB,
  client: Client,
  guildId: string,
  trackingStart: number,
) => {
  // サーバーが作られた時点から、今回の追跡開始までが対象
  const gaps = findGaps(media.ranges(), snowflakeToTime(guildId), trackingStart);
  await writeReport(media, client, guildId, trackingStart);
  if (!gaps.length) return;

  const total = gaps.reduce((sum, g) => sum + g.to - g.from, 0);
  const summary = `メディア未追跡の期間が ${formatDuration(total)}（${gaps.length} 期間）あります。`;
  const yes = await ask(`\n${summary}調べますか？ y/n > `);
  if (yes === null) {
    console.log(`${summary}端末から起動していないので調べません。`);
    return;
  }
  if (!yes) return;
  await scanGaps(media, client, guildId, gaps);
  await writeReport(media, client, guildId, trackingStart);
};
