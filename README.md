# talkboard

[日本語](README.ja.md)

A whiteboard for talking about a design with your coding agent.

A long explanation in a terminal is hard to picture, and hard to answer: which part do you mean? With talkboard the agent draws it. You open the picture on a phone or a PC, tap the thing you mean, and comment. The agent reads that, answers, and redraws.

![A note in the picture is selected; the comment and the answer are on the right, and the part that was redrawn has a dashed outline](docs/pc-answer.en.png)

<img src="docs/phone-comment.en.png" alt="On a phone the boxes stack and the comment box opens below" width="300">

- **Point instead of describing.** Tap a box, an arrow or a word in the drawing. The comment stays on it, even after a redraw. A reply you have not read has a dark mark, which turns light once you open it in that browser. While you work in another tab, the name of the board's tab starts with the number of comments that have a new reply, `(1)`. It can take up to a minute to appear, and in a tab that the browser has put to sleep it appears when you come back.
- **Readable on a phone.** On a narrow screen the boxes stack and the arrows are routed again.
- **See what is still open.** Undecided parts look hand-sketched. Anything the agent has not verified is gray and marked "not checked".
- **Any language on the board.** Write boards and comments in the language you think in. The interface itself is in English.
- **See what changed.** Anything that changed since you last looked gets a dashed outline. Old versions are kept.
- **Works with any agent that can run a command.** No MCP server to set up. Where the command is not available, plain HTTP does the same.

talkboard is young: the first release was in December 2026, and commands may still change between 0.x versions. CI runs all tests on Linux with Node.js 22 and 24. On Linux, Windows and macOS, with Node.js 24, it runs the commands of this page from the install to the first answer.

## Install

You need Node.js 22 or newer. With Chrome or Chromium installed, every drawing is also checked before you see it.

```bash
npm install -g https://github.com/shogo-hs/talkboard/releases/latest/download/talkboard.tgz
```

On Windows, type the commands of this page into Command Prompt (`cmd`). In Windows PowerShell, `curl` and `>` work differently, and some of the commands fail.

Try it with the [example board](examples/checkout.en.html):

```bash
curl -fsSL https://raw.githubusercontent.com/shogo-hs/talkboard/main/examples/checkout.en.html | talkboard show - --board checkout
```

If it worked, you will see a line like this:

```
published checkout v1: http://127.0.0.1:4870/checkout
```

Open the address, tap something, and leave a comment. If talkboard runs over SSH or in a container, the address does not open on your PC yet: [one step is missing](#when-talkboard-runs-over-ssh-or-in-a-container). No agent is connected yet, so nothing answers. `talkboard comments checkout` prints what your agent would read.

## Teach your agent to draw

For Claude Code, install the skill:

```bash
mkdir -p ~/.claude/skills/talkboard && talkboard guide --skill > ~/.claude/skills/talkboard/SKILL.md
```

On Windows:

```bat
mkdir "%USERPROFILE%\.claude\skills\talkboard" & talkboard guide --skill > "%USERPROFILE%\.claude\skills\talkboard\SKILL.md"
```

For other agents, add a line to `AGENTS.md` or its equivalent:

```
To show a design or explain how something works, read `talkboard guide` first and draw it that way.
```

Codex runs commands in a sandbox that by default has no network, not even `127.0.0.1`, so it asks you before it runs `talkboard show`, `wait` and `reply` outside. Say yes: until you do, it cannot publish the board or read your comments.

Then ask: "Draw the order flow with talkboard." The agent draws it and gives you the address.

## Update

Run the `npm install` command above again. If you installed the skill for Claude Code, write that file again as well: it is a copy, and stays as it was.

A server that `talkboard show` started in the background is replaced by the next command; your boards and comments stay. A server you started yourself, for your phone for example, keeps running the old version until you stop it and start it again. So does the one in the background if you changed the version of Node.js as well, with nvm for example: the update is then in another folder, where that server does not look. Stop it once, and the next command starts the new one. `talkboard show` says so when a server is older. When you come from 0.15.0 or earlier, stop the one in the background yourself, once, with the command under [Open it on your phone](#open-it-on-your-phone).

## How a conversation goes

```mermaid
sequenceDiagram
  participant A as Agent
  participant E as talkboard
  participant P as You
  A->>E: talkboard show checkout.html
  E-->>A: PC and phone screenshots, overlaps, tiny text
  A->>P: the address
  A->>E: talkboard wait checkout
  P->>E: tap a thing, comment
  E-->>A: which thing, which words
  A->>E: talkboard reply, and talkboard show to redraw
  E-->>P: the answer and what changed
```

Before you see anything, `talkboard show` opens the board in Chrome and looks for overlapping text, text that is too small, arrows that run through boxes, and drawings cut off on a phone. The agent fixes those first. If Chrome or Chromium is missing or does not start, only this check is skipped, and the agent is told so.

## A board is one HTML file, without coordinates

Your agent writes this, but you can too. Write boxes in HTML and say only what connects to what.

```html
<h1>Orders are saved before payment</h1>
<div class="row">
  <div class="box" id="api"><strong>Order API</strong>checks the stock, saves the order</div>
  <div class="db" id="orders">Orders</div>
</div>
<tb-link from="api" to="orders">saves as “unpaid”</tb-link>
```

<details>
<summary>Icons: about 9,000 are included</summary>

Add an `icon` to a box to put a small picture beside its words. `talkboard icons truck` finds the names.

| Write | Get | From |
|---|---|---|
| `icon="truck"` | a line icon in the color of the words | [Lucide](https://lucide.dev), [Tabler](https://tabler.io/icons) |
| `icon="color:hospital"` | a colored picture | Microsoft [Fluent Emoji](https://github.com/microsoft/fluentui-emoji), [Fluent System Icons](https://github.com/microsoft/fluentui-system-icons) |
| `icon="flag:jp"` | a flag | [circle-flags](https://github.com/HatScripts/circle-flags) |
| `icon="k8s:pod"` | a part of Kubernetes | [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/master/icons) |

Company logos such as `icon="slack"` belong to their companies, so they are not included. `talkboard show` tells you how to add them.

</details>

<details>
<summary>Pictures: people, robots and about 190 things, put together from words</summary>

`pic="robot worry map"` draws a worried robot with a map. Say who, how they feel and what they hold; everyone can hold everything. Colors and states go after a word: `server broken`, `database over`, `robot red`. The person can tap the map and the robot separately.

```html
<div class="cast">
  <div id="courier" pic="courier worry package"><strong>The courier</strong>has a parcel</div>
  <div id="aya" pic="woman faint"><strong>Aya</strong>is out</div>
  <div id="neighbour" pic="friend happy package"><strong>The neighbor</strong>keeps it for her</div>
</div>
```

`talkboard pics` prints all the words. The pictures were drawn for talkboard and are covered by its MIT License.

</details>

<details>
<summary>Arrows that show what happens on the way, and shapes for time, limits and amounts</summary>

`<tb-link from="shop" to="aya" does="lost" carry="letter">` draws a letter that never arrives. `does` can be `lost` `stopped` `reply` `retry` `slow` `becomes`; `flow="1"` to `flow="5"` makes the line as thick as the amount.

| Write | Get |
|---|---|
| `<tb-say>` | a speech bubble beside a picture |
| `pic="person" count="3/10"` | ten people, seven of them faint |
| `<tb-ring>` | a hand-drawn circle around words |
| `class="group wall"` | an area shut off from the outside |
| `<tb-zoom>` | a part enlarged beside the whole |
| `<tb-brace>` | one name for several things |
| `<tb-lanes>` | who works when, on one time axis |
| `<tb-lanes arrows ticks="Apr(1w 2w 3w 4w) May(1w 2w 3w 4w)" now="3 today">` | a schedule: chevrons under the months and weeks, a line for today, diamonds for deadlines |
| `<tb-stairs>` | step by step upwards |
| `<tb-chart type="line" title="…" focus="Tokyo">` with CSV inside | one of 29 kinds of charts, from bars to flows, box plots and calendars. Every bar and dot can be pointed at. `look="night"` and `look="paper"` give it a stage of its own |
| `<tb-slide name="A  a scene">` | a 16:9 slide. Give the agent your message, compare the drafts it draws, and take the 1920×1080 PNG of the one you like |
| `<tb-band><div icon="ear">…</div></tb-band>` | on a slide: a dark band with the two or three things to remember, along the bottom or, with `side`, at the left |

</details>

Mermaid (`<pre class="mermaid">`) and inline SVG can go on the same board, and `.mmd` and `.svg` files work as they are. `talkboard guide` has the rest.

### Why not just Mermaid or SVG?

We had an agent draw two subjects, twice each, in four notations. At phone width (390px), wide diagrams in Mermaid, SVG and Eraser Diagrams showed only their left edge. Only the talkboard version could be read in full. On a PC, SVG looked the tidiest, but took about four times the output (about 3,800 tokens per drawing on average, against about 970).

## Open it on your phone

By default the server listens on `127.0.0.1` only. To reach it from your phone, stop the server that `talkboard show` started in the background:

```bash
pkill -f "[t]alkboard.* serve"
```

That is for Linux and macOS. On Windows, this ends whatever listens on port 4870, the one talkboard uses; if you chose another with `--port`, write that number instead:

```bat
powershell -Command "Stop-Process -Id (Get-NetTCPConnection -LocalPort 4870 -State Listen).OwningProcess"
```

Then start it again in one of these two ways, and keep it running. If it stops, the next `talkboard show` starts a local-only server again.

**On the same Wi-Fi.** The traffic is not encrypted, so only do this on a network you trust.

```bash
talkboard serve --host 0.0.0.0
```

**Through an HTTPS proxy such as Tailscale (recommended).**

```bash
tailscale serve --bg --https=8456 http://127.0.0.1:4870
talkboard serve --public-url https://<machine>.<tailnet>.ts.net:8456
```

`serve` prints addresses that end in `?key=…`. Open one of them on your phone once, and the phone remembers the key; `talkboard url` prints them again. From then on, the address your agent gives you opens on the phone too. On Wi-Fi, `talkboard show` prints two kinds of address: the one that starts with `127.0.0.1` only opens on the same machine, and the phone needs the one after "on another device". When there are several, on a machine with both Wi-Fi and a VPN for example, keep to the one you opened with the key: the phone remembers the key for each address separately.

With `--port`, or with one address of this machine as `--host`, the other commands do not find the server by themselves. Set `TALKBOARD_URL` to the first address `serve` prints, for yourself and for your agent.

If the proxy already decides who gets in, `--no-key` drops the key. Then anyone who reaches that address can read and write.

## When talkboard runs over SSH or in a container

`127.0.0.1` in the address means the machine where talkboard runs. To open it in the browser of your own PC, bring port 4870 over. The steps here are for a machine that only you use.

**Over SSH.** Run this on your PC, with the name you log in with, and leave it open:

```bash
ssh -L 4870:127.0.0.1:4870 you@server
```

The addresses your agent gives you now open on your PC as they are, without a key. If 4870 is already in use there, by a talkboard of its own for example, write `-L 4871:127.0.0.1:4870` and change 4870 to 4871 in the address.

**In VS Code, with Remote-SSH or Dev Containers.** Look in the Ports view. If 4870 is not listed, press "Add Port" and type it. When VS Code shows another local port, use that number in the address.

**In a container you start yourself.** Publish the port when you create it, with `docker run -p 127.0.0.1:4870:4870 …`. Inside it, if a board was shown already, restart the container or [stop the server in the background](#open-it-on-your-phone). Then start the server like this and keep it running:

```bash
talkboard serve --host 0.0.0.0 --public-url http://localhost:4870
```

It prints several addresses. Open the one that starts with `http://localhost:4870/?key=` once; your browser remembers the key, and the addresses your agent gives you open from then on. Boards are kept inside the container, in `~/.local/share/talkboard`: mount a folder there if they should outlive it.

**With one server for several machines.** An agent elsewhere can use a server you already reach over HTTPS: set `TALKBOARD_URL='https://…/?key=…'` for it.

## Give it to somebody without talkboard

Press "Export" at the top right of a board and choose between a PDF and a web page, or ask your agent for either.

**PDF** (`talkboard export checkout checkout.pdf`): each slide is a page of 13.33 × 7.5 inches, and a board without slides is one long page, drawn as on a PC, and wider where you would have to scroll sideways. It looks as it does on your screen; words can be selected, and lines stay sharp when you zoom in. Names of drafts and anything outside the slides are left out. The machine where talkboard runs needs Chrome or Chromium for it.

**Web page** (`talkboard export checkout`): you get one HTML file, mostly of 1 to 7 MB. It opens in a browser without talkboard and without a network, on a PC or a phone, and looks as it does on your screen. Words can be selected; comments cannot be left.

Before you hand it on:

- **Whoever has the file can read everything on the board**, so look at the board once more before you hand it on. In the web page, words that are in its source but not in the picture can be read as well: those hidden with CSS, and notes in CSS (`/* … */`) and Mermaid (`%% …`). HTML comments are taken out. Ask your agent to look for the rest.
- Comments, answers, older versions, your key and your addresses are not in it. Scripts that came with the board do not run.
- From JPEG, PNG, WebP and GIF pictures it takes out what cameras and editors write into them, such as the place and the time of a photo. Where it cannot, as with AVIF, it says so before you save.
- Some mail and chat apps preview a web page without running scripts. They show the board as drawn for a phone. To make that picture, `talkboard export` needs Chrome or Chromium and tells you when it is missing; the button does not need it. It has not been tried on a real iPhone yet.

## What runs, and where your data stays

- Scripts on a board do not run. Boards are shown in a sandboxed frame that cannot reach the network.
- Requests from anywhere but this machine need the key. Other sites cannot call the API, neither to write nor to read.
- Boards and comments are plain files in `~/.local/share/talkboard` (change it with `TALKBOARD_HOME`). Nothing is sent anywhere.
- To tell an agent which board you mean, press its ID, in the list or at the top of the board, and paste it into your message. Every board has its own, and the agent finds the board by it without looking through the others.
- All your projects share one list, and two boards of the same name are two versions of one board. The guide has agents put the project in the name, and `talkboard show` tells the agent when its drawing seems to have replaced a board of other work, and how to put that one back.
- To give a board another name, press "Rename" in the list or run `talkboard rename <board> "new name"`. The name stays when the agent draws the board again, and the address and the ID do not change.
- The star on a board in the list makes it a favorite. A favorite cannot be deleted, by you or by an agent, until you take the star off.
- When you are done with a board, press "Delete" in the list or run `talkboard delete <board>`. It goes to the trash with its comments. "Trash" at the top of the list, or `talkboard restore <board>`, brings it back. After 3 days in the trash its files are deleted for good.

## What it cannot do yet

- Drawing by hand, moving boxes
- Notifications outside the browser when an answer arrives
- Telling people apart: every comment is from the same "You"

Found a bug, or missing something? [Open an issue](https://github.com/shogo-hs/talkboard/issues).

## Development

```bash
npm ci
npm run build   # builds the page into dist/
npm test        # includes a run in a real browser; needs Chrome or Chromium
```

[MIT License](LICENSE). The icons keep the licenses of their projects (ISC, MIT, Apache-2.0), listed in [icons.LICENSE](scripts/icons.LICENSE). Charts are laid out with [D3](https://d3js.org) (ISC) and d3-sankey (BSD-3-Clause). The typefaces are BIZ UDPGothic and BIZ UDGothic (SIL Open Font License 1.1) and DejaVu Sans (Bitstream Vera license); the package carries their licenses in `dist/board/fonts.LICENSE`. Kubernetes is a trademark of The Linux Foundation.
