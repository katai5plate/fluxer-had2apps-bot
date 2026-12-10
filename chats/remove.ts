import { DELETE_REGEX, POSTED_REGEX } from "../constants.ts";
import type { ChatFunction } from "../types.ts";
import { fetchReferenced, tryit, useMessage } from "../utils.ts";

const chat: ChatFunction = async ({ message, client }, privateValues) => {
  const { reply } = useMessage(message);

  if (DELETE_REGEX.test(message.content)) {
    const botMes = await tryit(() => fetchReferenced(client, message));
    // 返信先がボットの投稿
    if (botMes?.author.bot) {
      // 削除だけで投稿しないので「入力中…」は出さない（投稿でしか消えないため）
      const deleteMes = async () => {
        await botMes.delete();
        await message.delete();
      };
      const callMes = await tryit(() => fetchReferenced(client, botMes));
      // ボットの返信先が同じユーザーなら削除
      if (callMes?.author?.id === message.author.id) return await deleteMes();
      // POSTED_REGEX と同じユーザーなら削除
      if (botMes.content.match(POSTED_REGEX)?.at(1) === message.author.id)
        return await deleteMes();
      // Expand bot を使った当人なら削除
      if (
        botMes.author.id === privateValues.BOT_USER_ID_TABLE?.EXPAND &&
        botMes.embeds
          .at(0)
          ?.footer?.text.match(
            new RegExp(`by \\[${message.author.username}\\]`),
          )
      )
        return await deleteMes();
      return await reply(
        "消す権限があるのかどうかの判断材料がないから消せんわ・・・すまんな",
      );
    }
    if (botMes?.content.match(POSTED_REGEX)) return await reply("自演やめろ");
  }
};

export default chat;
