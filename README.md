# Fluxer Had2apps Bot

はど開発室の Discord ボット（`discord-bot/`）を、チャットサービス Fluxer で動くように移植したボット。

## やること

- `discord-bot` にあるDiscordのボットをFluxerで動くように移植する
- 簡単な機能から順次移植していく
- 本家と同じような感じで起動できるようにする

移植状況：pixiv 以外はすべて移植済み。pixiv は本家側も工事中のため対象外。

## AIへ

- Gitを操作する場合、非破壊操作のみにすること。
- 俺が君のコードを精査して、ステージングとコミットをします。
- ステージングしたものはレビュー済のものと考えてください。

### 作業の進め方

- **Git**：`status` / `diff` / `log` などの読み取りだけ。`add` / `commit` / `reset` / `checkout` / `stash` などはしない。
- **本番での起動**：`npm start` で実サーバーに接続するテストは人間が行う。AI は実行しない（実際に返信や削除が走るため）。
- **AI がする確認**：
  1. `npm run typecheck`（`tsc`）を通す。
  2. 偽のメッセージオブジェクトと偽の `fetch` で、各機能のモジュールを直接呼んで動きを確かめる。
  3. ログインせずに読み込みを確認する。作業フォルダ外（`env.json` が無い場所）で `BOT_TOKEN= node <リポジトリ>/index.ts` を実行し、`BOT_TOKEN is not defined!` で終わることを見る。
- **秘密情報**：`env.json` と `private-values-raws.log` の中身は表示しない（キー名の確認だけにする）。
- **`discord-bot/`**：移植元の参照専用。gitignore 済みで、編集も import もしない。
- **削除**：コミットされていないファイルを消すときは、元に戻せないので先に確認を取る。
- **報告**：変更したファイル・本家との違い・本番でしか確かめられない点を書く。
- **README の更新**：機能・仕様・決まりを変えたり足したりしたら、同じ作業の中でこの README も直す。コードと README が食い違っていたら、コードに合わせて README を直す。README は、会話の圧縮で AI が細かい点を忘れたときや、別の AI に作業させるときの引き継ぎ資料なので、古いままにしない。

## 起動

```sh
npm install
npm start          # node index.ts（Node 24 の TypeScript 直接実行）
npm run typecheck  # tsc --noEmit 相当
```

- Node 24 以上が必要。ts-node もビルドも使わない。
- 生存確認用に、HTTP サーバーがポート 3567 で `Bot is ONLINE!` を返す。
- 起動すると、ボットのカスタムステータスに「🎮 はど開発室」（`PLAYING_ON`）を表示する。

### env.json（gitignore 済み）

```json
{
  "BOT_ID": "",
  "CLIENT_SECRET": "",
  "BOT_TOKEN": "",
  "GUILD_ID": "",
  "PRIVATE_VALUES_LOCATIONS": ["https://fluxer.com/channels/<guild>/<channel>/<message>"]
}
```

- 本家の `DISCORD_BOT_TOKEN` は `BOT_TOKEN` に変わっている。
- 同名の環境変数があっても、`env.json` の値が優先される。

### PrivateValues

`PRIVATE_VALUES_LOCATIONS` に書いたメッセージの中の JSON コードブロックを、起動時（Ready）に読み込んで結合する。書き方は本家の `discord-bot/README.md` と同じ。

- `キー+任意の名前` と書くと、同じキーの配列やオブジェクトを分けて書ける。
- 値が `@名前` なら、`USERS` から引いたユーザー ID に置き換わる。

読み込みに失敗しても、ボットは落ちずにログを出して続行する（本家は例外を握りつぶさず落ちていた）。

コードが使うキー（型は `types.ts` の `PrivateValues`）：

| キー | 使う場所 | 中身 |
|---|---|---|
| `USERS` | 読み込み時 | `{ 名前: ユーザーID }`。他のキーの `@名前` を ID に置き換えるのに使う |
| `NO_REPLY_USER_IDS` | `index.ts` | 定型応答（`random`）をしない相手のユーザー ID の配列 |
| `BOT_USER_ID_TABLE.EXPAND` | `remove.ts` | Expand ボットのユーザー ID。削除権限の判定に使う |

### 実行時に作られるファイル（すべて gitignore 済み）

| ファイル | 作られるとき | 中身 |
|---|---|---|
| `private-values-raws.log` | 起動時 | 読み込んだ PrivateValues の結合前の値。**秘密情報を含む** |
| `channels.log` | `alexo? channel` | チャンネル一覧の JSON |
| `channels.ignore.md` / `channels.ignore.txt` | `alexo? channel` | チャンネル一覧の文書と、投稿用の文面 |

## コーディング規則

### TypeScript / モジュール

- ESM（`"type": "module"`）。Node の型除去（type stripping）でそのまま実行するので、次の決まりを守る。
  - 相対 import には拡張子 `.ts` を必ず付ける（例：`./utils.ts`）。
  - 型だけの import は `import type` か `import { type X }` で書く（`verbatimModuleSyntax`）。
  - `enum`、名前空間、コンストラクタ引数のプロパティ宣言など、消すだけで動かない構文は使えない（`erasableSyntaxOnly`）。ライブラリの enum を値として使うのは問題ない。
  - `baseUrl` を使った import（`from "types"` など）はしない。
- 型チェックは `tsc`（TypeScript 7）。`tsconfig.json` は `noEmit`、`discord-bot/` は対象外。
- コメントは日本語。「なぜそうしたか」が分かるように書く（Fluxer 特有の事情など）。

### ディレクトリ構成

| パス | 役割 |
|---|---|
| `index.ts` | 起動処理、PrivateValues の読み込み、メッセージを各機能に振り分ける |
| `constants.ts` | env の読み込み、正規表現、上限値などの定数 |
| `types.ts` | 共通の型（`Connect`・`ChatFunction`・`PrivateValues`）と FxTwitter API の型 |
| `utils.ts` | 共通処理（`useMessage`・`withTyping`・`fetchReferenced`・`useTweet`・`markdownFile` など） |
| `snippet.ts` | 投稿文の部品（`postedBy`・`codeBlock`・`offLink` など） |
| `chats/*.ts` | 機能ごとの処理。1 ファイル 1 機能で、`ChatFunction` を default export する |
| `chats/twitter/` | X/Twitter 展開（`toMarkdown.ts` は記事と長文の Markdown 化。折り返しは Fluxer 投稿の展開でも使う） |
| `chats/fluxer/` | Fluxer 投稿の展開（Fluxer 限定機能） |
| `chats/prefix/` | `alexo?` コマンド |

### 機能の追加

1. `chats/<名前>.ts` に `const chat: ChatFunction = async ({ message, client, guild }, privateValues) => { ... }; export default chat;` を書く。
2. `index.ts` の `MessageCreate` の中に呼び出しを足す。各機能は順に `await` され、どれかで例外が出たら `exception` がエラー内容を返信する。
3. 条件に当てはまらないときは何もせず return する（全機能に全メッセージが渡ってくる）。
4. 正規表現・固定の文言・上限値は `constants.ts` に置く。ランダムに返す文言は `shuffleWord([...])` で選ぶ。
5. `[POSTED BY <@id>]` などの投稿の部品は `snippet.ts` のものを使う。`cc` と `remove` がこの書式を読み取って動いているため、書式を変えると両方が壊れる。

`constants.ts` には、今は使っていないものも残っている。`PIXIV_REGEX` は pixiv を移植するとき用、`DB_PATH` は本家の名残。

### Discord（本家）と Fluxer の違い

| 本家（discord.js） | Fluxer（@fluxerjs/core） |
|---|---|
| `message.reference` | `message.messageReference`。返信先の取得は `fetchReferenced(client, message)` を使う |
| `message.mentions.has(user)` | `mentions` はただの `User[]`。判定は `isMentioned(client, message)` を使う |
| `message.channel.send()` | `message.channel` は null になり得る。`message.send()`、または `useMessage` の `post` を使う |
| `channel.messages.fetch(id)` | `client.channels.fetchMessage(channelId, id)` |
| `message.system` | 無い。`isSystemMessage(message)` を使う（`MessageType` と `author.system` で判定） |
| 転送の判定（flags の `1<<14`） | `isForwarded(message)`（`messageSnapshots` で判定） |
| `client.user.setActivity()`（Playing ○○） | `client.user.setPresence({ status, customStatus: { text, emojiName } })`。Fluxer は activities を表示せず、カスタムステータスを表示する |
| `guild.channels.cache` | 漏れがあり得るので `guild.fetchChannels()` で取り直す |
| `AttachmentBuilder` | `files: [{ name, data: Buffer }]` |
| Intents の指定 | 不要（`new Client()` だけ） |

- メンションは本家と同じ `<@id>` 形式。
- REST の 1 リクエストのタイムアウトは既定で 15 秒。大きい添付を送るとタイムアウトするので注意する。

### 「入力中…」（withTyping）の決まり

- ボットが反応する（投稿する）ときは「入力中…」を出す。動いているかどうかの確認（死活確認）を兼ねている。
- **投稿で終わらない処理（削除だけ、リアクションだけ）には付けない。** 「入力中…」を止める API はなく、ボットの投稿か時間切れでしか消えないため。
- `useMessage(message)` の `reply` / `post` は、既定で「入力中…」を出してから送る。
- 処理全体をすでに `withTyping` で包んでいる場合は、`useMessage(message, { typing: false })` にして二重に送らない。
- `withTyping` は最初の「入力中…」が届くのを待ってから処理を始める。投稿が先に届くと、後から届いた入力中が消えずに残るため。処理中は 8 秒ごとに送り直す。

## 機能の仕様

処理の順番は `index.ts` に書いた順（下の表の順）。ある機能が反応しても後ろの機能は止まらないので、1 つの発言に複数の機能が反応することがある（例：定型応答と応援）。

| 機能 | ファイル | 条件 | 動き |
|---|---|---|---|
| 魔王 | `maou.ts` | ボットへのメンションで、末尾が「魔王」 | 「把握」と返信 |
| 定型応答 | `random.ts` | `NO_REPLY_USER_IDS` 以外の人の発言 | 下の節を参照 |
| X/Twitter 展開 | `twitter/` | 発言全体が x.com / twitter.com の URL | 下の節を参照 |
| Fluxer 投稿の展開 | `fluxer/` | 発言全体が Fluxer の投稿 URL | 下の節を参照（Fluxer 限定機能） |
| アフィリンク | `shop.ts` | 発言全体が Amazon のアフィリンク 1 本（`amzn.to`・`link.amazon`・`tag=` などの付いた amazon.co.jp / .com） | `[POSTED BY]` と `PR` を付けて貼り直し、元の発言を削除。文章付きや複数本には反応しない（仕様） |
| CC | `cc.ts` | ボットの `[POSTED BY <@id>]` 付き投稿に、その本人以外が返信 | `cc: <@id>` を投稿。一人で試すときは、`cc.ts` の本人除外の行（`if (originalUserId === message.author.id) return;`）を一時的にコメントアウトする |
| 応援 | `shuzo.ts` | 「応援して」「挫けそう」「つらい」「つらみ」「疲れた」「もうやだ」「病み」を含む、ボットへの返信かメンション | 応援の言葉を返信。ボットへの返信なら、加えて「もっと応援して」（強めの応援）と「ありがとう」（お礼への返事）にも反応する |
| 削除 | `remove.ts` | ボットの投稿への返信で、本文がまるごと「削除」「消して」「けして」「やめ」「やめて」「やっぱなし」「なし」「なしで」「delete」「kesite」「yame」など（`DELETE_REGEX`） | 権限があればボットの投稿と依頼の発言を両方削除。権限は「ボットの返信先が本人」「`POSTED BY` が本人」「Expand ボットのフッターが本人」のどれか |
| コマンド | `prefix/` | `alexo? help` / `alexo? channel` | help はヘルプの Embed。channel はサーバーオーナーだけが使え、チャンネル一覧を `channels.log` / `channels.ignore.md` / `channels.ignore.txt` に書き出す |
| エラー | `exception.ts` | 上の処理で例外が出たとき | エラー内容を返信（失敗したら普通に投稿） |

送信者がボット自身・ボット・システムメッセージ・転送のときは、どの機能も動かない。メッセージの編集には反応しない（`MessageCreate` だけを見ている）。

### 定型応答（`random.ts`）

条件に合うものはすべて上から順に返信する（1 つの発言に複数返ることがある）。イルカ語か胸熱に当たると、そこで終わる。

| 条件 | 返信の例 |
|---|---|
| 最終行が「〜だよね」「〜かな」「〜っすね」などで終わる（`MIURA_REGEX`） | 「そうだよ（便乗）」など |
| 本文がまるごと「うーん」「あれ？」「変だな」など（`HMM_REGEX`） | 「どうした？」など |
| 本文がまるごと「ほう」「ふむ」「なるほど」「おぱんつ」「レターパックで現金送れ」「やらないか」「やるぞ！」など | 決まった返し |
| 本文がまるごと「うほっ」「ウホッ」 | 「いい男・・・」など |
| 本文が「ウホ」「ホッ」などのカタカナと記号だけ（`UHO_REGEX`） | ゴリラ語をランダムに生成（長さ 0 なら「・・・。」） |
| 本文がまるごと「すごく・・・」「ああ＾～」など | 「大きいです・・・」など |
| 「お前を消す」を含む（`IRUKA_REGEX`） | 「🐬 ＜ ・・・。」など |
| 「胸熱」「胸が熱」などを含む（`MUNEATSU_REGEX`） | 「これは胸熱！」など |

### X/Twitter 展開（`chats/twitter/`）

- 取得には FxTwitter API（`https://api.fxtwitter.com/<path>/jp`）を使う。
- **展開の種類**

  | 取得結果 | 動き |
  |---|---|
  | 通常のポスト | 本文・投票・引用・メディアのリンク・反応数をコードブロックで投稿し、元の発言を削除 |
  | 長文（投稿が 2000 文字超） | 本文を Markdown ファイル（`<screen_name>-<id>.md`）にして添付 |
  | 記事ポスト | ヘッダー（投稿者・📰タイトル・反応数・カバー画像のリンク）を投稿し、本文を Markdown ファイル（`<記事タイトル>.md`）にして添付 |
  | 記事だが本文データが無い（FxTwitter が返さない記事がある） | `fxtwitter.com` の URL で貼り直す |
  | 記事を引用したポスト | 引用部分に「📰タイトル」と記事の冒頭を出す |
  | プロフィール URL | プロフィール情報を投稿 |
  | NSFW（API が 500） | `twitter.com` の URL で貼り直して 🔞 を付ける |
  | 取得失敗 | 元の発言に ❌ を付けるだけ（「入力中…」は出さない） |

- **翻訳**：本文と引用は、`translation.provider === "grok"` の訳があれば訳文を出す。Grok が失敗したときの代わりの翻訳（`bing` など）は使わない。2026-12 時点では FxTwitter 側で翻訳が返ってこない。
- **処理中の再送信**：展開中に同じポストが貼られたら、その再送信を削除して `<@投稿者> 今やってる。まってて` と投稿する。同じポストかどうかは、チャンネルとポスト ID で判定する（x.com と twitter.com の違いやクエリは無視）。展開が成功したら、この「まってて」は削除する（失敗時は残す）。
- **画像化はしない**：以前は長文や記事を画像にしていたが、Fluxer のビューアーで拡大しきれず読みにくかったのと、サーバー負担を減らすために Markdown ファイルに切り替えた。canvas やフォントには戻さない。

### Fluxer 投稿の展開（`chats/fluxer/`、Fluxer 限定機能）

既存の展開ボット（Expand）が使いづらいので作った、本家にはない機能。X/Twitter 展開と同じ見た目で出す。

- **条件**：発言全体が Fluxer の投稿 URL 1 本（`https://fluxer.com/channels/<サーバー>/<チャンネル>/<投稿>`、`FLUXER_MESSAGE_REGEX`）。サブドメイン付きと `fluxer.app` も受け付ける。DM（`@me`）の URL は対象外。
- **展開の形**：`[POSTED BY <@id>]`、URL、コードブロックの順に投稿し、元の発言を削除する。コードブロックの中身は次のとおり。
  1. `> 表示名 (@username, #チャンネル名)`
  2. 返信なら、返信先を `| ↩ 表示名 (@username)` と `| 本文` で示す
  3. 本文
  4. 転送なら、転送された本文を `| 転送:` と `| 本文` で示す
  5. スタンプ名
  6. 日本時間の投稿日時（編集されていれば「（編集済み）」）

  コードブロックの外には、添付・転送の添付・本文中の URL（シェア）を並べる。
- **本文の加工**：`<@id>` は `@username` に置き換える（コードブロック内では読めないため。通知も飛ばない）。本文中の ``` は、間にゼロ幅スペースを挟んで、コードブロックが崩れないようにする。
- **長文**：投稿が 2000 文字を超えたら、ヘッダーだけ投稿して、本文を Markdown ファイル（`<username>-<投稿ID>.md`）にして添付する。本文は 72 桁で折り返すが、本文中のコードブロックは折り返さない。
- **閲覧権限**：URL を書いた人が元の投稿を読める場合だけ展開する。ボットは読めても本人は読めない投稿（非公開チャンネルなど）を漏らさないため。
  - 読めない場合は展開せず、「お前それ見れないだろ」と返信する（元の発言は消さない）。
  - 判定は、元のチャンネルでの「チャンネルを見る」と「メッセージ履歴を読む」の権限。スレッドは親チャンネルの権限で判定する。非公開スレッドは、さらに参加者かスレッド管理権限が要る。
  - 権限は、キャッシュ上のロールから計算する。ロールが空なら取り直す。
- **取得失敗**：ボットが読めない、または存在しない投稿なら ❌ を付けるだけ（「入力中…」は出さない）。
- 展開結果には `[POSTED BY]` が付くので、`remove`（返信して「消して」）と `cc` がそのまま使える。

### Markdown ファイルの書式（`toMarkdown.ts`）

Fluxer では、添付の `.md` がテキストビューア（Markdown の色付け表示）で開く。生の Markdown がそのまま読まれる前提で整形する。

- **記事の構成**：`# タイトル` → 投稿者 → URL → `![カバー](URL)` → 本文。
- **本文の対応表**

  | 記事の要素 | Markdown |
  |---|---|
  | 見出し1・見出し2 | `##`・`###` |
  | 箇条書き・番号付きリスト | `- `・`1. `（間に段落が入ると番号は 1 から振り直し） |
  | 引用 | `> ` |
  | 太字・斜体・取り消し線 | `**`・`*`・`~~` |
  | リンク | `[文字](URL)`。URL がそのまま本文に書かれているときはそのまま |
  | @メンション・#ハッシュタグ | X へのリンク |
  | 画像・動画 | `![画像N](URL)`・`[動画N](URL)` |
  | コード | コードブロックのまま |
  | 埋め込みポスト | `[埋め込みポスト](URL)` |

- **折り返し**：半角換算で `WRAP_WIDTH`（72）桁で折り返す。
  - 全角は 2 桁、装飾記号も 1 文字として数える（生の Markdown で表示されるため）。
  - URL・リンク記法・英単語は途中で切らない。
  - `**` などの装飾記号は隣の文字から切り離さない（切り離すと装飾が効かなくなる）。
  - 禁則処理（行頭の「。」「、」「」」、行末の「「」「（」など）は追い出し方式。
  - 見出し・コード・画像の行は折り返さない。箇条書きは字下げ、引用は `> ` を 2 行目以降にも付ける。
- **改行**：元の改行は、行末に半角空白 2 つを付けて保つ。折り返しで入れた改行には付けない。

## 未確定・本番で要確認の点

- Fluxer の 1 メッセージの文字数上限は、ライブラリの型からは分からない。本家と同じ 2000 文字（`MESSAGE_MAX_LENGTH`）で運用している。
- 添付ファイル名に日本語（記事タイトル）を使っている。
- `remove` は、ボット自身の発言が `author.bot = true` として扱われる前提で動いている。
