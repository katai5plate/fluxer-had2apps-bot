import type {
  Client,
  Guild,
  Message as FluxerMessage,
} from "@fluxerjs/core";

export interface EnvJSON {
  BOT_ID: string;
  CLIENT_SECRET: string;
  BOT_TOKEN: string;
  GUILD_ID: string;
  PRIVATE_VALUES_LOCATIONS: string[];
  /** ボットが書き換え続ける投稿の URL（alexo? post で作ったボット自身の投稿） */
  INFO_LOCATIONS?: {
    /** 消えそうな添付ファイルの一覧 */
    EXPIRING_FILES?: string;
  };
}

export type PrivateValues = Record<string, unknown> & {
  USERS?: Record<string, string>;
  NO_REPLY_USER_IDS?: string[];
  BOT_USER_ID_TABLE?: {
    EXPAND?: string;
  };
};

export type Message = FluxerMessage;
export interface Connect {
  message: Message;
  client: Client;
  /** Fluxer ではキャッシュに無い場合がある */
  guild: Guild | null;
  error?: Error | TypeError;
}
export type ChatFunction = (
  connect: Connect,
  privateValues: PrivateValues,
) => Promise<any>;

interface FixTweetAPIYouTube {
  type: "video";
  url: string;
  height: number;
  width: number;
  duration: number;
}
interface FixTweetAPIPhoto {
  type: "photo";
  url: string;
  width: number;
  height: number;
  altText?: string;
}
interface FixTweetAPIVideo {
  type: "video" | "gif";
  url: string;
  thumbnail_url: string;
  width: number;
  height: number;
  format: "video/mp4";
}
interface FixTweetAPIMosaic {
  type: "mosaic_photo";
  width: number;
  height: number;
  formats: {
    webp: string;
    jpeg: string;
  };
}
export interface FixTweetAPIMedia {
  all?: (FixTweetAPIPhoto | FixTweetAPIVideo)[];
  external?: FixTweetAPIYouTube[];
  photos?: FixTweetAPIPhoto[];
  videos?: FixTweetAPIVideo[];
  mosaic?: FixTweetAPIMosaic;
}
export interface FixTweetAPITweet {
  id: string;
  url: string;
  text: string;
  created_at: string;
  created_timestamp: number;
  color: string;
  lang: string | null;
  replying_to: string | null;
  replying_to_status: string | null;
  twitter_card: "tweet" | "summary" | "summary_large_image" | "player";
  author: {
    name: string;
    screen_name: string;
    avatar_url?: string;
    avatar_color?: string;
    banner_url?: string;
  };
  source: string;
  likes: number;
  retweets: number;
  replies: number;
  views: number | null;
  quote?: FixTweetAPITweet;
  poll?: {
    choices: {
      label: string;
      count: number;
      percentage: number;
    }[];
    total_votes: number;
    ends_at: string;
    time_left_en: string;
  };
  translation?: {
    text: string;
    source_lang: string;
    target_lang: string;
    source_lang_en: string;
    provider: string;
  };
  media?: FixTweetAPIMedia;
  article?: FixTweetAPIArticle;
}

/** 記事内メディア（画像・動画） */
export interface FixTweetAPIArticleMedia {
  id: string;
  media_key: string;
  media_id: string;
  media_info: {
    __typename: "ApiImage" | "ApiVideo" | "ApiGif" | string;
    original_img_url?: string;
    original_img_width?: number;
    original_img_height?: number;
    /** 動画は media_info 直下か video_info 配下に variants がある */
    variants?: { url: string; bit_rate?: number; bitrate?: number }[];
    video_info?: {
      variants: { url: string; bitrate?: number; content_type?: string }[];
    };
    media_url_https?: string;
  };
}
/** Draft.js 形式の記事ブロック */
export interface FixTweetAPIArticleBlock {
  key: string;
  text: string;
  /** unstyled / header-one / header-two / blockquote / ordered-list-item / unordered-list-item / atomic */
  type: string;
  /** urls / mentions / hashtags / cashtags に { fromIndex, toIndex, text }[] が入る */
  data: Record<string, unknown>;
  entityRanges: { key: number; length: number; offset: number }[];
  /** style: Bold / Italic / Strikethrough */
  inlineStyleRanges: { offset: number; length: number; style: string }[];
}
export type FixTweetAPIArticleEntity =
  | {
      key: string;
      value: { type: "MARKDOWN"; data: { markdown?: string } };
    }
  | {
      key: string;
      value: {
        type: "MEDIA";
        data: { mediaItems?: { mediaId: string; mediaCategory?: string }[] };
      };
    }
  | {
      key: string;
      value: { type: "TWEET"; data: { tweetId?: string } };
    }
  | {
      key: string;
      value: { type: string; data: Record<string, unknown> };
    };
export interface FixTweetAPIArticle {
  id: string;
  title: string;
  preview_text: string;
  created_at: string;
  modified_at: string;
  cover_media?: FixTweetAPIArticleMedia;
  content?: {
    blocks: FixTweetAPIArticleBlock[];
    entityMap: FixTweetAPIArticleEntity[];
  };
  media_entities?: FixTweetAPIArticleMedia[];
}
export interface FixTweetAPIUser {
  url: string;
  id: string;
  followers: number;
  following: number;
  likes: number;
  tweets: number;
  name: string;
  screen_name: string;
  description: string;
  location: string;
  banner_url?: string;
  avatar_url?: string;
  joined: string;
  birthday?: { day: number; month: number };
  website?: { url: string; display_url: string };
}
export interface FixTweetAPI {
  code: 200 | 401 | 404 | 500;
  message: "OK" | "PRIVATE_TWEET" | "NOT_FOUND" | "API_FAIL";
  tweet?: FixTweetAPITweet;
  user?: FixTweetAPIUser;
}

