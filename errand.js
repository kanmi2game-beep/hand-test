// Keep a picture from a web page, on whatever device the board is plugged into. No model decides
// anything: the largest picture in view is taken, or the one the user points at. Every press is made
// only after the thing was seen, and what came of it is looked at before the next.
import { LetGo, wait } from './body.js'
import { called, groups } from './reading.js'

const SAVE_PICTURE = ['名前を付けて画像を保存', 'Save image as...'], SAVE = ['保存', 'Save']
const CTRL = 1, V = 25, ENTER = 40, ESC = 41, LEAST = 120, LESS = 4

export function webAddress(text) {
  text = text.trim()
  try {
    const url = new URL(text.includes('://') ? text : 'https://' + text)
    if (['http:', 'https:'].includes(url.protocol) && url.hostname && !/\s/.test(text)) return url.href
  } catch { /* told below */ }
  throw new LetGo('bad_address')
}

export const fileStem = text => [...text].filter(c => c >= ' ' && !'\\/:*?"<>|.'.includes(c)).join('').trim().slice(0, 60)

// What changed between two pictures: {share of the screen, box}
export function changed(a, b, level = 60) {
  const w = a.width, mask = new Uint8Array(w * a.height)
  let n = 0
  for (let i = 0; i < mask.length; i++) if (Math.abs(a.data[i * 4] - b.data[i * 4]) + Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]) + Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]) > level) { mask[i] = 1; n++ }
  return { share: n / mask.length, mask }
}

// Large rectangles of many colours on a plain ground, the largest first: [l, t, r, b] in the picture.
export function photos({ data, width, height }, scale) {
  const w = Math.floor(width / LESS), h = Math.floor(height / LESS), often = new Map()
  const at = (x, y) => (y * LESS * width + x * LESS) * 4, key = i => (data[i] >> 2) << 12 | (data[i + 1] >> 2) << 6 | data[i + 2] >> 2
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = key(at(x, y)); often.set(k, (often.get(k) ?? 0) + 1) }
  const ground = [...often].filter(([, n]) => n > w * h * 0.04).map(([k]) => [k >> 12 << 2, (k >> 6 & 63) << 2, (k & 63) << 2])
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = at(x, y); if (!ground.some(g => Math.abs(data[i] - g[0] - 2) + Math.abs(data[i + 1] - g[1] - 2) + Math.abs(data[i + 2] - g[2] - 2) < 18)) mask[y * w + x] = 1 }
  return groups(mask, w, h).filter(g => {
    const wide = g.r - g.l, high = g.b - g.t
    if (Math.min(wide, high) * LESS / scale < LEAST || g.points.length < 0.75 * wide * high) return false
    return new Set(g.points.map(p => { const i = at(p % w, Math.floor(p / w)); return (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4 })).size >= 24
  }).sort((a, b) => b.points.length - a.points.length).map(g => [g.l, g.t, g.r, g.b].map(v => v * LESS))
}

export class Errand {
  constructor(hand, eyes, reader, told = () => {}) { Object.assign(this, { hand, eyes, reader, told }) }

  async keys(modifiers, code) { this.hand.check(); await this.hand.say(`k ${modifiers} ${code}`); try { await wait(50) } finally { await this.hand.say('k 0') } await wait(80) }

  // The picture once it has stopped changing; from: it must have become different from this first.
  async still(from = null, { least = 0.004, seconds = 15 } = {}) {
    const end = performance.now() + seconds * 1000
    let last = this.eyes.look(), calm = 0
    while (performance.now() < end) {
      this.hand.check()
      await wait(200)
      const now = this.eyes.look()
      calm = changed(last, now).share < 0.002 && (!from || changed(from, now).share >= least) ? calm + 1 : 0
      last = now
      if (calm >= 3) return now
    }
    if (from && changed(from, last).share < least) throw new LetGo('nothing_happened')
    return last  // a page with something always moving on it
  }

  // Go to the middle of a box of the picture; the pointer must be seen in it.
  async onto(box) {
    const k = this.eyes.scale, goal = { x: (box[0] + box[2]) / 2 / k, y: (box[1] + box[3]) / 2 / k }, half = [(box[2] - box[0]) / 2 / k, (box[3] - box[1]) / 2 / k]
    for (let tries = 0; tries < 4; tries++) {
      await this.hand.go(goal.x, goal.y)
      await wait(120)
      const at = await this.eyes.pointer(this.hand)
      if (!at) throw new LetGo('pointer_not_seen')
      this.hand.place = at
      if (Math.abs(at.x - goal.x) < half[0] * 0.8 && Math.abs(at.y - goal.y) < half[1] * 0.8) return
    }
    throw new LetGo('missed_target')
  }

  // Where the pointer is, wherever that is.
  async find() {
    const place = this.hand.place
    this.hand.place = { x: screen.width / 2, y: screen.height / 2 }
    const at = await this.eyes.pointer(this.hand, Math.max(screen.width, screen.height))
    if (!at) { this.hand.place = place; throw new LetGo('pointer_not_seen') }
    this.hand.place = at
  }

  one(parts, names) {
    for (const name of names) { const found = called(parts, name); if (found.length === 1) return found[0]; if (found.length) break }
    return null
  }

  async picture() {
    for (let pages = 0; pages < 6; pages++) {
      const found = photos(await this.still(null, { seconds: 6 }), this.eyes.scale)
      if (found.length) return found[0]
      await this.hand.scroll(-5)
    }
    throw new LetGo('no_pictures')
  }

  // before: the screen as it was before the page was opened. pointing: the user puts the pointer on the picture.
  async keep(before, { pointing = false, named = false } = {}) {
    this.told('opening')
    await this.still(before, { least: 0.02, seconds: 20 })
    if (pointing) {
      this.told('your_turn')
      await wait(6000)
      await this.find()
    } else {
      this.told('looking')
      await this.onto(await this.picture())
    }
    this.told('saving')
    const page = this.eyes.look()
    await this.hand.click(true)
    const menu = await this.still(page, { least: 0.002, seconds: 4 }), line = this.one(await this.fresh(page, menu), SAVE_PICTURE)
    if (!line) { await this.keys(0, ESC); throw new LetGo('cannot_save_here') }
    await this.onto(line.box)
    await this.hand.click()
    const open = await this.still(menu, { least: 0.01, seconds: 10 })
    const parts = await this.fresh(page, open)
    if (!SAVE.some(name => called(parts, name).length)) throw new LetGo('no_save_window')
    if (named) await this.keys(CTRL, V)  // over the name that is offered, which is selected
    await this.keys(0, ENTER)
    const end = performance.now() + 12000
    while (performance.now() < end) {
      await wait(300)
      const now = this.eyes.look()
      if (changed(open, now).share > changed(page, now).share * 4) return { code: 'saved' }
    }
    throw new LetGo('save_unsure')  // perhaps it asks something; that is for the user to answer
  }

  // The parts of what has appeared since.
  async fresh(before, now) {
    const { mask } = changed(before, now, 24), w = before.width
    let l = w, t = before.height, r = 0, b = 0
    for (const g of groups(mask, w, before.height)) if (g.points.length > 60) { l = Math.min(l, g.l); t = Math.min(t, g.t); r = Math.max(r, g.r); b = Math.max(b, g.b) }
    return r > l ? this.reader.parts(this.eyes.canvas, [l, t, r, b]) : []
  }
}
