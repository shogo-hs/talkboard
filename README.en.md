# talkboard

[日本語](README.md)

A whiteboard for talking about a design with your coding agent. The agent draws, you open the picture on a phone or a PC, tap the thing you mean and comment on it. The agent reads that, answers, and redraws.

![A note in the picture is selected; the comment and the answer are on the right, and the part that was redrawn has a dashed outline](docs/pc-answer.en.png)

<img src="docs/phone-comment.en.png" alt="On a phone the boxes stack and the comment box opens below" width="300">

- **No describing where you mean.** Boxes, arrows, words inside a drawing: tap one and the comment sticks to it, also after a redraw.
- **Readable on a phone.** On a narrow screen the boxes stack and the arrows are routed again.
- **You see what is not settled.** What nobody has decided yet looks like a sketch; what the agent has not checked is grey and says so.
- **You see what changed.** Things that differ from the version you last saw get a dashed outline. Old versions stay.
- **No MCP.** The agent runs the `talkboard` command. Where it cannot, plain HTTP does the same.

## Start

You need Node.js 22 or newer.

```bash
npm install -g https://github.com/shogo-hs/talkboard/releases/latest/download/talkboard.tgz
```

Tell your agent how to use it. For Claude Code, install the skill:

```bash
mkdir -p ~/.claude/skills/talkboard && talkboard guide --skill > ~/.claude/skills/talkboard/SKILL.md
```

For other agents, add a line to `AGENTS.md` or its equivalent:

```
To show a design or explain how something works, read `talkboard guide` first and draw it that way.
```

Then ask: "draw the order flow with talkboard". The agent draws it and gives you an address.

To try it without an agent, publish the [example](examples/checkout.en.html):

```bash
talkboard show checkout.en.html
```

## One round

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

Before you see anything, `talkboard show` opens the board in Chrome and measures it: overlapping text, text that is too small, arrows that run through boxes, drawings cut off on a phone. The agent fixes those first. Without Chrome or Chromium only this check is skipped.

## Writing a board

A board is one HTML file. Write boxes in HTML and say only what connects to what. There are no coordinates.

```html
<h1>Orders are saved before payment</h1>
<div class="row">
  <div class="box" id="api"><strong>Order API</strong>checks the stock, saves the order</div>
  <div class="db" id="orders">Orders</div>
</div>
<tb-link from="api" to="orders">saves as “unpaid”</tb-link>
```

Add an `icon` to a box and a small picture stands beside its words. About 9,000 are included, and `talkboard icons truck` finds their names.

| Write | Get | From |
|---|---|---|
| `icon="truck"` | a line icon in the colour of the words | [Lucide](https://lucide.dev), [Tabler](https://tabler.io/icons) |
| `icon="color:hospital"` | a coloured picture | Microsoft [Fluent Emoji](https://github.com/microsoft/fluentui-emoji), [Fluent System Icons](https://github.com/microsoft/fluentui-system-icons) |
| `icon="flag:jp"` | a flag | [circle-flags](https://github.com/HatScripts/circle-flags) |
| `icon="k8s:pod"` | a part of Kubernetes | [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/master/icons) |

 Company logos such as `icon="slack"` belong to their companies, so they are not included. To use them in your own drawings, install the logo pack on the machine that runs talkboard. Before you publish a drawing with logos in it, check the rules of each company.

```bash
npm install --prefix ~/.local/share/talkboard @iconify-json/logos
```

Mermaid (`<pre class="mermaid">`) and inline SVG can go on the same board, and `.mmd` and `.svg` files work as they are. `talkboard guide` has the rest.

Why this notation: we had an agent draw two subjects twice each in four notations. At a phone width (390px), wide diagrams in Mermaid, SVG and Eraser Diagrams showed only their left edge, and only this one could be read as a whole. On a PC, SVG looked the tidiest, at about four times the output (about 3,800 tokens per drawing on average, against about 970).

## Opening it on a phone

By default the server listens on `127.0.0.1` only. To reach it from another device, pick one:

**On the same Wi-Fi.** The printed address carries a key; open it once and the device remembers. The traffic is not encrypted, so only do this on a network you trust.

```bash
talkboard serve --host 0.0.0.0
```

**Through an HTTPS proxy such as Tailscale.** This is the better way.

```bash
tailscale serve --bg --https=8456 http://127.0.0.1:4870
talkboard serve --public-url https://<machine>.<tailnet>.ts.net:8456
```

If the proxy already decides who gets in, `--no-key` drops the key. Then anyone who reaches that address can read and write.

An agent on another machine can use the same server with `TALKBOARD_URL='https://…/?key=…'`.

## Safety

- Scripts on a board do not run. Boards are shown in a sandboxed frame that cannot reach the network.
- Requests from anywhere but this machine need the key. Writes from other sites are refused.
- Boards and comments are plain files in `~/.local/share/talkboard` (change it with `TALKBOARD_HOME`). Nothing is sent anywhere.
- When a board is done with, delete it in the list or with `talkboard delete <board>`. Its files stay in the `deleted` folder next to the others, so a mistake can be undone. To remove them for good, empty that folder.

## Not there yet

- Drawing by hand, moving boxes
- Notifications when an answer arrives
- Telling several people apart; every comment is from the same "you"

## Development

```bash
npm ci
npm run build   # builds the page into dist/
npm test        # includes a run in a real browser; needs Chrome or Chromium
```

[MIT License](LICENSE). The icons keep the licenses of their projects (ISC, MIT, Apache-2.0), listed in [icons.LICENSE](scripts/icons.LICENSE). Kubernetes is a trademark of The Linux Foundation.
