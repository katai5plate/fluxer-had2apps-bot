import {
  HMM_REGEX,
  IRUKA_REGEX,
  MUNEATSU_REGEX,
  MIURA_REGEX,
  NO_COMMENT,
  UHO_PALLETE,
  UHO_REGEX,
} from "../constants.ts";
import type { ChatFunction } from "../types.ts";
import { shuffleWord, useMessage } from "../utils.ts";

const chat: ChatFunction = async ({ message }) => {
  const { reply, instantPost } = useMessage(message);

  // 便乗
  if (MIURA_REGEX.test(message.content.split(/\n/g).at(-1) ?? "")) {
    await reply(
      shuffleWord([
        "そうだよ（便乗）",
        "そうだよ（便乗）",
        "そうだよ²（二乗）",
        "ソーダよ（炭酸）",
        "そうだ！（ひらめき）",
        "そう・・・かなぁ？（疑問）",
        "違うなぁ（否定）",
      ]),
    );
  }

  // どうした？
  if (HMM_REGEX.test(message.content)) {
    await reply(
      shuffleWord([
        "どうした？",
        "どしたん？",
        "どした？",
        "話きこか？",
        "なんかあった？",
        "ほう？",
      ]),
    );
  }

  // 単発系
  await instantPost("ほう", ["ほう"]);
  await instantPost("ふむ", ["ふむ"]);
  await instantPost("なるほど", ["なるほど？"]);
  await instantPost("おぱんつ", [
    "大好き丸だぁ・・・",
    "ギャルのパンティおくれ！",
  ]);
  await instantPost("レターパックで現金送れ", ["はすべて詐欺です"]);
  await instantPost("やらないか", [
    "アッー！",
    "アッーーー！",
    `うほっ、いい<@${message.author.id}>・・・`,
  ]);
  for (const mes of [
    "やるぞ！",
    "やるか！",
    "頑張るぞ",
    "頑張るぞ！",
    "やってやる！",
    "やってやるぞ",
  ])
    await instantPost(mes, [
      "やったれ！",
      "やろうぜ！",
      "やろう！",
      "やれ！",
      "お前ならできる！",
    ]);

  // 下の句（意味深）
  for (const mes of ["うほっ", "ウホッ"])
    await instantPost(mes, [
      "いい男・・・",
      "やらないか",
      "アッー！",
      "あぁ＾～",
      `いい<@${message.author.id}>・・・`,
    ]);

  // ゴリラ語
  if (
    UHO_REGEX.test(message.content) &&
    !["うほっ", "ウホッ"].includes(message.content)
  ) {
    await reply(
      Array.from(
        { length: (Math.random() * 10) | 0 },
        () => UHO_PALLETE[Math.floor(Math.random() * UHO_PALLETE.length)],
      ).join("") || NO_COMMENT,
    );
  }

  // 下の句２（迫真）
  for (const mes of [
    "すごく",
    "すごく・・・",
    "すごく…",
    "凄く",
    "凄く・・・",
    "凄く…",
  ])
    await instantPost(mes, ["大きいです・・・"]);
  for (const mes of ["ああ＾～", "あぁ＾～", "あ＾～", "ああ～", "あぁ～"])
    await instantPost(mes, [
      "いいっすね～",
      "たまらねえぜ",
      "心がぴょんぴょんするんじゃぁ＾～",
    ]);

  // イルカ語
  if (IRUKA_REGEX.test(message.content))
    return await reply(
      shuffleWord([
        "🐬 ＜ ・・・。",
        "🐬 ＜ お、やんのか？",
        "🐬 ＜ 俺がお前を消してやってもいいんだぜ",
      ]),
    );

  // 胸が熱くなる
  if (MUNEATSU_REGEX.test(message.content))
    return await reply(shuffleWord(["これは胸熱！", "胸熱！", "胸熱"]));
};

export default chat;
