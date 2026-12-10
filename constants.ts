import fs from "node:fs";
import type { EnvJSON } from "./types.ts";

export const DB_PATH = "./db.json";

const ENV_JSON: Partial<EnvJSON> = (() => {
  try {
    return JSON.parse(fs.readFileSync("./env.json", { encoding: "utf8" }));
  } catch {
    console.log("env.json is not found");
    return {};
  }
})();
const ENV = {
  ...process.env,
  ...ENV_JSON,
};
export const GUILD_ID = ENV.GUILD_ID ?? "";
export const BOT_TOKEN = ENV.BOT_TOKEN ?? "";
export const PRIVATE_VALUES_LOCATIONS = ENV.PRIVATE_VALUES_LOCATIONS ?? [];
/** 消えそうな添付ファイルの一覧を書き換え続ける投稿の URL（無ければ書き換えない） */
export const EXPIRING_FILES_POST_URL =
  ENV_JSON.INFO_LOCATIONS?.EXPIRING_FILES ?? "";

export const PLAYING_ON = "はど開発室";
export const PREFIX = "alexo?";

export const MAOU_REGEX = /魔王$/;
export const MIURA_REGEX =
  /.+(かな[ぁあ]?|かね[ぇえ]?|かよ[ぉお]?|すか|すね[ぇえ]?|だな[ぁあ]?|だね[ぇえ]?|だよ[ぉおねぇえ]?|やね[ぇえ]?|やな[ぁあ]?|よな[ぁあ]?|よね[ぇえ]?|るか[ぁあ]?|るな[ぁあ]?)([。！？ｗ・,…‥～ー])?$/u;
export const HMM_REGEX =
  /^(うーん|あれ[ー～？]?|あら(ま[ぁあ]?)?|あれまぁ?|変だな|おかしいな|なんか(変|おかしいな?))$/;
export const IRUKA_REGEX = /お(前|まえ)を(消|け)す/;
export const DELETE_REGEX =
  /^(削除|(消|け)して|やっぱ?なし|やめて?|なしで?|delete|kesite|yame)$/;
export const TWITTER_DOMAIN_RAGEX = /(twitter|x)\.com/;
export const TWITTER_REGEX = /^https:\/\/(twitter|x)\.com\/.+$/;
export const AMAZON_AFFILIATE_REGEX =
  /^https?:\/\/(amzn\.to\/.+|link\.amazon\/.+|www\.amazon\.(co\.jp|com)\/.+[?&](tag|linkCode|linkId)=.+)$/;
export const PIXIV_REGEX =
  /^https:\/\/(www\.|)pixiv\.net(\/[a-z]+|)\/artworks\/(\d+)$/;
/** 投稿へのリンクを作るときの Fluxer の URL */
export const FLUXER_ORIGIN = "https://fluxer.com";
/** この日数以内に消える添付ファイルを、起動時の調査で一覧にする */
export const EXPIRY_WARN_DAYS = 30;
/** 一覧（ファイルと投稿）を更新する間隔。起動時に 1 回、その後この間隔ごと */
export const EXPIRING_FILES_REFRESH_MS = 2 * 60 * 60 * 1000;
/** 消えそうな添付ファイルの一覧の出力先（gitignore 済みの *.ignore.*） */
export const EXPIRING_FILES_PATH = "./expiring-files.ignore.md";
/** 添付ファイルの期限と追跡期間を記録する SQLite（gitignore 済みの *.ignore.*） */
export const MEDIA_DB_PATH = "./media.ignore.sqlite";
/** Fluxer の投稿 URL（発言全体が URL 1 本のときだけ展開する） */
export const FLUXER_MESSAGE_REGEX =
  /^https:\/\/(?:[\w-]+\.)?fluxer\.(?:com|app)\/channels\/(\d+)\/(\d+)\/(\d+)\/?$/;
export const POSTED_REGEX =/\[POSTED BY <@(\d+?)>\]/;
export const URL_REGEX =
  /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)/;
export const MUNEATSU_REGEX = /胸(熱|が熱|が厚|が暑)|宗(篤|厚)/;

export const UHO_REGEX =
  /^(?=[ウゥホッォオー～・！？。、…\n]*[ウゥホ][ウゥホッォオー～・！？。、…\n]*$)[ウゥホッォオー～・！？。、…\n]+$/;
const UHO_BASIC = [
  "ウホ",
  "ウホホ",
  "ウッホ",
  "ウホッ",
  "ウホウ",
  "ホッ",
  "ウッホォ",
  "ウオゥ",
];
export const UHO_PALLETE = [
  ...UHO_BASIC,
  ...UHO_BASIC.map((x) => `${x}！`),
  ...UHO_BASIC.map((x) => `${x}？`),
];

export const NO_COMMENT = "・・・。";
/** URL を書いた人が読めない投稿を展開しようとしたときの返事 */
export const NOT_VIEWABLE_MESSAGE = "お前それ見れないだろ";

/** 1 メッセージの最大文字数（Discord と同じ値で運用） */
export const MESSAGE_MAX_LENGTH = 2000;

export const TWEET_IS_ERROR = Symbol("TWEET_IS_ERROR");
export const TWEET_IS_NSFW = Symbol("TWEET_IS_NSFW");
export const TWEET_IS_PROFILE = Symbol("TWEET_IS_PROFILE");
export const TWEET_IS_TWEET = Symbol("TWEET_IS_TWEET");
