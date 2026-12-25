---
name: talkboard
description: Draw a design, a plan or an explanation as a picture the person can open on a phone or a PC, point at and comment on, then read the comments and redraw. Use it when a design is being discussed, when an explanation has parts that relate to each other, when options need comparing, or when the person asks for a diagram, a picture, a whiteboard, 図, 図解, 可視化, 板 or talkboard.
---

# talkboard: talk about a design over a picture

A **board** is one HTML file. The person opens it, taps the thing they mean and writes a comment there. You get the comment with the id of that thing, answer it, and redraw.

## The loop

1. Write the board to a file, e.g. `checkout.html`.
2. `talkboard show checkout.html --note "what is new in this version"`. It checks the board at a PC and a phone width, prints two screenshots and the problems it measured, and publishes. The file name is the board's name.
3. **Look at both screenshots.** Fix what is wrong and show again. The check finds overlaps, tiny text and arrows that run through boxes; it does not know whether the picture makes sense.
4. Give the person the address, with one or two sentences on what you want them to look at or decide.
5. `talkboard wait checkout` blocks until they comment. If your shell tool can run a command in the background and wake you when it ends, use that. Otherwise run it in the foreground with a limit your tool allows (`--timeout 100`; exit code 2 means no comments yet) and repeat.
6. For every comment: change the board if the design should change, and always answer in the thread, `talkboard reply checkout/3 "…"`. Then go back to step 5.

Answer in the thread, not only in chat: that is where the person is looking. A question gets an answer, or a question back, not silent edits. If a comment would make the design worse, say so in the thread and why. Add `--done` only when nothing is left to say; otherwise leave closing to the person.

## What to draw

Decide the one question the board answers, and put the answer in the `<h1>`. "Orders are saved before payment, so a failed payment can be retried" helps; "Architecture" does not.

- **Show the real thing when looks or content are the question, the structure when relations are.** The real thing is a small mock-up in HTML, a sample record, a before and an after. Put both on the board only when both are being discussed.
- **Follow one concrete example** ("Aya orders two books") through the picture rather than naming abstract parts.
- **Put words beside what they describe**, a few at a time. No legend, no numbers that point to a list below, no long text under the picture. Words are not the enemy; words far from their picture are.
- **Between 5 and 12 things on a board.** More than that: draw the overview and split the rest into other boards, or sections with an `<h2>`.
- **Position means something**: time or flow from left to right, detail from top to bottom, things that belong together inside one `.group`.
- **Colour means something**: one `data-tone` for one idea (new, at risk, outside our control). Leave everything else plain.
- **When something has to be chosen, show two or three options side by side**, drawn the same way, each with what it gives and what it costs in a few words. Next to alternatives people praise less and judge harder; they do not come up with more improvements by themselves, so say which one you would take and how you would improve it. Once one is chosen, draw only that one.
- **What is undecided looks undecided**: `data-state="undecided"` on the thing draws it like a sketch, and a `.note` next to it asks the question. That is what the person should comment on. Remove the state when it is decided.
- **What you have not checked looks unchecked**: `data-state="unchecked"` greys the thing out and writes "not checked" on it. Use it for everything you took from a document, a name or a guess instead of the code, the data or the person. A tidy picture looks right even where it is wrong. Check it and remove the state, or leave it on.

When you redraw, **keep ids and keep things where they are**. Comments hang on ids, and people remember places. Change only what the change is about; the person sees what differs from the version they last saw.

## Boxes and arrows

Write boxes in HTML and say only what connects to what. talkboard draws the arrows after layout, so there are no coordinates to get wrong, and on a phone the rows stack and the arrows follow.

```html
<h1>Orders are saved before payment, so a failed payment can be retried</h1>

<div class="row">
  <div class="person" id="buyer">Buyer</div>
  <div class="box" id="api"><strong>Order API</strong>checks the stock, saves the order</div>
  <div class="col">
    <div class="db" id="orders">Orders</div>
    <div class="box" id="pay" data-tone="amber"><strong>Payment service</strong>run by another company</div>
  </div>
</div>

<tb-link from="buyer" to="api">2 books</tb-link>
<tb-link from="api" to="orders">saves “unpaid”</tb-link>
<tb-link from="api" to="pay" dashed>charges ¥3,200</tb-link>

<div class="note" id="q-retry">How long should we keep retrying?</div>
```

| Write | Get |
|---|---|
| `.row` `.col` `.grid` | things side by side, stacked, or in equal cells. `.row` stacks on a phone. Add `tight` for small gaps, `top` to align tops |
| `.box` `.db` `.person` `.note` | a box, a data store, a person or outside party, a remark |
| `.group` with an `<h3>` | a named area around other things |
| `data-tone="blue"` | also `green` `amber` `red` `purple` `gray`; on boxes, groups, notes and arrows |
| `data-state="undecided"` | a sketched outline; `data-state="unchecked"` a grey one with "not checked" written in it. On boxes, stores, people and groups; arrows that touch them follow |
| `icon="database"` | a small picture: at the left of a box, store or person, before the words of a heading or text. `icon="color:hospital"` is a coloured one, `flag:jp` a flag, `k8s:pod` a part of Kubernetes. Find names with `talkboard icons truck hospital` |
| `<tb-link from="a" to="b">label</tb-link>` | an arrow; the label is optional and should be one to four words. Add `dashed` or `both` |

- Give an `id` to everything a person may want to talk about. Make it a name (`orders`), not a number. Text without an id can be pointed at too, but the comment comes loose when the words change.
- Give an `icon` to things of different kinds, so they can be told apart before reading. Keep the words, the name of the product included: a picture alone gets misread. Leave it out where every box would get the same one.
- Use line icons or coloured ones for the boxes of one board, not both. Line icons suit a design; coloured ones suit a picture for people outside the trade.
- Company logos (`icon="slack"`, `postgresql`, `aws`) work once the person has installed the logo pack on the machine that runs the server. talkboard does not ship logos, because they belong to their companies. The check prints the command when a logo is missing: ask the person before you install it, or use a line icon.
- Things joined by an arrow should be neighbours. If the check says an arrow runs across something, move the boxes; do not add bends.
- Plain HTML works: headings, tables, lists, `<img src="local.png">` (it is embedded). Add your own `<style>` for mock-ups. Use the variables `--paper --ink --soft --edge --blue --blue-bg …`; they follow dark mode.
- Scripts do not run and nothing is loaded from the network.

## Other notations

Pick by what the picture is about, and mix them on one board:

| The picture shows | Use |
|---|---|
| parts and how they connect, flows, comparisons | boxes and arrows as above |
| who says what to whom in what order, states, tables and their relations, schedules | `<pre class="mermaid">` with a `sequenceDiagram`, `stateDiagram-v2`, `erDiagram` or `gantt` |
| a shape, a curve, a map, a chart, anything where position itself is the content | inline `<svg viewBox>`; put `<g id="…">` around each thing a person may point at |
| a screen | HTML, at the size it will really have |

Mermaid and SVG do not rearrange themselves on a phone, they scroll sideways. Keep them narrow (`flowchart TD` rather than `LR`, about 360 units wide for SVG) or accept that the person has to scroll. `talkboard show diagram.mmd` and `talkboard show drawing.svg` also work.

## Commands

```
talkboard show <file> [--board name] [--title text] [--note text]   check and publish
talkboard look <file | board> [--dark]                              only check, with screenshots
talkboard wait [board…] [--timeout seconds]                         wait for comments
talkboard reply <board>/<thread> "text" [--done]                    answer
talkboard comments [board…] [--all]                                 open threads again, e.g. in a new session
talkboard source <board> [version]                                  what is on the board now
talkboard icons <word…>                                             names for icon="…"
talkboard list                                                      all boards
talkboard delete <board…>                                           take boards off the list
```

A whiteboard is wiped when it is done with. Once the design is settled, ask whether the board can go, and delete it when the person agrees. Delete only the boards they agreed to: others in the list may belong to another agent's work. The files are kept in the `deleted` folder next to `boards` in the data folder (`~/.local/share/talkboard` unless `TALKBOARD_HOME` is set). To bring a board back, move its folder to `boards/<name>`, without the digits at the end.

Start a new session on an old board with `talkboard source` and `talkboard comments`, so you redraw what is there instead of starting over.

If the check cannot run because there is no Chrome, `talkboard show` publishes anyway and says so. Tell the person that you have not seen the picture.

## Without the CLI

Everything is plain HTTP. When a key is needed, send `Authorization: Bearer <key>`.

```
PUT  /api/boards/checkout            {"source": "<h1>…", "title": "…", "note": "…"}
GET  /api/wait?board=checkout&seconds=50      {"threads": [{"board", "id", "key", "label", "version", "messages"}]}
POST /api/boards/checkout/replies/3  {"text": "…", "done": false}
GET  /api/comments?board=checkout    open threads again, without waiting
GET  /api/boards/checkout            versions and threads
GET  /api/boards/checkout/source     the board as text
DELETE /api/boards/checkout          takes it off the list
```

Send bodies as `application/json`. This way skips the check, so keep the board simple.
