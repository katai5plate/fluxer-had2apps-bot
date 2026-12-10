import { POSTED_REGEX } from "../constants.ts";
import type { ChatFunction } from "../types.ts";
import { fetchReferenced, withTyping } from "../utils.ts";

const chat: ChatFunction = async ({ message, client }) => {
  const referenced = await fetchReferenced(client, message);
  if (!referenced) return;

  if (referenced.author.id !== client.user?.id) return;

  const match = referenced.content.match(POSTED_REGEX);
  if (!match) return;

  const originalUserId = match[1];
  if (originalUserId === message.author.id) return;

  await withTyping(message, () => message.send(`cc: <@${originalUserId}>`));
};

export default chat;
