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
