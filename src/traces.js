// Takes out of a board what nobody sees on it: notes in the source, and what a camera or an editor wrote into a picture, such as where a photo was taken.
import zlib from 'node:zlib'

const LOOKS = [0x112, 0x11a, 0x11b, 0x128], SIZES = [0xa001, 0xa002, 0xa003], MORE = 0x8769

/** Of a block of Exif only what browsers turn and size a photo by. Null when there is nothing of that. */
function looksOf(exif) {
  const end = { II: 'LE', MM: 'BE' }[exif.toString('latin1', 0, 2)]
  if (!end) throw new Error('not Exif')
  const u16 = (at) => exif[`readUInt16${end}`](at), u32 = (at) => exif[`readUInt32${end}`](at)
  const entries = (at) => Array.from({ length: u16(at) }, (_, i) => at + 2 + i * 12)
  const wanted = (at, tags) => entries(at).filter((e) => tags.includes(u16(e)) && [3, 4, 5].includes(u16(e + 2)) && u32(e + 4) === 1)
  const first = u32(4), more = entries(first).find((e) => u16(e) === MORE)
  const main = wanted(first, LOOKS), sub = more ? wanted(u32(more + 8), SIZES) : []
  if (!main.length && !sub.length) return null
  const size = (n) => 2 + n * 12 + 4, subAt = 8 + size(main.length + (sub.length ? 1 : 0))
  let far = subAt + (sub.length ? size(sub.length) : 0)
  const out = Buffer.alloc(far + 8 * [...main, ...sub].filter((e) => u16(e + 2) === 5).length)
  exif.copy(out, 0, 0, 4)
  out[`writeUInt32${end}`](8, 4)
  const put = (at, list, link) => {
    out[`writeUInt16${end}`](list.length + (link ? 1 : 0), at)
    list.forEach((e, i) => {
      const to = at + 2 + i * 12
      exif.copy(out, to, e, e + 12)
      if (u16(e + 2) !== 5) return
      out[`writeUInt32${end}`](far, to + 8)
      exif.copy(out, far, u32(e + 8), u32(e + 8) + 8)
      far += 8
    })
    if (!link) return
    const to = at + 2 + list.length * 12
    out[`writeUInt16${end}`](MORE, to)
    out[`writeUInt16${end}`](4, to + 2)
    out[`writeUInt32${end}`](1, to + 4)
    out[`writeUInt32${end}`](link, to + 8)
  }
  put(8, main, sub.length ? subAt : 0)
  if (sub.length) put(subAt, sub)
  return out
}

const EXIF = Buffer.from('Exif\0\0')

function jpeg(b) {
  const out = [b.subarray(0, 2)]
  for (let at = 2; ;) {
    if (b[at] !== 0xff) throw new Error('not a marker')
    const mark = b[at + 1]
    if (mark === 0xff) { at++; continue }
    if (mark === 0xd9) return Buffer.concat([...out, b.subarray(at, at + 2)]) // what comes after it is another picture, with Exif of its own
    let end = at + 2 + b.readUInt16BE(at + 2)
    const body = b.subarray(at + 4, end), starts = (word) => body.toString('latin1', 0, word.length) === word
    if (mark === 0xda) { // the picture itself goes on to the next marker
      while (end < b.length && !(b[end] === 0xff && b[end + 1] && b[end + 1] !== 0xff && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++
      if (end >= b.length) return Buffer.concat([...out, b.subarray(at)]) // cut off; browsers show what there is
    }
    const looks = mark === 0xe1 && starts('Exif\0\0') && looksOf(body.subarray(6))
    if (looks) {
      const head = Buffer.from([0xff, 0xe1, 0, 0])
      head.writeUInt16BE(2 + EXIF.length + looks.length, 2)
      out.push(head, EXIF, looks)
    } else if (mark === 0xe0 ? starts('JFIF') : mark === 0xe2 ? starts('ICC_PROFILE') : mark === 0xee ? starts('Adobe') : !(mark >= 0xe0 && mark <= 0xef) && mark !== 0xfe) out.push(b.subarray(at, end))
    at = end
  }
}

const PNG = /^(IHDR|PLTE|IDAT|IEND|tRNS|gAMA|cHRM|sRGB|iCCP|cICP|mDCV|cLLI|sBIT|bKGD|pHYs|acTL|fcTL|fdAT)$/
function png(b) {
  const out = [b.subarray(0, 8)]
  for (let at = 8; ;) {
    const end = at + 12 + b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8)
    if (end > b.length) throw new Error('cut off')
    const looks = type === 'eXIf' && looksOf(b.subarray(at + 8, end - 4))
    if (looks) {
      const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('eXIf'), looks, Buffer.alloc(4)])
      chunk.writeUInt32BE(looks.length, 0)
      chunk.writeUInt32BE(zlib.crc32(chunk.subarray(4, -4)), chunk.length - 4)
      out.push(chunk)
    } else if (PNG.test(type)) out.push(b.subarray(at, end))
    if (type === 'IEND') return Buffer.concat(out)
    at = end
  }
}

function webp(b) {
  const out = [Buffer.from(b.subarray(0, 12))], whole = Math.min(b.length, 8 + b.readUInt32LE(4))
  let flags, turned = false
  for (let at = 12; at + 8 <= whole;) {
    const type = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4), end = at + 8 + size + (size % 2)
    if (at + 8 + size > b.length) throw new Error('cut off')
    if (type === 'VP8X') out.push(flags = Buffer.from(b.subarray(at, end)))
    else if (/^(VP8 |VP8L|ALPH|ANIM|ANMF|ICCP)$/.test(type)) out.push(b.subarray(at, end))
    else if (type === 'EXIF') {
      const body = b.subarray(at + 8, at + 8 + size), looks = looksOf(body.subarray(0, 6).equals(EXIF) ? body.subarray(6) : body)
      if (looks) {
        const head = Buffer.from('EXIF\0\0\0\0')
        head.writeUInt32LE(looks.length, 4)
        out.push(head, looks) // its length is always even
        turned = true
      }
    }
    at = end
  }
  if (flags) flags[8] = (flags[8] & ~0x0c) | (turned ? 0x08 : 0)
  const all = Buffer.concat(out)
  all.writeUInt32LE(all.length - 8, 4)
  return all
}

function gif(b) {
  const table = (flags) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0)
  let at = 13 + table(b[10])
  const out = [b.subarray(0, at)]
  for (;;) {
    const from = at, kind = b[at], label = b[at + 1]
    if (kind === 0x3b) return Buffer.concat([...out, b.subarray(at, at + 1)])
    if (kind !== 0x21 && kind !== 0x2c) throw new Error('not a block')
    at += kind === 0x21 ? 2 : 11 + table(b[at + 9])
    const name = b.toString('latin1', at + 1, at + 12)
    while (b[at]) at += 1 + b[at]
    if (at >= b.length) throw new Error('cut off')
    at++
    if (kind === 0x2c || (label !== 0xfe && (label !== 0xff || /^(NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(name)))) out.push(b.subarray(from, at))
  }
}

/** `tag` up to its end, or alone when it closes itself, as tags in a drawing may. */
const whole = (tag, name) => `<${tag}(?![\\w-])(?:"[^"]*"|'[^']*'|[^"'>])*>(?:(?<=/>)|[^]*?</${name}\\s*>)`
/** Notes, the folder a drawing was saved in, and tags that act without being seen: <meta> can lead to another page. */
const UNSEEN = new RegExp([`(${whole('(style|script)', '\\2')})`, whole('metadata', 'metadata'),
  /<!--(?:-?>|[^]*?(?:--!?>|$))|<(?:meta|link|base)(?![\w-])[^>]*>|\s(?:sodipodi:(?:docname|absref)|inkscape:export-filename)\s*=\s*(?:"[^"]*"|'[^']*')/.source].join('|'), 'gi')
const unseen = (text) => text.replace(UNSEEN, (_, kept) => kept ?? '')

/** A drawing in quotes may hold spaces and the other quotes. It ends before a #part of it, and before the size in a srcset. */
const DATA = /(["'])\s*data:([^,"'()\s<>]*);base64,([\w+/=%\s-]+)\1|data:([^,"'()\s<>&]*);base64,([\w+/=%-]+)|(?<=(["'])\s*)(data:image\/svg\+xml[^,"'()\s<>]*,)((?:(?!\6|#|\s[\d.]+[wx]\s*[,"'])[^])+)|(data:image\/svg\+xml[^,"'()\s<>]*,)([^"'()\s<>#&]+)/gi

/** `kept` counts the pictures of a kind that cannot be cleaned here, such as AVIF. They stay as they are. */
export function withoutTraces(source) {
  const kept = new Set()
  /** Cleaned bytes, or null when this is not a picture at all. */
  const picture = (bytes, type) => {
    const starts = (word, at = 0) => bytes.toString('latin1', at, at + word.length) === word
    if (starts('\xff\xd8')) return jpeg(bytes)
    if (starts('\x89PNG\r\n\x1a\n')) return png(bytes)
    if (starts('RIFF') && starts('WEBP', 8)) return webp(bytes)
    if (starts('GIF8')) return gif(bytes)
    if (/^image\/svg/i.test(type)) {
      const text = bytes.toString()
      if (!Buffer.from(text).equals(bytes)) throw new Error('not UTF-8')
      return Buffer.from(clean(text))
    }
    if (type && !/^image\//i.test(type)) return null
    throw new Error('unknown')
  }
  const clean = (text) => unseen(text).replace(DATA, (all, quote, quotedType, quoted, plainType, plain, _, quotedHead, quotedDrawing, plainHead, plainDrawing) => {
    try {
      const drawing = quotedDrawing ?? plainDrawing
      if (drawing) {
        const before = decodeURIComponent(drawing), after = clean(before)
        if (/^\s*(?:<|&lt;)/.test(before) && !/<\/(?:\w+:)?svg\s*>/i.test(before)) throw new Error('not the whole drawing')
        if (before === after) return all
        if (/[&\\]/.test(drawing)) throw new Error('written in a way that HTML or CSS reads first')
        return (quotedHead ?? plainHead) + encodeURIComponent(after).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
      }
      const type = quotedType ?? plainType, end = quoted?.match(/\s[\d.]+[wx]\s*$/)?.[0] ?? '' // of a srcset
      const bytes = Buffer.from((plain ?? quoted.slice(0, quoted.length - end.length)).replace(/%([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'base64')
      const after = picture(bytes, type)
      if (!after || after.equals(bytes)) return all
      const url = `data:${type};base64,${after.toString('base64')}`
      return quote ? quote + url + end + quote : url
    } catch {
      kept.add(all)
      return all
    }
  })
  return { source: clean(source), kept: kept.size }
}
