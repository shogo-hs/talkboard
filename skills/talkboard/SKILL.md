---
name: talkboard
description: Draw a design, a plan or an explanation as a picture the person can open on a phone or a PC, point at and comment on, then read the comments and redraw. Use it when a design is being discussed, when an explanation has parts that relate to each other, when options need comparing, when the person wants a slide or ideas for one, when there are numbers to show, or when they ask for a diagram, a picture, a whiteboard, a slide, a chart, a graph, 図, 図解, 可視化, 板, スライド, パワポ, グラフ, チャート or talkboard.
---

# talkboard: talk about a design over a picture

A **board** is one HTML file. The person opens it, taps the thing they mean and writes a comment there. You get the comment with the id of that thing, answer it, and redraw.

## The loop

1. Write the board to a file named after the project and the subject, e.g. `shop-checkout.html`. The file name is the board's name, and all projects share one list: with a plain `architecture.html` you would draw over the board of another project.
2. `talkboard show shop-checkout.html --note "what is new in this version"`. It checks the board at a PC and a phone width, prints two screenshots and the problems it measured, and publishes.
3. **Look at both screenshots.** Fix what is wrong and show again. The check finds overlaps, tiny text, arrows that run through boxes, rows that broke and boxes that touch, and says what to write instead; it does not know whether the picture makes sense. Cover the words, as described below, and ask what is still visible.
4. Give the person the address, and the one "on another device" when `show` prints it (the first opens only on this machine), with one or two sentences on what you want them to look at or decide.
5. `talkboard wait shop-checkout` blocks until they comment. If your shell tool can run a command in the background and wake you when it ends, use that. Otherwise run it in the foreground with a limit your tool allows (`--timeout 100`; exit code 2 means no comments yet) and repeat.
6. For every comment: change the board if the design should change, and always answer in the thread, `talkboard reply shop-checkout/3 "…"`. Then go back to step 5.

Answer in the thread, not only in chat: that is where the person is looking. A question gets an answer, or a question back, not silent edits. If a comment would make the design worse, say so in the thread and why. Add `--done` only when nothing is left to say; otherwise leave closing to the person.

## Find the picture before you write boxes

A row of equal boxes with words in them is a text in disguise: the person still has to read everything and build the picture in their head. Before you write any HTML:

1. **Say what the person should see happen**, in one sentence with a verb: "five people get in and the sixth waits outside", not "connection pool architecture". No verb means you do not know yet what the board is about.
2. **Pick the shape that behaves like that sentence**, from the table below. The shape carries the idea; the words only name its parts.
3. **Make that one picture big**, right under the `<h1>`. What it leaves out goes below, smaller, or on another board.
4. **Put the cast in it.** Draw the people, machines and places that act as things one recognises at a glance: a person, a van, a house. Large, at the spot where they act, the same each time they come back, with the name beside them. `pic="robot worry map"` draws them, see [Pictures](#pictures). Let what happens show on them: the one who is out is faint, the full one is full. The scene should be there before the first word is read.
5. **Exaggerate what matters and drop the rest.** A box that would not be missed goes away, even if the system has it.
6. **Cover the words.** Look at the screenshot and ignore all text. Can you still see what grows, moves, waits, breaks or is left over? If only equal boxes and arrows remain, go back to step 2, unless "who is connected to whom" really is the question.

| The person should see | Draw | Not |
|---|---|---|
| how much more, how much less | bars from one shared line, at true scale. Length and position are read more exactly than area or angle | numbers in boxes, circles of different size |
| what happens at the same time, what waits for what | one lane per actor on a shared time axis; the width is the duration | boxes in a chain |
| a limit, a queue, something running out | the places themselves: filled, free, and the ones left outside | "max 5" in a box |
| many becoming few | a field of small marks, then fewer, each mark one real item | a funnel with labels |
| a threshold, a rule that sorts | a line with a cut, real cases on both sides, the doubtful one near the cut | a decision diamond |
| what changed, what stayed | the same thing twice, in the same place and size, only the change coloured | two lists |
| where it goes wrong, and for whom | the path, broken at that spot, and what the person sees then | an arrow labelled "error" |
| something tried and given up, or kept | branches; the dropped ones end and fade, the kept one goes on | a list of steps |
| what is inside what, who can reach what | areas inside areas; what is cut off stands outside the wall | arrows labelled "contains" |
| something that comes round again | a closed ring with the thing that travels on it | a chain with an arrow back |
| what using it feels like | the screens in order, with real content, and the moment that hurts | boxes named "UI" |
| two wishes that pull against each other | two axes, every option at its place | a table of pros and cons |
| an idea with no shape of its own | an everyday thing that behaves the same way, with the real names written on its parts | a metaphor that fits in one point only |

Up is more or better, left to right is earlier to later. Show a process as a few still steps, not as an animation. Draw the same idea with the same shape everywhere on the board. Who acts gets a picture; a picture that only decorates a heading costs attention and goes.

Expressive pictures mislead in their own ways. Look for these before you show the board:

- **A size that means nothing.** People read every length and height as an amount. If a size only comes from the layout, make those parts equal, or break the bar visibly.
- **A colour with a second job.** If brown is the person's voice, it cannot also be the count of successes further down.
- **A copy that does not look like one.** When a thing appears again, keep its proportions, colours and name, so it is recognised before it is read.
- **Something lost that is simply missing.** Draw what is covered, dropped or forgotten as a faint or struck-out mark. An empty place looks as if nothing was ever there.

Some pictures to start from. They are plain HTML in per cent and grid columns, so they also fit a phone. Change the content, keep the idea.

**A scene.** Weak: `Courier → Delivery failed → Neighbour`. Better: you see who is missing and where the parcel ends up. The words in `pic` put a picture together: who, how they feel, what they hold.

```html
<div class="cast">
  <div id="courier" pic="courier worry package"><strong>The courier</strong>has a parcel</div>
  <div id="aya" pic="woman faint"><strong>Aya</strong>is out</div>
  <div id="neighbour" pic="friend happy package"><strong>The neighbour</strong>keeps it for her</div>
</div>
```

**Same time.** Weak: `Order → Kitchen → Bar → Table`. Better: you see that the bar starts late on purpose.

```html
<tb-lanes style="--span: 12">
  <div><b>Kitchen</b><span id="pasta" style="--from: 0; --to: 12">pasta, 12 min</span></div>
  <div><b>Bar</b><span id="drinks" data-tone="amber" style="--from: 9; --to: 12">drinks, 3</span></div>
</tb-lanes>
```

**A limit.** Weak: a box "Connection pool (max 5)". Better: the sixth stands outside.

```html
<style>
  .seats { display: flex; gap: 6px; margin: 12px 0; }
  .seats i { flex: 1; max-width: 64px; height: 56px; border-radius: 8px; border: 2px solid var(--line); background: var(--gray-bg); }
  .seats .out { border: 2px dashed var(--red); background: none; margin-left: 28px; }
</style>
<div class="seats" id="pool"><i></i><i></i><i></i><i></i><i></i><i class="out" id="sixth"></i></div>
<p>5 connections are in use. <b style="color: var(--red)">The 6th request waits</b> until one is given back.</p>
```

**Many to few.** Weak: `Search → Filter → Result`. Better: every dot is one house, and the size of the cut is visible.

```html
<style>.dots { --d: 14px; height: calc(var(--rows) * var(--d)); width: calc(var(--cols) * var(--d)); background: radial-gradient(circle, var(--c, var(--line)) 38%, transparent 42%) 0 0 / var(--d) var(--d); }</style>
<div class="row top">
  <div id="all"><div class="dots" style="--cols: 20; --rows: 10"></div>200 houses in town</div>
  <div id="near"><div class="dots" style="--cols: 6; --rows: 3"></div>18 near the station</div>
  <div id="picked"><div class="dots" style="--cols: 1; --rows: 1; --c: var(--blue); --d: 30px"></div>1 with a garden</div>
</div>
```

**A threshold.** Weak: a diamond "score > 70?". Better: you see how close the wrong one is.

```html
<style>
  .scale { position: relative; height: 96px; margin: 24px 0; background: linear-gradient(to right, var(--gray-bg) var(--cut), var(--green-bg) var(--cut)); border-radius: 8px; }
  .scale::before { content: ""; position: absolute; left: var(--cut); top: -10px; bottom: -10px; border-left: 3px solid var(--ink); }
  .scale span { position: absolute; left: var(--at); bottom: 12px; translate: -50%; text-align: center; white-space: nowrap; }
  .scale span::after { content: ""; display: block; width: 14px; height: 14px; margin: 2px auto; border-radius: 50%; background: var(--dot, var(--line)); }
</style>
<div class="scale" id="cut" style="--cut: 70%"><span style="--at: 22%">spam</span><span id="invoice" style="--at: 62%; --dot: var(--red)">real<br>invoice, 62</span><span style="--at: 88%">letter, 88</span></div>
<p>Mail above 70 is delivered. One real invoice falls just short.</p>
```

**What changed.** Weak: "adds the tax to the receipt". Better: both receipts, same size, one line coloured.

```html
<style>
  .paper { width: 190px; border: 1.5px solid var(--edge); padding: 14px; }
  .paper div { display: flex; justify-content: space-between; padding: 3px 6px; }
  .paper .new { background: var(--green-bg); font-weight: 700; }
</style>
<div class="row top">
  <div class="paper" id="before"><div>Tea<span>¥500</span></div><div>Cake<span>¥600</span></div><div>&nbsp;</div><div>Total<span>¥1,100</span></div></div>
  <div class="paper" id="after"><div>Tea<span>¥500</span></div><div>Cake<span>¥600</span></div><div class="new">of which tax<span>¥100</span></div><div>Total<span>¥1,100</span></div></div>
</div>
```

**Where it breaks.** Weak: an arrow labelled "error". Better: the mail never arrives, and you see who is left standing there.

```html
<div class="row">
  <div id="shop" pic="server"><strong>The shop</strong>has the ¥8,000</div>
  <div id="buyer" pic="customer worry"><tb-say>You have no tickets?</tb-say><strong>The buyer</strong>has paid</div>
</div>
<tb-link from="shop" to="buyer" does="lost" carry="letter">mail server down</tb-link>
```

## What to draw

Decide the one question the board answers, and put the answer in the `<h1>`. "Orders are saved before payment, so a failed payment can be retried" helps; "Architecture" does not.

- **Show the real thing when looks or content are the question, the structure when relations are.** The real thing is a small mock-up in HTML, a sample record, a before and an after. Put both on the board only when both are being discussed.
- **Account for every fact before you write HTML.** List what you know as "who gives what to whom". The list is a check, not the layout: the scenes that show something change stay the main thing. Find each line of the list a place in them, as an arrow or something one sees happen, between the two that really do it, with nobody skipped in between. What you leave out on purpose, name in one small line at the bottom.
- **Draw a thing again when it has changed**, off, then on, then off again, and show the change on it. When nothing about it has changed, hang the next arrow on the one that is already there: a copy makes the board longer and hides that it is one thing.
- **Follow one concrete example** ("Aya orders two books") through the picture rather than naming abstract parts.
- **Put words beside what they describe**, a few at a time. No legend, no numbers that point to a list below, no long text under the picture.
- **Between 5 and 12 things on a board.** More than that: draw the overview and split the rest into other boards, or sections with an `<h2>`.
- **Position means something**: time or flow from left to right, detail from top to bottom, things that belong together inside one `.group`.
- **Colour means something**: one `data-tone` for one idea (new, at risk, outside our control). Leave everything else plain.
- **When something has to be chosen, show two or three options side by side**, drawn the same way, each with what it gives and what it costs in a few words. Say which one you would take and how you would improve it. Once one is chosen, draw only that one.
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
| `.row` `.col` `.grid` | things side by side, stacked, or in equal cells. `.row` stacks on a phone; on a PC, one that would break between things joined by arrows first narrows its gaps, words and pictures. Add `tight` for small gaps, `top` to align tops |
| `.box` `.db` `.person` `.note` | a box, a data store, a person or outside party, a remark |
| `.group` with an `<h3>` | a named area around other things |
| `data-tone="blue"` | also `green` `amber` `red` `purple` `gray`; on boxes, groups, notes and arrows |
| `data-state="undecided"` | a sketched outline; `data-state="unchecked"` a grey one with "not checked" written in it. On boxes, stores, people and groups; arrows that touch them follow |
| `icon="database"` | a small picture: at the left of a box, store or person, before the words of a heading or text. `icon="color:hospital"` is a coloured one, `flag:jp` a flag, `k8s:pod` a part of Kubernetes. Find names with `talkboard icons truck hospital` |
| `pic="robot worry map"` | a large coloured picture above the words, put together from words. See [Pictures](#pictures) |
| `<tb-link from="a" to="b">label</tb-link>` | an arrow; the label is optional and should be one to four words. Add `dashed` or `both`, or say [what happens on the way](#what-an-arrow-says) |

- Give an `id` to everything a person may want to talk about. Make it a name (`orders`), not a number. Text without an id can be pointed at too, but the comment comes loose when the words change.
- Give an `icon` to things of different kinds, so they can be told apart before reading. Keep the words, the name of the product included: a picture alone gets misread. Leave it out where every box would get the same one.
- Use line icons or coloured ones for the boxes of one board, not both. Line icons suit a design; coloured ones suit a picture for people outside the trade.
- Company logos (`icon="slack"`, `postgresql`, `aws`) work once the person has installed the logo pack on the machine that runs the server. talkboard does not ship logos, because they belong to their companies. The check prints the command when a logo is missing: ask the person before you install it, or use a line icon.
- Things joined by an arrow should be neighbours. If the check says an arrow runs across something, move the boxes; do not add bends.
- Plain HTML works: headings, tables, lists, `<img src="local.png">` (it is embedded). Add your own `<style>` for mock-ups. Use the variables `--paper --ink --soft --edge --blue --blue-bg …`; they follow dark mode.
- Scripts do not run and nothing is loaded from the network.

## What an arrow says

A plain arrow only says "goes to". When something happens on the way, say it on the `<tb-link>`, and it shows without a word:

| Write | The person sees | For example |
|---|---|---|
| `carry="letter"` | the thing itself on the line; any word of `pic` | what is handed over: an order, a key, money |
| `flow="5"` | a line as thick as the amount, from `1` to `5` | where most of them go, next to a thin one |
| `does="lost"` | a cross, and dots where it should have gone on | mail that never arrives |
| `does="stopped"` | a wall before the target | no permission, a firewall, a rule |
| `does="reply"` | one line there, a blue one back | a question and its answer; no second `<tb-link>` |
| `does="retry"` | an arrow going round on the line | trying again and again |
| `does="slow"` | a wavy line with a clock on it | arrives, but later: a queue, a night job |
| `does="becomes"` | a broad block arrow | the same thing, before and after |

`carry`, `flow`, `does`, a label, `dashed` and `data-tone` go together: `<tb-link from="shop" to="aya" does="slow" carry="package">tomorrow</tb-link>`. Compare two or more `flow`s on one board; a single thick arrow has no meaning. If every arrow does something special, none stands out: leave the ordinary ones plain.

## More shapes

| Write | Get |
|---|---|
| `<tb-say>Where is it?</tb-say>` inside a `pic` | a speech bubble beside the picture |
| `<div pic="person" count="3/10">` | ten of them, seven faint. `count="7"` draws seven; up to 100 |
| `<tb-ring>¥30,000</tb-ring>` | a hand-drawn circle around the words that matter; one on a board |
| `<div class="group wall">` | an area shut off by a double wall; what may not come in stands outside |
| `<tb-zoom>` with two children | the whole in a circle, and a part of it enlarged beside it. Let the part stand out in the whole too: `count="4/5"` for the fifth |
| `<tb-brace>`, the last child is the name | one brace under several things, with the name of the set |
| `<tb-lanes style="--span: 12">` | a shared time axis. One `<div>` for each who works: the name first, then `<span style="--from: 0; --to: 3">` for each piece of work, or `--at: 3` for one moment, counted in the units of `--span` |
| `<tb-lanes arrows ticks="Apr May Jun">` | a schedule: chevrons instead of bars, the months above, and if you like the weeks, a line for today and diamonds for the days that matter. See below |
| `<tb-stairs>` with up to six children | each one stands a step higher than the one before |

```html
<div class="row">
  <div class="group wall" id="office"><h3>Office network</h3><div pic="database" id="orders">orders</div></div>
  <div pic="thief" id="stranger">a stranger</div>
</div>
<tb-link from="stranger" to="office" does="stopped"></tb-link>
```

A schedule:

```html
<tb-lanes arrows ticks="Apr(1w 2w 3w 4w) May(1w 2w 3w 4w 5w) Jun(1w 2w 3w 4w)" now="5.5 today">
  <div><b>Plan</b><span id="ask" style="--from: 0; --to: 2">interviews</span><span id="spec" style="--from: 2; --to: 4">decide what to build</span></div>
  <div><b>Build</b><span id="build" data-tone="green" style="--from: 3; --to: 9">screens and server</span></div>
  <div><b>Open</b><span id="open" data-tone="purple" style="--at: 11">open to all</span><span id="watch" data-tone="purple" style="--from: 11; --to: 13">watch</span></div>
</tb-lanes>
```

- `ticks` names the months, and in brackets the weeks of each, as many as that month has. `--from`, `--to`, `--at` and `now` count those weeks from the left edge, from 0: the first week of May here is `--from: 4; --to: 5`. A day inside a week is a fraction: `--at: 9.4`. With months only, one month is one unit; for a finer count add `style="--span: 12"`, which the months then share evenly.
- `--at` instead of `--from` and `--to` makes a diamond on one day: a deadline, a decision, a release. Its name stands beside it. It works without `arrows` too.
- `now="5.5 today"` draws the line for today, with the name you give it. Write the name in the language of the board. The line is red, so give the work other colours.
- What overlaps in one lane moves to a row below by itself, and a chevron or a bar too short for its words carries them underneath, so it also fits a phone. A bar cannot do that when it holds a picture, or when an arrow starts or ends at it. On a slide with no room below, the words of a bar stay in it and a long word in a chevron is cut at the tip, which the check does not always report. Give those a word that fits. Up to three months with weeks read well there; for half a year the weeks shrink to bare numbers, so leave them out unless they matter. Keep the words short, and give one colour to one kind of work.

## Pictures

`pic` puts a person, a robot or a thing on the board, drawn from plain words. Everyone can hold everything, so there are far more pictures than words.

```html
<div class="row">
  <div id="plan" pic="person think map"><strong>Plan</strong>a person says where to go</div>
  <div id="build" pic="robot focus wrench"><strong>Build</strong>an agent writes the code</div>
  <div id="check" pic="robot purple magnifier bug"><strong>Check</strong>another agent looks for mistakes</div>
</div>
<tb-link from="plan" to="build"></tb-link>
<tb-link from="build" to="check"></tb-link>
```

| Words, in this order | For example |
|---|---|
| who | `person` `woman` `man` `customer` `support` `worker` `boss` `thief` `robot` `robots` `crowd` |
| a face or a gesture, for people and robots | `happy` `worry` `focus` `alert` `sleep` `angry` `think`, `cheer` `wave` `point` `ponder` |
| up to two things in the hands; or one thing alone, and one more on it: `database lock` | `map` `key` `laptop` `package` `server` `fire` `scale` `clock` `rocket` |
| after the one it belongs to: a colour, a state, how full | `robot red`, `server broken`, `database over`, `battery low`, `doc ok`, `letter many` |

`talkboard pics` prints every word, `talkboard pics money` finds some. `sign="3 left"` puts a few letters on a sign in the hand.

- `pic` goes on a plain `<div>` or a `.box`, with the words under it; on a phone they move beside it. In a heading, a paragraph, a list or a table it is as tall as the line. `style="--pic: 200px"` sets another size. `.cast` lines up many, three to a row on a phone.
- What someone holds can be pointed at by itself: the map above is `#plan.map`.
- One role keeps one figure and one colour on the whole board. Only the face, the state and the hands change.
- Let the picture say what happens, not what the word is: a queue that overflows is `bucket over`, not `queue`. If the picture would be the same after things went wrong, it says nothing yet.
- Keep the name beside it. Small pictures get misread, and the person needs a word to answer with.
- For a design among engineers, plain boxes are often enough. Pictures are for who acts, what goes wrong and what gets carried.

## Charts

When there are numbers, write them as CSV in a `<tb-chart>`, the first line naming the columns. talkboard draws, at the width it gets, so words keep their size on a phone and in a slide. Every bar, dot, line and flow can be pointed at by its name.

```html
<tb-chart id="drinks" type="line" title="Matcha latte passed caffè latte in autumn" sub="cups a month" focus="Matcha latte" unit=" cups" look="night" source="Shop register, 2026">
month,Caffè latte,Matcha latte,Tea
2026-07,760,560,360
2026-08,770,640,350
2026-09,800,760,390
2026-10,790,880,410
<tb-note at="2026-09, Matcha latte">new tea from Uji</tb-note>
</tb-chart>
```

Start from what the person should see, then take the type:

| They should see | `type` | Columns |
|---|---|---|
| who is ahead, by how much | `bars` (lying, for names), `columns` (standing, for times) | name, number; more number columns make groups |
| from before to after | `slope` (who rose, who fell), `dumbbell` (how far each one moved) | name, before, after |
| how it went | `line`, `area` (from zero, filled), `number` (one figure, large, with its curve) | time, one column for each line |
| how it went, for many | `multiples` (a small chart for each), `stream` (what came and went), `bump` (places in a ranking) | time, one column for each |
| what it is made of | `stack` (with `share`: each row is 100%), `donut` and `waffle` (up to five parts), `treemap` (many parts) | name, one column for each part; donut and waffle: name, number; treemap: group, name, number |
| what added and what took away | `waterfall` | name, change; `=` is a total |
| where they go, where they are lost | `sankey`, `funnel` | from, to, number; funnel: step, number |
| how spread out it is | `swarm` (a dot for each, at the median a line), `histogram`, `ridge` (many groups over each other) | name, number, group; histogram: number; ridge: group, number, one line for each measurement |
| how spread out it is, group against group | `box` (middle half, median, what lies far out), `violin` (the whole shape, when there may be two humps; from about 30 numbers a group) | group, number, one line for each measurement; the chart counts the quartiles itself, and calls far out what is over 1.5 boxes away from the box. A third column names what lies far out |
| how sure it is | `error` (the mean and its range; `line="0 no difference"` shows who is clear of it) | name, mean, low, high; or name, mean, plus-minus. Say in `sub` what the range is, "95% interval" or "standard deviation", and of how many |
| for or against | `diverge` (against to the left, for to the right, neither across the middle; with `share` in percent). Two columns make a population pyramid | name, then the answers in order, from strongly against to strongly for |
| what goes with what | `scatter` | name, x, y, and if you like size and group |
| when, in a pattern | `heat` (two directions), `calendar` (a square for each day), `radial` (months or hours in a circle) | row name, one column for each; calendar: 2026-04-01, number; radial: name, number |
| strong here, weak there | `radar`, up to three | what is judged, one column for each |

- **The `title` is what the chart proves**, as a sentence: "The station shop sold twice as much as the next", not "Sales by shop". Check it against the numbers. What is measured, and of whom, goes in `sub`, where they come from in `source`.
- **`focus="Station"` is what makes a chart strong.** The named ones keep their colour, everything else turns grey, and the name takes that colour in the title too. One, at most three. Without it all are the same colour, or one colour each.
- `look="night"` glows on dark blue, `look="paper"` is red and ochre on cream. Both work in the light and in the dark. Use them for the one chart that should stay in mind, on a slide or at the top; leave them out where charts stand among boxes and text. One look on a board. Alone on a slide, a chart with a look fills all of it.
- `<tb-note at="name">` writes a few words at one mark and draws a line to it. In charts with several columns the name is `row, column`. One or two; say why it bends, not that it does.
- `line="300 goal"` draws a limit across `bars`, `columns`, `line`, `area`, `scatter`, `box`, `violin` and `error`. `unit="%"` or `unit="$"` goes with every number. `smooth` rounds a line; `max="10"` sets the edge of a `radar`; `bins="20"` the bars of a `histogram`; `height="400"` any height.
- Sort `bars` yourself, largest first, unless the names have an order of their own.
- Two scales on one chart is not possible, on purpose. Make two charts side by side: `<div class="row">` holds them, on a slide as well.
- Numbers you made up are marked as such on the board. Never fill a gap with a guess: an empty cell leaves a gap in a line.

## Slides

When the person wants a slide, or does not know yet what picture their slide needs, take that work off them: they give the message, you think of the pictures.

1. **One slide, one message.** Write it as a sentence, that is the `<h2>`: "Decide on a picture first, and less is built twice", not "Our process". If they gave you notes or a text, say first which message you took from it.
2. **Draw two or three drafts of the same slide that show it in different ways**: a scene, lengths on one time axis, a before and an after, one large moment. The same layout in other colours is not another draft. Give each a `name`, start it with A, B, C, and say in it what the draft does.
3. Publish them on one board, say which one you would take and why, and let the person point at what they like. Then draw only the chosen one, further. `show` and `look` also print one 1920×1080 PNG for each slide, ready to put into PowerPoint or Keynote.

```html
<tb-slide id="a" name="A  the moment one notices">
  <h2>Decide on a picture first, and less is built twice</h2>
  <div class="row" style="justify-content: space-evenly">
    <div id="late" pic="woman angry"><strong>After it is built</strong>all over again</div>
    <div id="early" pic="woman point blueprint"><strong>On the drawing</strong>one line to move</div>
  </div>
</tb-slide>
<tb-slide id="b" name="B  how long it takes">…</tb-slide>
```

- A `<tb-slide>` is 960 × 540, and one px in it is one pt on a PowerPoint slide of 13.33 × 7.5 inches. Text is 16px there, nothing may be under 12. Pictures, arrows, schedules, charts and boxes all work inside; a chart takes the height that is left.
- **The words carry the slide, the pictures help to find them.** A picture is 64px there, about an eighth of the height; 34 to 46 in a table or a box. Three to six of one size, each with its name. Larger only when the picture itself is the message, and then one.
- **The parts of a slide that explains**, from the top: a `<small>` as the first thing says what the deck or chapter is about, the `<h2>` is the message in one line, an `<h3>` names the figure, then the figure, a `<tb-band>` with two or three things to remember, and a `<small>` as the last thing for notes and the source, at the bottom left.
- `<tb-band>` is a dark band along the bottom: `<tb-band><div icon="ear"><strong>Listens while it talks</strong>one or two lines</div>…</tb-band>`. `<tb-band side>` stands at the left instead and holds the `<h2>` too. One band on a slide.
- **One colour, light and dark, with greys, and one more colour at the one place to look at.** `style="--main: #0a5c4a"` changes the dark blue of titles and band.
- What the band says must agree with the figure and the note. "Nothing leaves the house" next to an arrow that goes out is the first thing a reader sees. Name the kind of thing next to a product name: "Haas-ja, speech recognition".
- A slide is a picture: it looks the same on every screen and in the dark, only smaller on a phone. A board with a slide on it holds slides only. Put what you want to say about them in the `name` or in chat.
- What is left between title and bottom edge is shared out evenly. `flex: 1` makes a part fill it. To reach the edges of the slide, add `margin: 16px -40px -44px !important`.
- Without a `name` slides are numbered, as in a deck. `class="cover"` is a title page, with an `<h1>`.
- Numbers you made up to show the idea are marked as such on the slide. They get copied into real talks.

## Other notations

Pick by what the picture is about, and mix them on one board:

| The picture shows | Use |
|---|---|
| parts and how they connect, flows, comparisons | boxes and arrows as above |
| who says what to whom in what order, states, tables and their relations, schedules | `<pre class="mermaid">` with a `sequenceDiagram`, `stateDiagram-v2`, `erDiagram` or `gantt` |
| numbers | `<tb-chart>`, see [Charts](#charts) |
| a shape, a map, anything where position itself is the content | inline `<svg viewBox>`; put `<g id="…">` around each thing a person may point at |
| a screen | HTML, at the size it will really have |

On a phone a `sequenceDiagram` wraps its words in narrower columns, which usually fits up to five participants. It can still scroll sideways when a name has a long word (`Authentication`), when notes stand outside the first or last participant, or when a slide or a written height has no room for more lines: `talkboard look` says so. Other Mermaid and SVG drawings do not rearrange themselves, they scroll sideways. Keep them narrow (`flowchart TD` rather than `LR`, about 360 units wide for SVG) or accept that the person has to scroll. `talkboard show diagram.mmd` and `talkboard show drawing.svg` also work.

## Commands

```
talkboard show <file> [--board name] [--title text] [--note text]   check and publish
talkboard look <file | board> [--dark]                              only check, with screenshots
talkboard wait [board…] [--timeout seconds]                         wait for comments
talkboard reply <board>/<thread> "text" [--done]                    answer
talkboard comments [board…] [--all]                                 open threads again, e.g. in a new session
talkboard source <board> [version]                                  what is on the board now
talkboard export <board> [file]                                     one HTML file for somebody without talkboard, or a PDF
talkboard icons <word…>                                             names for icon="…"
talkboard pics [word…]                                              words for pic="…"
talkboard list                                                      all boards
talkboard rename <board> "name"                                     what the list calls it
talkboard delete <board…>                                           put boards in the trash, for 3 days
talkboard trash                                                     what is in the trash, and until when
talkboard restore <board>                                           take a board out of the trash
```

The list calls a board by its `--title`, or else its `<title>` or first `<h1>`. The person can rename it there, and you can with `talkboard rename` when they ask. A name given that way stays when you draw again, even with `--title`. Commands and the address keep the old board name. The page shows that one as the board's ID, and the person can press it to copy it and hand it to you. When you are given an ID, or an address (the ID is its last part), you know the board: go straight to `talkboard source <ID>` and `talkboard comments <ID>`, without looking through the others. Only when the person says a name that no command knows, look it up in `talkboard list`.

A whiteboard is wiped when it is done with. Once the design is settled, ask whether the board can go, and delete it when the person agrees. Delete only the boards they agreed to: others in the list may belong to another agent's work. The person can mark a board as a favorite with the star in the list; `talkboard list` shows it as ★. A favorite cannot be deleted: leave it, and never take the star off yourself. A deleted board stays in the trash for 3 days, with its comments, and is then deleted for good. Until then `talkboard restore <board>` brings it back; if a new board has taken its name, it comes back as `<board>-2`.

When the person wants to give a board to somebody who has no talkboard, `talkboard export <board>` writes one HTML file that opens in any browser without a network, or they press "Export" on the page. Comments are not in it, but everything on the board is, and so are words that only its source has (hidden with CSS, `/* … */` in CSS, `%%` in Mermaid): take out what should not go along, say so, pass on every `note:` it prints, and leave sending the file to the person.

When they want a PDF, most often of slides, name the file so: `talkboard export <board> <board>.pdf`. Every slide becomes a page of 13.33 × 7.5 inches; the names of drafts and whatever stands outside the slides are not in it. Any other board becomes one page as long as the board, drawn as on a PC, and wider where the person would have to scroll sideways. Words can be selected, and nothing blurs when it is enlarged. The server draws it, so Chrome or Chromium has to be there.

Start a new session on an old board with `talkboard source` and `talkboard comments`, so you redraw what is there instead of starting over.

If the check cannot run because Chrome is missing or does not start, `talkboard show` publishes anyway and says "not checked". If your sandbox may be what stops Chrome, run `talkboard look <board>` outside it. As long as it is not checked, tell the person that you have not seen the picture. If a command says it was not allowed to do something, follow the message: look at the permissions of the path it names, or run the command again outside your sandbox, asking for permission if you have to.

## Without the CLI

Everything is plain HTTP. When a key is needed, send `Authorization: Bearer <key>`.

```
PUT  /api/boards/checkout            {"source": "<h1>…", "title": "…", "note": "…"}
GET  /api/wait?board=checkout&seconds=50      {"threads": [{"board", "id", "key", "label", "version", "messages"}]}
POST /api/boards/checkout/replies/3  {"text": "…", "done": false}
GET  /api/comments?board=checkout    open threads again, without waiting
GET  /api/boards/checkout            versions and threads
GET  /api/boards/checkout/source     the board as text
POST /api/boards/checkout/export/2   {}, version 2 as one file: {"html", "kept": pictures that could not be cleaned}
GET  /api/boards/checkout/pdf/2      version 2 as a PDF
PUT  /api/boards/checkout/title      {"title": "…"}, what the list calls it
DELETE /api/boards/checkout          puts it in the trash
GET  /api/trash                      what is there, and until when
POST /api/trash/checkout/restore     takes it out again
```

Send bodies as `application/json`. This way skips the check, so keep the board simple.
