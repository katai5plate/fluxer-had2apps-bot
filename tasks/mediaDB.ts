import { DatabaseSync } from "node:sqlite";
import { MEDIA_DB_PATH } from "../constants.ts";

/**
 * 添付ファイルの期限と「追跡できていた期間」を記録する SQLite。
 * Node 24 標準の node:sqlite を使う（追加の依存なし）。
 * ファイルは *.ignore.* なので gitignore 済み（サーバー内のユーザー名やファイル名を含むため、公開しない）
 */

/** 添付ファイル 1 件の記録 */
export interface AttachmentRow {
  message_id: string;
  attachment_id: string;
  channel_id: string;
  channel_name: string;
  filename: string;
  size: number;
  /** 消える日時（ミリ秒）。不明なら null */
  expires_at: number | null;
  expired: number;
  author: string;
  posted_at: number;
  /** 転送された投稿の中の添付なら 1 */
  forwarded: number;
}

/** 投稿を取りこぼさずに見ていた期間（ミリ秒） */
export interface Range {
  from: number;
  to: number;
}

export const openMediaDB = (path = MEDIA_DB_PATH) => {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS attachments (
      message_id    TEXT    NOT NULL,
      attachment_id TEXT    NOT NULL,
      channel_id    TEXT    NOT NULL,
      channel_name  TEXT    NOT NULL,
      filename      TEXT    NOT NULL,
      size          INTEGER NOT NULL,
      expires_at    INTEGER,
      expired       INTEGER NOT NULL,
      author        TEXT    NOT NULL,
      posted_at     INTEGER NOT NULL,
      forwarded     INTEGER NOT NULL,
      -- 転送された投稿は元の投稿と同じ添付 ID を持ちうるので、投稿 ID と組にする
      PRIMARY KEY (message_id, attachment_id)
    );
    CREATE INDEX IF NOT EXISTS attachments_expires_at ON attachments (expires_at);
    CREATE TABLE IF NOT EXISTS tracked (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      from_ms INTEGER NOT NULL,
      to_ms   INTEGER NOT NULL
    );
  `);

  const deleteByMessage = db.prepare(
    "DELETE FROM attachments WHERE message_id = ?",
  );
  const insertRow = db.prepare(`
    INSERT OR REPLACE INTO attachments VALUES (
      :message_id, :attachment_id, :channel_id, :channel_name, :filename, :size,
      :expires_at, :expired, :author, :posted_at, :forwarded
    )`);
  const insertRange = db.prepare(
    "INSERT INTO tracked (from_ms, to_ms) VALUES (?, ?)",
  );
  const updateRangeEnd = db.prepare(
    "UPDATE tracked SET to_ms = max(to_ms, ?) WHERE id = ?",
  );

  const transaction = <T>(fn: () => T): T => {
    db.exec("BEGIN");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };

  return {
    db,
    transaction,
    /** 1 投稿分の添付を置き換える（編集で添付が消えた場合にも対応するため、先に全部消す） */
    replaceMessage: (messageId: string, rows: AttachmentRow[]) => {
      deleteByMessage.run(messageId);
      for (const row of rows) insertRow.run({ ...row });
    },
    deleteMessage: (messageId: string) => {
      deleteByMessage.run(messageId);
    },
    /** 期限の近いもの（期限が来たのにまだ期限切れになっていないものを含む）がある投稿 */
    candidates: (until: number) =>
      db
        .prepare(
          `SELECT DISTINCT message_id, channel_id FROM attachments
           WHERE expired = 0 AND expires_at IS NOT NULL AND expires_at <= ?`,
        )
        .all(until) as { message_id: string; channel_id: string }[],
    allRows: () =>
      db.prepare("SELECT * FROM attachments").all() as unknown as AttachmentRow[],
    /** 追跡期間を新しく始めて、その ID を返す */
    startRange: (now: number) =>
      Number(insertRange.run(now, now).lastInsertRowid),
    extendRange: (id: number, now: number) => {
      updateRangeEnd.run(now, id);
    },
    addRange: (range: Range) => {
      insertRange.run(range.from, range.to);
    },
    ranges: () =>
      (
        db.prepare("SELECT from_ms, to_ms FROM tracked").all() as {
          from_ms: number;
          to_ms: number;
        }[]
      ).map((r) => ({ from: r.from_ms, to: r.to_ms })),
  };
};
export type MediaDB = ReturnType<typeof openMediaDB>;

/**
 * 追跡できていない期間を求める。
 * historyStart（サーバー作成日時）から until（今回の追跡開始）までのうち、
 * 記録済みのどの追跡期間にも入らない部分
 */
export const findGaps = (
  ranges: Range[],
  historyStart: number,
  until: number,
): Range[] => {
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  const gaps: Range[] = [];
  let cursor = historyStart;
  for (const r of sorted) {
    if (r.from > cursor) gaps.push({ from: cursor, to: Math.min(r.from, until) });
    cursor = Math.max(cursor, r.to);
    if (cursor >= until) break;
  }
  if (cursor < until) gaps.push({ from: cursor, to: until });
  return gaps.filter((g) => g.to > g.from);
};
