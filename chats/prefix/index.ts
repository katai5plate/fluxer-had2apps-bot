import { writeFileSync } from "node:fs";
import { FLUXER_ORIGIN, PREFIX } from "../../constants.ts";
import type { ChatFunction } from "../../types.ts";
import { withTyping } from "../../utils.ts";
import { createBBSDoc, createBBSPost, getBBS } from "./admin/getBBS.ts";

/**
 * `alexo? post "内容"` の内容を取り出す。改行はそのまま残す。
 * 全体が "…" か “…” で囲まれていれば外す（囲まれていなければそのまま使う）
 */
export const postText = (content: string) => {
  const body = content
    .slice(PREFIX.length)
    .trimStart()
    .replace(/^post\b/i, "")
    .trim();
  const quoted = body.match(/^"([\s\S]*)"$/) ?? body.match(/^“([\s\S]*)”$/);
  return (quoted ? quoted[1] : body).trim();
};

const chat: ChatFunction = async ({ message, guild: connectGuild }) => {
  if (message.content.startsWith(PREFIX)) {
    const args = message.content.slice(PREFIX.length).trim().split(/ +/g);
    const command = args.shift()?.toLowerCase();
    switch (command) {
      case "channel": {
        // Fluxer ではキャッシュに無いことがあるので発言元から取り直す
        const guild = connectGuild ?? (await message.resolveGuild());
        if (guild && message.author.id === guild.ownerId) {
          await withTyping(message, async () => {
            const bbs = await getBBS(guild);
            writeFileSync("./channels.log", JSON.stringify(bbs, null, 2), {
              encoding: "utf8",
            });
            writeFileSync("./channels.ignore.md", createBBSDoc(bbs), {
              encoding: "utf8",
            });
            writeFileSync("./channels.ignore.txt", createBBSPost(bbs), {
              encoding: "utf8",
            });
            await message.reply("内部のチャンネル情報を更新したぞ");
          });
        }
        break;
      }
      case "post": {
        // ボット自身の投稿を作る（後でボットが書き換える投稿を用意するため）。
        // 誰でも使えるとボットになりすませるので、サーバーオーナー限定
        const guild = connectGuild ?? (await message.resolveGuild());
        if (!guild || message.author.id !== guild.ownerId) break;
        const text = postText(message.content);
        if (!text) {
          await withTyping(message, () =>
            message.reply(`使い方: ${PREFIX} post "投稿する内容"`),
          );
          break;
        }
        await withTyping(message, async () => {
          const posted = await message.send(text);
          console.log(
            `alexo? post で投稿: ${FLUXER_ORIGIN}/channels/${guild.id}/${posted.channelId}/${posted.id}`,
          );
          // 投稿できてから呼び出しを消す（失敗したら呼び出しは残る）
          await message.delete();
        });
        break;
      }
      case "help": {
        await withTyping(message, () =>
          message.send({
            embeds: [
              {
                title: "ヘルプ",
                description: "なにもないよ",
                fields: [
                  {
                    name: "ヘルプ",
                    value: "`help`",
                  },
                ],
              },
            ],
          }),
        );
        break;
      }
    }
  }
};

export default chat;
