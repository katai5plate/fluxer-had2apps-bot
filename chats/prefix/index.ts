import { writeFileSync } from "node:fs";
import { PREFIX } from "../../constants.ts";
import type { ChatFunction } from "../../types.ts";
import { withTyping } from "../../utils.ts";
import { createBBSDoc, createBBSPost, getBBS } from "./admin/getBBS.ts";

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
