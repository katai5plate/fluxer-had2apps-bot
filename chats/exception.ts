import type { ChatFunction } from "../types.ts";
import { isSystemMessage, useMessage } from "../utils.ts";

const chat: ChatFunction = async ({ message, error }) => {
  console.log("EXCEPTION AT", new Date().toLocaleString());
  if (isSystemMessage(message)) {
    console.log("システムメッセージエラー揉み消し:", message.content);
    return;
  }
  const { reply, post } = useMessage(message);

  try {
    const content = `問題が発生したよ。${error?.name}: ${error?.message}`;
    await reply(content);
  } catch {
    const content = `問題が発生したよ。${error?.name}: ${error?.message}\nあとリプライにも失敗したよ。`;
    await post(content);
  }
  console.log(error?.stack);
};

export default chat;
