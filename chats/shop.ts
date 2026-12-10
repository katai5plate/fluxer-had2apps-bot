import { AMAZON_AFFILIATE_REGEX } from "../constants.ts";
import type { ChatFunction } from "../types.ts";
import { useMessage, withTyping } from "../utils.ts";
import { postedBy } from "../snippet.ts";

const chat: ChatFunction = async ({ message }) => {
  if (AMAZON_AFFILIATE_REGEX.test(message.content)) {
    const { post } = useMessage(message, { typing: false });
    await withTyping(message, async () => {
      await post([postedBy(message.author), `PR ${message.content}`]);
      await message.delete();
    });
  }
};

export default chat;
