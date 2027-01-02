# talkboard

[English](README.md)

コーディングエージェントと、図を見ながら設計を話し合うためのホワイトボードです。

ターミナルに流れる長い説明は、頭に絵が浮かびにくく、「どこの話か」を返事で伝えるのも手間です。talkboard では、エージェントが図を描きます。あなたはスマホか PC で開いて、気になる物を押してコメントします。エージェントはそれを読んで、返事をし、図を描き直します。

![図の中の「未払いの注文」を押すと、右にコメントと返事が並ぶ。描き直された所は点線で囲まれている](docs/pc-answer.ja.png)

<img src="docs/phone-comment.ja.png" alt="スマホでは箱が縦に並び直し、下にコメント欄が出る" width="300">

- **場所を言葉で説明しなくてよい。** 箱、矢印、図の中の文字、どれでも押せばそこにコメントが付きます。描き直してもコメントは同じ物に付いたままです。まだ読んでいない返事の印は濃い色で、そのブラウザで開いて読むと薄い色に変わります。ほかのタブで作業している間は、図のタブの名前の先頭に、新しい返事が付いたコメントの数が `(1)` のように出ます。出るまで 1 分ほどかかることがあり、ブラウザが休止させたタブでは、そのタブに戻ったときに出ます。
- **スマホで読める。** 狭い画面では箱が縦に並び直し、矢印も引き直されます。
- **決まっていない所が分かる。** まだ決めていない物は手描き風に、エージェントが確かめていない物は灰色で「not checked」（未確認）と出ます。
- **図とコメントは日本語で書ける。** 画面のボタンや案内だけは英語です。
- **変わった所が分かる。** 前に見た版から変わった物を点線で囲みます。前の版も全部残ります。
- **コマンドを打てるエージェントなら使える。** MCP サーバーの設定は要りません。コマンドが使えない環境からは HTTP で同じことができます。

2026 年 12 月に最初の版を出したばかりで、0.x のあいだはコマンドが変わることがあります。CI は、すべてのテストを Linux の Node.js 22 と 24 で流しています。Linux・Windows・macOS の Node.js 24 では、英語版のこのページのコマンドを、インストールから最初の返事まで流しています。

## 入れて試す

Node.js 22 以上が要ります。Chrome か Chromium があると、見せる前の図の検査も働きます。

```bash
npm install -g https://github.com/shogo-hs/talkboard/releases/latest/download/talkboard.tgz
```

Windows では、このページのコマンドをコマンドプロンプト（`cmd`）に打ってください。Windows PowerShell では `curl` と `>` の働きが違い、うまく動かないコマンドがあります。

[例の図](examples/checkout.ja.html)を出してみます。

```bash
curl -fsSL https://raw.githubusercontent.com/shogo-hs/talkboard/main/examples/checkout.ja.html | talkboard show - --board checkout
```

次のような行が出れば成功です。

```
published checkout v1: http://127.0.0.1:4870/checkout
```

アドレスを開き、何かを押してコメントしてみてください。talkboard を SSH の先やコンテナの中で動かしているときは、そのままでは手元の PC で開けません。先に[もう 1 つの手順](#ssh-の先やコンテナで動かすとき)が要ります。まだエージェントがつながっていないので、返事は来ません。エージェントが読む内容は `talkboard comments checkout` で見られます。

## エージェントに使い方を渡す

Claude Code なら、スキルとして置きます。

```bash
mkdir -p ~/.claude/skills/talkboard && talkboard guide --skill > ~/.claude/skills/talkboard/SKILL.md
```

Windows では次を流します。

```bat
mkdir "%USERPROFILE%\.claude\skills\talkboard" & talkboard guide --skill > "%USERPROFILE%\.claude\skills\talkboard\SKILL.md"
```

ほかのエージェントには、`AGENTS.md` などに次の 1 行を足します。

```
設計や仕組みの説明を図で見せるときは、先に `talkboard guide` を読み、その手順で描く。
```

Codex は、初めの設定では、通信のできないサンドボックスの中でコマンドを動かします。`127.0.0.1` にもつながりません。そのため、`talkboard show`・`wait`・`reply` をその外で動かしてよいかを聞いてきます。許可するまでは、図を出すことも、コメントを読むこともできません。

あとは「注文の流れを talkboard で図にして」のように頼むと、エージェントが図を描いて、開くアドレスを返します。

## 新しい版にする

上の `npm install` のコマンドをもう一度流します。Claude Code のスキルを置いた人は、そのファイルも書き出し直してください。コピーなので、ひとりでには新しくなりません。

`talkboard show` が裏で起動したサーバーは、次のコマンドが新しい版に入れ替えます。図とコメントは残ります。スマホから開くためなどに自分で起動したサーバーは、止めて起動し直すまで古い版のまま動きます。nvm などで Node.js の版も替えたときは、裏で起動したサーバーも古い版のまま残ります。新しい版が別のフォルダに入り、サーバーからは見えないためです。1 回止めれば、次のコマンドが新しい版を起動します。サーバーが古いときは `talkboard show` が知らせます。0.15.0 以前から新しくするときだけは、裏で起動したサーバーも 1 回、「[スマホから開く](#スマホから開く)」にあるコマンドで止めてください。

## やり取りの流れ

```mermaid
sequenceDiagram
  participant A as エージェント
  participant E as talkboard
  participant P as あなた
  A->>E: talkboard show checkout.html
  E-->>A: PC とスマホの画像、重なりや小さい字の指摘
  A->>P: アドレス
  A->>E: talkboard wait checkout
  P->>E: 物を押してコメント
  E-->>A: どの物への、どんなコメントか
  A->>E: talkboard reply（返事）と talkboard show（描き直し）
  E-->>P: 返事と、変わった所
```

`talkboard show` は、見せる前に図を Chrome で開いて検査します。文字の重なり、小さすぎる字、箱を突き抜ける矢印、スマホで切れる図を見つけて、エージェントに直させます。Chrome か Chromium が無いか、起動しないときは、検査だけを省き、そのことをエージェントに伝えます。

## 図は HTML 1 枚で、座標は要らない

ふだんはエージェントが書きますが、自分でも書けます。箱を HTML で書き、矢印は「どれからどれへ」だけを書きます。

```html
<h1>注文は支払いの前に残す</h1>
<div class="row">
  <div class="box" id="api"><strong>注文 API</strong>在庫を見て、注文を残す</div>
  <div class="db" id="orders">注文の記録</div>
</div>
<tb-link from="api" to="orders">「未払い」で残す</tb-link>
```

<details>
<summary>アイコン: 約 9,000 個を同梱</summary>

箱に `icon` を書くと、言葉の横に小さな絵が付きます。名前は `talkboard icons truck` で探せます。

| 書き方 | 付くもの | 出どころ |
|---|---|---|
| `icon="truck"` | 文字と同じ色の線の絵 | [Lucide](https://lucide.dev)、[Tabler](https://tabler.io/icons) |
| `icon="color:hospital"` | 色つきの絵 | Microsoft の [Fluent Emoji](https://github.com/microsoft/fluentui-emoji)、[Fluent System Icons](https://github.com/microsoft/fluentui-system-icons) |
| `icon="flag:jp"` | 国旗 | [circle-flags](https://github.com/HatScripts/circle-flags) |
| `icon="k8s:pod"` | Kubernetes の部品 | [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/master/icons) |

`icon="slack"` のような製品のロゴは各社のものなので、同梱していません。足し方は `talkboard show` が案内します。

</details>

<details>
<summary>絵: 人・ロボットと約 190 個の物を、言葉を並べて組み合わせる</summary>

`pic="robot worry map"` と書くと、困った顔で地図を持ったロボットが出ます。だれが・どんな顔で・何を持つかを並べるだけで、だれにでも何でも持たせられます。色と状態は言葉のあとに付けます（`server broken`、`database over`、`robot red`）。地図とロボットは、別々に押してコメントできます。

```html
<div class="cast">
  <div id="courier" pic="courier worry package"><strong>配達の人</strong>荷物を持ってきた</div>
  <div id="aya" pic="woman faint"><strong>アヤさん</strong>留守</div>
  <div id="neighbour" pic="friend happy package"><strong>お隣さん</strong>預かってくれる</div>
</div>
```

使える言葉は `talkboard pics` で全部出ます。絵は talkboard のために描いたもので、talkboard と同じ MIT License です。

</details>

<details>
<summary>途中で起きることが見える矢印と、時間・壁・数の形</summary>

`<tb-link from="shop" to="aya" does="lost" carry="letter">` と書くと、手紙が届かずに途中で切れる矢印になります。`does` に書けるのは `lost`（途中で切れる）・`stopped`（壁で止まる）・`reply`（答えが返る）・`retry`（やり直す）・`slow`（あとで届く）・`becomes`（次の姿に変わる）です。`flow="1"` から `flow="5"` で、線が量に合わせて太くなります。

| 書き方 | 出るもの |
|---|---|
| `<tb-say>` | 絵の横の吹き出し |
| `pic="person" count="3/10"` | 10 人が並び、7 人は薄い |
| `<tb-ring>` | 言葉を囲む手描き風の丸 |
| `class="group wall"` | 外と仕切られた場所 |
| `<tb-zoom>` | 全体と、その一部の拡大 |
| `<tb-brace>` | いくつかをまとめる括弧と名前 |
| `<tb-lanes>` | だれがいつ働くかの時間の帯 |
| `<tb-lanes arrows ticks="4月(1w 2w 3w 4w) 5月(1w 2w 3w 4w)" now="3 今日">` | 予定表。月と週の目盛りの下に矢羽を引き、今日の線と、締め切りなどの日の印（◆）を付ける |
| `<tb-stairs>` | 段を上がる並び |
| `<tb-chart type="line" title="…" focus="東京">` の中に CSV | 29 種類のグラフ。棒や線から、流れ・箱ひげ図・カレンダーまで。棒 1 本、点 1 つを押してコメントできる。`look="night"`（暗い背景で光る）と `look="paper"`（紙の色）も選べる |
| `<tb-slide name="A 場面で見せる">` | 16:9 のスライド。伝えたいことを渡すと、エージェントが絵の案を並べる。選んだ案は 1920×1080 の PNG で受け取れる |
| `<tb-band><div icon="ear">…</div></tb-band>` | スライドの中の濃い色の帯。覚えてほしいことを 2〜3 個並べる。ふだんは下、`side` を付けると左に置く |

</details>

同じ図に、Mermaid（`<pre class="mermaid">`）とインラインの SVG も混ぜられます。`.mmd` と `.svg` のファイルもそのまま出せます。書き方の全部は `talkboard guide` にあります。

### Mermaid や SVG だけではだめなのか

同じ題材 2 つを、4 つの形式で 2 回ずつエージェントに描かせて比べました。スマホの幅（390px）で開くと、横長の図は Mermaid・SVG・Eraser Diagrams のどれでも左端しか見えず、この形だけが全体を読めました。PC では SVG がいちばん整っていましたが、書く量はこの形の約 4 倍でした（1 枚あたりの出力トークンの平均で、約 3,800 と約 970）。

## スマホから開く

サーバーは、何もしなければ `127.0.0.1` だけで待ちます。スマホから開くには、`talkboard show` が裏で起動したサーバーをまず止めます。

```bash
pkill -f "[t]alkboard.* serve"
```

これは Linux と macOS のコマンドです。Windows では次を流します。talkboard が使うポート 4870 で待っているプログラムを止めるコマンドなので、`--port` で別の番号にしたときは、その番号に書き換えてください。

```bat
powershell -Command "Stop-Process -Id (Get-NetTCPConnection -LocalPort 4870 -State Listen).OwningProcess"
```

次のどちらかで起動し直し、動かしたままにします。止まると、次の `talkboard show` が、同じマシンからしか開けないサーバーをまた起動します。

**同じ Wi-Fi の中で開く。** 通信は暗号化されないので、信用できるネットワークだけで使ってください。

```bash
talkboard serve --host 0.0.0.0
```

**Tailscale などの HTTPS のプロキシを通す（おすすめ）。**

```bash
tailscale serve --bg --https=8456 http://127.0.0.1:4870
talkboard serve --public-url https://<マシンの名前>.<tailnet>.ts.net:8456
```

`serve` は、末尾に `?key=…` の付いたアドレスを表示します。スマホで 1 回開けば、その端末は鍵を覚えます（`talkboard url` でもう一度表示できます）。そのあとは、エージェントが渡すアドレスをスマホでもそのまま開けます。Wi-Fi で使うとき、`talkboard show` は 2 種類のアドレスを出します。`127.0.0.1` で始まるほうは同じマシンでしか開けないので、スマホでは「on another device」のあとのアドレスを開いてください。Wi-Fi と VPN の両方につながったマシンなどで、いくつも並ぶときは、最初に鍵つきで開いたのと同じアドレスを使います。スマホは、アドレスごとに別々に鍵を覚えるためです。

`--port` を付けたときや、`--host` にこのマシンのアドレスを 1 つ指定したときは、ほかのコマンドがサーバーを自分では見つけられません。`serve` が最初に表示するアドレスを、自分のシェルとエージェントの両方で `TALKBOARD_URL` に設定してください。

プロキシの側で開ける人が決まっているなら、`--no-key` を付けると鍵を省けます。付けると、そのアドレスに届く人は誰でも読み書きできます。

## SSH の先やコンテナで動かすとき

アドレスの `127.0.0.1` は、talkboard が動いているマシンを指します。手元の PC のブラウザで開くには、ポート 4870 を手元につなぎます。ここの手順は、自分だけが使うマシンのためのものです。

**SSH の先で動かすとき。** 手元の PC で、ふだんログインに使う名前で次を流し、つないだままにします。

```bash
ssh -L 4870:127.0.0.1:4870 you@server
```

これで、エージェントが渡すアドレスを、鍵なしでそのまま手元で開けます。手元でも talkboard を動かしているなどで 4870 が使われているときは、`-L 4871:127.0.0.1:4870` と書き、アドレスの 4870 を 4871 に変えて開きます。

**VS Code の Remote-SSH や Dev Containers を使うとき。** Ports（ポート）の一覧を見て、4870 が無ければ「Add Port」（ポートの追加）で足します。VS Code が手元に別の番号を割り当てたときは、アドレスの番号をそれに変えます。

**自分で起動したコンテナの中で動かすとき。** コンテナを作るときに `docker run -p 127.0.0.1:4870:4870 …` でポートを公開します。コンテナの中でもう図を出していたら、コンテナを再起動するか、[裏で動いているサーバーを止めます](#スマホから開く)。そのあと次のように起動し、動かしたままにします。

```bash
talkboard serve --host 0.0.0.0 --public-url http://localhost:4870
```

アドレスがいくつか出ます。`http://localhost:4870/?key=` で始まる物を 1 回開くと、ブラウザが鍵を覚え、そのあとはエージェントが渡すアドレスをそのまま開けます。図はコンテナの中の `~/.local/share/talkboard` に残ります。コンテナを消しても残したいときは、そこにフォルダをマウントしてください。

**1 つのサーバーを何台かで使うとき。** HTTPS で開けるサーバーがもうあれば、別のマシンのエージェントに `TALKBOARD_URL='https://…/?key=…'` を設定すると、同じサーバーを使えます。

## talkboard を入れていない人に渡す

図の画面の右上の「Export」を押して、PDF か Web ページ（HTML）を選びます。エージェントに頼んでも、どちらも作れます。

**PDF**（`talkboard export checkout checkout.pdf`）: スライドは 1 枚が 1 ページ（13.33 × 7.5 インチ）になり、スライドでない図は、PC の幅で描いた長い 1 ページになります（横にスクロールする所があれば、全部見える幅まで広げます）。見た目は画面と同じで、文字は選べ、拡大しても線はぼけません。スライドの案の名前と、スライドの外に書いたものは入りません。作るには、talkboard を動かしているマシンに Chrome か Chromium が要ります。

**Web ページ**（`talkboard export checkout`）: HTML ファイルが 1 つできます。大きさはたいてい 1〜7 MB です。受け取った人は、talkboard もネットワークも無しで、PC でもスマホでもブラウザで開けます。見た目は talkboard の画面と同じです。文字は選べますが、コメントは付けられません。

渡す前に知っておくこと:

- **ファイルを持っている人は、図に書いてあることを全部読めます。** 渡す前に、図をもう一度見てください。Web ページでは、絵に出ていなくても、図のソースにある言葉は読めます。CSS で隠した言葉と、CSS（`/* … */`）や Mermaid（`%% …`）のメモです。HTML のコメントは消します。残りは、エージェントに探してもらってください。
- コメントと返事、前の版、鍵、アドレスは入りません。図に混ざったスクリプトは動きません。
- JPEG・PNG・WebP・GIF の画像からは、撮影した場所や日時など、カメラや編集ソフトが書き込んだ情報を消します。AVIF のように消せない形式のときは、保存の前に知らせます。
- メールやチャットのアプリには、スクリプトを動かさずに Web ページのファイルを開くものがあります。そこでは、スマホの幅で描いた絵が出ます。この絵を作るのに `talkboard export` は Chrome か Chromium を使い、無いときはそのことを伝えます。ボタンから作るときは要りません。iPhone の実機ではまだ試していません。

## 何が動き、データはどこに残るか

- 図の中の script は動きません。図は、外と通信できない枠（iframe の sandbox と CSP）の中に表示します。
- `127.0.0.1` 以外から来た要求には鍵が要ります。ほかのサイトからは、API を読むことも書くこともできません。
- 図とコメントは `~/.local/share/talkboard` に普通のファイルで残ります（`TALKBOARD_HOME` で変えられます）。外には何も送りません。
- どの図のことかをエージェントに伝えるには、一覧か図の画面の上にある ID を押してコピーし、メッセージに貼ります。ID は図ごとに違うので、エージェントはほかの図を見て回らずに、その図を開けます。
- 図の一覧は全部のプロジェクトで 1 つです。同じ名前で出した図は、1 つの図の新しい版になります。そのため案内では、名前にプロジェクトの名前を入れるようエージェントに伝えています。別の仕事の図を置き換えたらしいときは、`talkboard show` がエージェントに知らせ、元の図の戻し方も伝えます。
- 図の名前は、一覧の画面の「Rename」か `talkboard rename <図の名前> "新しい名前"` で変えられます。変えた名前はエージェントが描き直しても残り、アドレスと ID は変わりません。
- 一覧の図の星を押すと、お気に入りになります。お気に入りの図は、星を外すまで、あなたにもエージェントにも消せません。
- いらなくなった図は、一覧の画面の「Delete」か `talkboard delete <図の名前>` で消せます。消した図はコメントごとゴミ箱に入り、一覧の上の「Trash」か `talkboard restore <図の名前>` で戻せます。ゴミ箱に入って 3 日たつと、ファイルも完全に消えます。

## まだできないこと

- 手書きで線を引くこと、箱を動かすこと
- 返事が来たときの、ブラウザの外への通知
- 複数の人の区別。コメントはどれも同じ「You」になります

不具合や足りないものは [Issues](https://github.com/shogo-hs/talkboard/issues) で知らせてください。

## 開発

```bash
npm ci
npm run build   # 画面を dist/ に作る
npm test        # ブラウザーでの通しも流れる。Chrome か Chromium が要る
```

[MIT License](LICENSE)。アイコンには元のプロジェクトのライセンス（ISC、MIT、Apache-2.0）が付きます。一覧は [icons.LICENSE](scripts/icons.LICENSE) にあります。グラフの計算には [D3](https://d3js.org)（ISC）と d3-sankey（BSD-3-Clause）を使っています。文字のフォントは BIZ UDPGothic・BIZ UDGothic（SIL Open Font License 1.1）と DejaVu Sans（Bitstream Vera のライセンス）で、ライセンスの全文は配布ファイルの `dist/board/fonts.LICENSE` に入っています。Kubernetes は The Linux Foundation の商標です。
