import {
  ChannelType,
  type Guild,
  type GuildChannel,
  type TextChannel,
  type ThreadChannel,
} from "@fluxerjs/core";
import { bold } from "../../../snippet.ts";
import { tryit } from "../../../utils.ts";

interface Thread {
  type: "thread";
  name: string;
  id: string;
}
interface Channel {
  type: "text" | "voice" | "other";
  name: string;
  id: string;
  topic?: string | null;
  threads?: Thread[];
  permissions?: { id: string; name: string }[];
}
interface Category {
  type: "category";
  name: string;
  id: string;
  channels: (Channel | Thread)[];
  permissions?: { id: string; name: string }[];
}

interface Role {
  type: "role";
  name: string;
  id: string;
}

const THREAD_TYPES: ChannelType[] = [
  ChannelType.PublicThread,
  ChannelType.PrivateThread,
  ChannelType.AnnouncementThread,
];

const byPosition = (a: GuildChannel, b: GuildChannel) =>
  (a.position ?? 0) - (b.position ?? 0);

const getThreadData = (thread: ThreadChannel | GuildChannel): Thread => ({
  type: "thread",
  name: thread.name ?? "",
  id: thread.id,
});

const getChannelPermissions = (guild: Guild, channel: GuildChannel): Role[] =>
  channel.permissionOverwrites.cache
    .filter((overwrite) => overwrite.allow.has("ViewChannel"))
    .map((overwrite) => ({
      type: "role" as const,
      id: overwrite.id,
      name: guild.roles.get(overwrite.id)?.name || "Unknown",
    }));

const getChannelData = (
  guild: Guild,
  channel: GuildChannel,
  threads: ThreadChannel[],
): Channel | Thread => {
  if (channel.type === ChannelType.GuildText) {
    return {
      type: "text",
      name: channel.name ?? "",
      id: channel.id,
      topic: (channel as TextChannel).topic ?? null,
      threads: threads
        .filter((thread) => thread.parentId === channel.id)
        .map((thread) => getThreadData(thread)),
      permissions: getChannelPermissions(guild, channel),
    };
  } else if (channel.type === ChannelType.GuildVoice) {
    return {
      type: "voice",
      name: channel.name ?? "",
      id: channel.id,
      permissions: getChannelPermissions(guild, channel),
    };
  } else if (THREAD_TYPES.includes(channel.type)) {
    return getThreadData(channel);
  } else {
    return {
      type: "other",
      name: channel.name ?? "",
      id: channel.id,
      permissions: getChannelPermissions(guild, channel),
    };
  }
};

/**
 * Discord 版はキャッシュから組み立てていたが、Fluxer では取りこぼしを
 * 避けるため API から取り直す
 */
export const getBBS = async (guild: Guild): Promise<Category[]> => {
  const channels = await guild.fetchChannels();
  const threads =
    (await tryit(async () => (await guild.fetchActiveThreads()).threads)) ??
    [];

  const categories = channels
    .filter((channel) => channel.type === ChannelType.GuildCategory)
    .sort(byPosition)
    .map(
      (category): Category => ({
        name: category.name ?? "",
        id: category.id,
        type: "category",
        channels: channels
          .filter((channel) => channel.parentId === category.id)
          .sort(byPosition)
          .map((channel) => getChannelData(guild, channel, threads)),
        permissions: getChannelPermissions(guild, category),
      }),
    );

  const uncategorizedChannels = channels
    .filter(
      (channel) =>
        !channel.parentId && channel.type !== ChannelType.GuildCategory,
    )
    .sort(byPosition)
    .map((channel) => getChannelData(guild, channel, threads));

  const emptyCategory: Category = {
    type: "category",
    name: "$$EMPTY$$",
    id: "",
    channels: uncategorizedChannels,
  };

  return [...categories, emptyCategory];
};

export const createBBSDoc = (bbs: Category[]) => {
  const result = ["# チャンネル一覧"];
  bbs.forEach((category) => {
    result.push(`\n## ${category.name}`);
    if (category.permissions?.length) {
      result.push(`- 権限`);
      category.permissions.forEach((role) => {
        result.push(`  - ${role.name}`);
      });
    }
    category.channels.forEach((channel) => {
      if (channel.type === "thread") return;
      result.push(
        `\n### ${
          {
            text: "📝",
            voice: "🔊",
            other: "❓",
          }[channel.type]
        }${channel.name}`,
      );
      if (channel.topic) {
        result.push(`- 説明`);
        result.push(`  - ${channel.topic}`);
      }
      if (channel.threads?.length) {
        result.push(`- スレッド`);
        channel.threads.forEach((thread) => {
          result.push(`  - ${thread.name}`);
        });
      }
      if (channel.permissions?.length) {
        result.push(`- 権限`);
        channel.permissions.forEach((role) => {
          result.push(`  - ${role.name}`);
        });
      }
    });
  });
  return result.join("\n");
};

export const createBBSPost = (bbs: Category[]) => {
  const result: string[] = [];
  bbs.forEach((category) => {
    result.push("\n``` ```" + bold(`「${category.name}」カテゴリ`));
    category.channels.forEach((channel) => {
      result.push(`<#${channel.id}> \`#${channel.name}\``);
      if (channel.type !== "thread" && channel.topic) {
        result.push(`-> ${channel.topic}`);
      }
    });
  });
  return result.join("\n");
};
