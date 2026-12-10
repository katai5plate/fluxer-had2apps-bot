import { AMAZON_AFFILIATE_REGEX } from "../constants.ts";
import type { ChatFunction } from "../types.ts";
import { useMessage } from "../utils.ts";
import { postedBy } from "../snippet.ts";

const chat: ChatFunction = async ({ message }) => {
  if (AMAZON_AFFILIATE_REGEX.test(message.content)) {
    const { post } = useMessage(message);
    await post([postedBy(message.author), `PR ${message.content}`]);
    await message.delete();
  }
};

export default chat;
