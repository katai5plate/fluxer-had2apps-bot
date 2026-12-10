import { ChannelType, type Client, type GuildChannel } from "@fluxerjs/core";
import {
  FLUXER_MESSAGE_REGEX,
  MESSAGE_MAX_LENGTH,
  NOT_VIEWABLE_MESSAGE,
} from "../../constants.ts";
import { codeBlock, offLink, postedBy, snsUser } from "../../snippet.ts";
import type { ChatFunction, Message } from "../../types.ts";
import {
  fetchReferenced,
  markdownFile,
  textToUrls,
  tryit,
  useMessage,
  withTyping,
} from "../../utils.ts";
import { quote as quoteMarkdown, toFileName, wrapText } from "../twitter/toMarkdown.ts";

type Snapshot = Message["messageSnapshots"][number];
type Attachment = { url: string | null; proxyUrl: string | null };

/**
 * URL を書いた人が、元の投稿を読めるか。
 * ボットは読めても本人が読めない投稿（非公開チャンネルなど）を、ボット経由で漏らさないために確かめる
 */
const canView = async (
  client: Client,
  channel: GuildChannel,
  userId: string,
) => {
  if (!channel.guildId) return false;
  const guild = await client.guilds.resolve(channel.guildId);
  // 権限はキャッシュ上のロールから計算されるので、空なら取り直す（空のままだと誰も読めない判定になる）
  if (guild.roles.size === 0) await guild.fetchRoles();
  // サーバーにいない人は読めない（resolve は見つからないと例外を投げる）
  const member = await tryit(() => guild.members.resolve(userId));
  if (!member) return false;

  // スレッドは自身に権限の上書きを持たないので、親チャンネルで判定する
  let target: GuildChannel = channel;
  if (channel.isThread()) {
    if (!channel.parentId) return false;
    const parent = await client.channels.fetch(channel.parentId);
    if (!parent.isGuild()) return false;
    target = parent;
    // 非公開スレッドは、参加者かスレッド管理権限のある人だけが読める
    if (channel.type === ChannelType.PrivateThread) {
      const joined = await tryit(() => channel.members.fetchOne(userId));
      if (!joined && !member.permissionsIn(target).has("ManageThreads"))
        return false;
    }
  }
  const perms = member.permissionsIn(target);
  return perms.has("ViewChannel") && perms.has("ReadMessageHistory");
};

/** コードブロックの中に ``` があると表示が崩れるので、間にゼロ幅スペースを挟む */
const escapeFence = (text: string) => text.replace(/```/g, "`​`​`");

/** ユーザーメンションを @username にする（コードブロック内では <@id> のままだと読めないため） */
const readableMentions = (text: string, mentions: Message["mentions"]) =>
  text.replace(
    /<@!?(\d+)>/g,
    (raw, id: string) => {
      const user = mentions.find((u) => u.id === id);
      return user ? `@${user.username}` : raw;
    },
  );

const displayName = (user: Message["author"]) =>
  user.globalName ?? user.username;

const formatDate = (date: Date) =>
  date.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });

const attachmentUrls = (attachments: Attachment[]) =>
  attachments.flatMap((a) => a.url ?? a.proxyUrl ?? []);

/** 展開に使う材料を集める */
const collect = async (client: Client, src: Message, channelName: string) => {
  const content = readableMentions(src.content, src.mentions);
  const referenced = await tryit(() => fetchReferenced(client, src));
  const snapshots: Snapshot[] = src.messageSnapshots;
  const forwardedText = snapshots
    .map((s) => s.content ?? "")
    .filter(Boolean)
    .join("\n");
  return {
    src,
    channelName,
    content,
    referenced: referenced
      ? {
          author: referenced.author,
          content: readableMentions(referenced.content, referenced.mentions),
        }
      : null,
    forwardedText,
    stickers: [
      ...src.stickers,
      ...snapshots.flatMap((s) => s.stickers),
    ].map((s) => s.name),
    attachments: attachmentUrls([...src.attachments.values()]),
    forwardedAttachments: attachmentUrls(
      snapshots.flatMap((s) => s.attachments),
    ),
    urls: textToUrls([content, forwardedText].join("\n")),
    date: `${formatDate(src.createdAt)}${src.editedAt ? "（編集済み）" : ""}`,
  };
};
type Parts = Awaited<ReturnType<typeof collect>>;

const header = ({ src, channelName }: Parts) =>
  snsUser(displayName(src.author), src.author.username, `#${channelName}`);

/** コードブロックの中身（本文・返信先・転送・スタンプ・日時） */
const bodyLines = (parts: Parts) => {
  const lines: string[] = [header(parts)];
  if (parts.referenced) {
    const { author, content } = parts.referenced;
    lines.push(`| ↩ ${displayName(author)} (@${author.username})`);
    for (const text of content.split(/\n/g)) lines.push(`| ${text}`);
  }
  if (parts.content) lines.push(...parts.content.split(/\n/g));
  if (parts.forwardedText) {
    lines.push("| 転送:");
    for (const text of parts.forwardedText.split(/\n/g)) lines.push(`| ${text}`);
  }
  if (parts.stickers.length) lines.push(`スタンプ: ${parts.stickers.join(", ")}`);
  lines.push(parts.date);
  return lines.map(escapeFence);
};

/** コードブロックの外に出すリンク（添付・本文中の URL） */
const mediaLines = (parts: Parts) => [
  ...(parts.attachments.length ? ["添付:", ...parts.attachments] : []),
  ...(parts.forwardedAttachments.length
    ? ["転送の添付:", ...parts.forwardedAttachments]
    : []),
  ...(parts.urls.length ? ["シェア:", ...parts.urls] : []),
];

/** 本文を折り返す。コードブロックの中は折り返さない */
const wrapMarkdown = (text: string) =>
  text
    .split(/(```[\s\S]*?```)/g)
    .map((seg) => (seg.startsWith("```") ? seg : wrapText(seg)))
    .join("");

/** 長すぎる投稿の本文を Markdown にする */
const toMarkdown = (parts: Parts, url: string) => {
  const { src } = parts;
  const lines = [
    `# ${displayName(src.author)} (@${src.author.username})`,
    "",
    `#${parts.channelName} ${parts.date}`,
    url,
  ];
  if (parts.referenced) {
    const { author, content } = parts.referenced;
    lines.push(
      "",
      `> **↩ ${displayName(author)} (@${author.username})**`,
      ">",
      quoteMarkdown(content),
    );
  }
  if (parts.content) lines.push("", wrapMarkdown(parts.content));
  if (parts.forwardedText)
    lines.push("", "> **転送:**", ">", quoteMarkdown(parts.forwardedText));
  if (parts.stickers.length) lines.push("", `スタンプ: ${parts.stickers.join(", ")}`);
  return lines.join("\n") + "\n";
};

const expand = async (message: Message, src: Message, channelName: string) => {
  // 「入力中…」は呼び出し元（chat）で展開全体を包んで出している
  const { post } = useMessage(message, { typing: false });
  const url = message.content.trim();
  const parts = await collect(message.client, src, channelName);

  const textMessage = [
    postedBy(message.author),
    `${offLink(url)} ${codeBlock(bodyLines(parts))}`,
    ...mediaLines(parts),
  ].join("\n");

  if (textMessage.length <= MESSAGE_MAX_LENGTH) {
    await post(textMessage);
  } else {
    // 長すぎる本文は Markdown ファイルにして添付する
    await message.send({
      content: [
        postedBy(message.author),
        `${offLink(url)} ${codeBlock([header(parts), parts.date].map(escapeFence))}`,
        ...mediaLines(parts),
      ].join("\n"),
      files: [
        markdownFile(
          toFileName(`${src.author.username}-${src.id}`, "message"),
          toMarkdown(parts, url),
        ),
      ],
    });
  }
  await message.delete();
};

const chat: ChatFunction = async ({ message, client }) => {
  const [, , channelId, messageId] =
    message.content.trim().match(FLUXER_MESSAGE_REGEX) ?? [];
  if (!channelId || !messageId) return;

  // ボットが読めない・存在しない投稿は❌を付けるだけ。「入力中…」は投稿でしか消えないので出さない
  const channel = await tryit(() => client.channels.fetch(channelId));
  const src = await tryit(() =>
    client.channels.fetchMessage(channelId, messageId),
  );
  if (!channel?.isGuild() || !src) {
    await message.react("❌");
    return;
  }

  if (!(await canView(client, channel, message.author.id))) {
    const { reply } = useMessage(message);
    await reply(NOT_VIEWABLE_MESSAGE);
    return;
  }

  await withTyping(message, () =>
    expand(message, src, channel.name ?? channel.id),
  );
};

export default chat;
