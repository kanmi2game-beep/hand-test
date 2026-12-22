// Doing the trials with the eyes and the hand alone: this file may not look into the page.
import { LetGo, press, wait } from './body.js'
import { changed, Errand } from './errand.js'
import { called, groups } from './reading.js'
import { COLOUR } from './trials.js'

const CTRL = 1, C = 6, V = 25

// The answer of a sum, if every reading that is a sum gives the same one.
export function reckon(names) {
  const answers = new Set()
  for (const name of names) {
    const sum = name.normalize('NFKC').replace(/\s/g, '').match(/^(\d+)([+×xX*÷/−–—ー一-])(\d+)=?\??$/)
    if (!sum) continue
    const [a, b] = [+sum[1], +sum[3]]
    answers.add('+' === sum[2] ? a + b : '×xX*'.includes(sum[2]) ? a * b : '÷/'.includes(sum[2]) ? a / b : a - b)
  }
  const [answer] = answers
  return answers.size === 1 && Number.isInteger(answer) && answer >= 0 ? answer : null
}

export class Solver extends Errand {
  notes = []  // how it went, to see later what was slow or not read

  // Where something has appeared since that picture: the largest of it.
  async open(before) {
    const now = await this.still(null, { seconds: 3 }), size = g => (g.r - g.l) * (g.b - g.t)
    const [most] = groups(changed(before, now, 24).mask, now.width, now.height).sort((a, b) => size(b) - size(a))
    if (!most || size(most) < 40000) throw new LetGo('nothing_happened')
    this.area = [most.l, most.t, most.r, most.b]
  }

  // Read until `wanted` finds what it wants in the lines there are.
  async seek(wanted, code, seconds = 5) {
    const end = performance.now() + seconds * 1000
    let parts
    do {
      this.hand.check(); this.eyes.look()
      parts = await this.reader.parts(this.eyes.canvas, this.area, true)
      const found = wanted(parts)
      if (found) return found
      await wait(120)
    } while (performance.now() < end)
    this.notes.push({ code, area: this.area, parts: parts.length })
    throw new LetGo(code)
  }

  async tap(box) { await this.onto(box); await this.hand.click(); await wait(150) }

  over(parts) { return called(parts, 'おわり').length > 0 }

  // Into the field with this hint, and then the button: the hint must be gone before it is pressed.
  async fill(parts, hint, put) {
    const field = this.one(parts, [hint])
    if (!field) throw new LetGo('no_field')
    await this.tap(field.press)
    await put()
    await this.onto((await this.seek(now => this.one(now, ['決定']), 'cannot_read')).press)  // off the field, or the pointer itself may hide the hint
    await this.seek(now => !called(now, hint).length, 'not_typed', 2)
    await this.hand.click()
    await wait(150)
  }

  async sums() {
    for (let i = 0; i < 20; i++) {
      const now = await this.seek(parts => {
        if (this.over(parts)) return { over: true }
        const sums = parts.map(p => reckon(p.names)).filter(a => a !== null)
        return sums.length === 1 && called(parts, '答え').length === 1 && { parts, answer: sums[0] }
      }, 'cannot_read')
      if (now.over) return
      await this.fill(now.parts, '答え', async () => { for (const d of String(now.answer)) await this.keys(0, d === '0' ? 39 : 29 + +d) })
    }
  }

  async copy() {
    for (let i = 0; i < 20; i++) {
      const now = await this.seek(parts => {
        if (this.over(parts)) return { over: true }
        const head = this.one(parts, ['写す文']), below = head && parts.filter(p => p.box[1] >= head.box[3]).sort((a, b) => a.box[1] - b.box[1])
        return below?.length && called(parts, 'ここに写す').length === 1 && { parts, text: below[0].box }
      }, 'cannot_read')
      if (now.over) return
      await this.take(now.text)
      await this.fill(now.parts, 'ここに写す', () => this.keys(CTRL, V))
    }
  }

  // Draw the pointer over a line of text, see that it is marked, and copy it.
  async take([l, t, r, b]) {
    const k = this.eyes.scale, y = (t + b) / 2
    await this.onto([l - 30 * k, t - 8 * k, l - 4 * k, b + 8 * k])
    const before = this.eyes.look()
    this.hand.check()
    await this.hand.say('b 1')
    try { await wait(80); await this.hand.go(r / k + 16, y / k); await wait(120) } finally { await this.hand.say('b 0') }
    const { picture } = await this.eyes.quiet([l, t, r, b].map(Math.round), before), { mask } = changed(before, picture, 24)
    let n = 0
    for (let x = Math.floor(l); x < r; x++) for (let row = Math.floor(t); row < b; row++) n += mask[row * before.width + x]
    if (n < 0.4 * (r - l) * (b - t)) throw new LetGo('not_marked')  // else something copied earlier would be pasted
    await this.keys(CTRL, C)
  }

  async scroll() {
    for (let i = 0; i < 20; i++) {
      const now = await this.seek(parts => {
        if (this.over(parts)) return { over: true }
        for (const p of parts) for (const name of p.names) { const goal = name.normalize('NFKC').match(/^さがす物[:;.]?(.+)$/); if (goal) return { goal: goal[1].trim(), under: p.box[3] } }
      }, 'cannot_read')
      if (now.over) return
      this.notes.push(now.goal)
      const list = [this.area[0], now.under + 10, this.area[2], this.area[3]], all = this.area
      await this.onto(list)
      this.area = list
      try { await this.choose(now.goal) } finally { this.area = all }
    }
  }

  async choose(goal) {
    for (let way = -1, ends = 0, i = 0; i < 60; i++) {
      const before = this.eyes.look(), row = this.one(await this.reader.parts(this.eyes.canvas, this.area, true), [goal])
      if (row) {
        await this.onto(row.press)
        const last = this.eyes.look()
        await this.hand.click()
        await this.eyes.quiet(this.area, last)  // else the word asked for before would be read again
        return
      }
      await this.hand.scroll(way * 2)
      if (!(await this.eyes.quiet(this.area, before)).changed) { way = -way; if (++ends === 2) break }  // the end of the list: back again, once
    }
    throw new LetGo('not_in_list')
  }

  async aim() {
    const same = (a, b) => a && b && Math.hypot(a.x - b.x, a.y - b.y) < 6
    for (let i = 0, last = null; i < 40; i++) {
      let goal = null
      for (let tries = 0; tries < 15; tries++) { this.hand.check(); goal = this.eyes.mark(COLOUR); if (goal && !same(goal, last)) break; await wait(60) }
      if (!goal) { if (last) return; throw new LetGo('not_seen') }
      last = goal
      const began = performance.now(), { blind, tries } = await press(this.hand, this.eyes, COLOUR)
      this.notes.push([Math.round(performance.now() - began), Math.round(blind), tries])
    }
  }
}
