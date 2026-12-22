// The hand is the USB board this page talks to; the eyes are this
// screen, which Chrome hands over as a video once the user allows it. Nothing seen here leaves the page.

const SEEED = 0x2886, TICK = 8, SETTLE = 120
export class LetGo extends Error { constructor(code) { super(code); this.code = code } }

// Timers of a page in the background are slowed to one a second; those of a worker are not.
const clock = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data[0]),e.data[1])'])))
const waiting = new Map()
let turn = 0
clock.onmessage = e => { waiting.get(e.data)?.(); waiting.delete(e.data) }
export const wait = ms => new Promise(done => { waiting.set(++turn, done); clock.postMessage([turn, ms]) })

// How many pixels one count becomes, by speed: the device stretches fast movements.
export class Stretch {
  constructor(known = {}) { this.known = known }
  at(counts) {
    const points = Object.entries(this.known).map(([s, g]) => [+s, g]).sort((a, b) => a[0] - b[0])
    if (!points.length) return 1
    if (counts <= points[0][0]) return points[0][1]
    for (let i = 1; i < points.length; i++) {
      const [[s0, g0], [s1, g1]] = [points[i - 1], points[i]]
      if (counts <= s1) return g0 + (g1 - g0) * (counts - s0) / (s1 - s0)
    }
    return points.at(-1)[1]
  }
  counts(pixels) {
    let low = 0, high = 127
    for (let i = 0; i < 20; i++) { const mid = (low + high) / 2; if (mid * this.at(mid) < pixels) low = mid; else high = mid }
    return high
  }
}

// ---- the hand ----------------------------------------------------------------
export class Hand {
  // Boards allowed before are taken without asking again; else Chrome lets the user choose one.
  static async connect(serial = navigator.serial) {
    if (!serial) throw new LetGo('no_serial')
    const ours = (await serial.getPorts()).filter(p => p.getInfo().usbVendorId === SEEED)
    for (const port of ours) { const hand = await Hand.greet(port); if (hand) return hand }
    let port
    try { port = await serial.requestPort({ filters: [{ usbVendorId: SEEED }] }) } catch (e) { throw new LetGo(e.name === 'NotFoundError' ? 'none_chosen' : 'serial_refused') }
    const hand = await Hand.greet(port)
    if (!hand) throw new LetGo('other_port')  // the board shows two, and only one of them listens
    return hand
  }

  static async greet(port) {
    try { await port.open({ baudRate: 115200 }) } catch { return null }
    const hand = new Hand(port)
    await hand.say('?')
    for (let i = 0; i < 12 && !hand.heard.includes('-hand 1'); i++) await wait(50)
    if (hand.heard.includes('-hand 1')) return hand
    await hand.close()
    return null
  }

  constructor(port) {
    this.port = port; this.heard = ''; this.stretch = new Stretch(); this.place = null; this.stopped = false
    this.writer = port.writable.getWriter(); this.reader = port.readable.getReader()
    this.listening = (async () => {
      const text = new TextDecoder()
      try { for (;;) { const { value, done } = await this.reader.read(); if (done) return; this.heard = (this.heard + text.decode(value)).slice(-200) } } catch { this.gone = true }
    })()
  }

  async say(text) {
    if (this.gone) throw new LetGo('usb_gone')
    try { await this.writer.write(new TextEncoder().encode(text + '\n')) } catch { this.gone = true; throw new LetGo('usb_gone') }
  }

  check() { if (this.stopped) throw new LetGo('stopped') }

  async nudge(dx, dy) { this.check(); if (dx || dy) await this.say(`m ${dx} ${dy}`) }

  async scroll(notches) {
    for (let i = 0; i < Math.abs(notches); i++) { this.check(); await this.say(`w ${Math.sign(notches)}`); await wait(60 + Math.random() * 60) }
  }

  async click(right = false) {
    this.check()
    await this.say(right ? 'b 2' : 'b 1')
    try { await wait(60 + Math.random() * 60) } finally { await this.say('b 0') }
  }

  // The pointer runs a little to and fro at each speed, over this page, which feels how far it went.
  async learn(where) {
    for (const speed of [1, 2, 3, 5, 10, 20, 40]) {
      const count = Math.max(5, Math.min(40, Math.round(120 / speed))), seen = []
      for (const way of [1, -1]) {
        const from = where()
        for (let i = 0; i < count; i++) { await this.nudge(way * speed, 0); await wait(TICK) }
        await wait(SETTLE)
        seen.push(Math.abs(where().x - from.x) / (count * speed))
      }
      if (Math.min(...seen) < 0.02) throw new LetGo('pointer_not_felt')
      this.stretch.known[speed] = (seen[0] + seen[1]) / 2
    }
  }

  // Where the pointer should be is reckoned from what was sent; only the eyes know better.
  async go(x, y) {
    const from = this.place, far = Math.hypot(x - from.x, y - from.y)
    const time = 160 + 110 * Math.log2(1 + far / 30), began = performance.now()
    const bend = (Math.random() - 0.5) * 0.16  // nobody moves along a ruler
    // No faster than was learned: a slow device sends rarely, and longer steps would be stretched by an unknown rule.
    const most = Math.max(0, ...Object.keys(this.stretch.known).map(Number)) || 127
    for (let t = 0, i = 0; i < 1000; i++) {
      t = Math.min(1, (performance.now() - began) / time)
      const s = t * t * t * (10 - 15 * t + 6 * t * t), side = Math.sin(Math.PI * s) * bend
      const want = [from.x + (x - from.x) * s - (y - from.y) * side, from.y + (y - from.y) * s + (x - from.x) * side]
      const gap = [want[0] - this.place.x, want[1] - this.place.y], length = Math.hypot(...gap)
      if (t === 1 && length < 1.5) break
      if (length) {
        const counts = Math.min(most, this.stretch.counts(length))
        const step = gap.map(g => Math.round(g / length * counts))
        if (t === 1 && !step[0] && !step[1]) break  // what rounding leaves is in the next gap
        const real = this.stretch.at(Math.hypot(...step))
        await this.nudge(...step)
        this.place = { x: this.place.x + step[0] * real, y: this.place.y + step[1] * real }
      }
      await wait(TICK)
    }
  }

  async close() {
    try { await this.say('u') } catch { /* unplugged: nothing is held */ }
    try { await this.reader.cancel(); await this.listening; this.reader.releaseLock(); this.writer.releaseLock(); await this.port.close() } catch { /* already gone */ }
  }
}

// ---- the eyes ----------------------------------------------------------------
export class Eyes {
  static async open(media = navigator.mediaDevices) {
    if (!media?.getDisplayMedia || !globalThis.MediaStreamTrackProcessor) throw new LetGo('no_screen')
    let stream
    try { stream = await media.getDisplayMedia({ video: { displaySurface: 'monitor', cursor: 'always', frameRate: 30 }, audio: false, monitorTypeSurfaces: 'include' }) } catch { throw new LetGo('screen_refused') }
    const track = stream.getVideoTracks()[0]
    if (track.getSettings().displaySurface !== 'monitor') { track.stop(); throw new LetGo('not_whole_screen') }
    const eyes = new Eyes()
    eyes.track = track
    track.onended = () => { eyes.shut = true }
    // Frames are taken from the track itself: a <video> may rest while its page is in the background.
    eyes.frames = new MediaStreamTrackProcessor({ track }).readable.getReader()
    const next = async () => { const { value, done } = await eyes.frames.read(); if (done) { eyes.shut = true; return }; eyes.frame?.close(); eyes.frame = value; eyes.count = (eyes.count ?? 0) + 1 }
    await next()
    ;(async () => { while (!eyes.shut) await next() })().catch(() => { eyes.shut = true })
    return eyes
  }

  // The newest picture. One place on the screen is `scale` pixels of it.
  look() {
    if (this.shut) throw new LetGo('screen_closed')
    const { displayWidth: w, displayHeight: h } = this.frame
    this.canvas ??= new OffscreenCanvas(w, h)
    if (this.canvas.width !== w || this.canvas.height !== h) Object.assign(this.canvas, { width: w, height: h })
    const pen = this.pen ??= this.canvas.getContext('2d', { willReadFrequently: true })
    pen.drawImage(this.frame, 0, 0)
    this.scale = w / screen.width
    return pen.getImageData(0, 0, w, h)
  }

  // Where this colour is: {x, y, width, height} on the screen, or null.
  mark([r, g, b], picture = this.look()) {
    const { data, width } = picture
    let n = 0, l = 1e9, t = 1e9, right = -1, bottom = -1
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) > 70) continue
      const p = i / 4, x = p % width, y = (p - x) / width
      n++; if (x < l) l = x; if (x > right) right = x; if (y < t) t = y; if (y > bottom) bottom = y
    }
    return n < 40 ? null : { x: (l + right) / 2 / this.scale, y: (t + bottom) / 2 / this.scale, width: (right - l) / this.scale, height: (bottom - t) / this.scale }
  }

  // What is different in this part of two pictures: how much, and its left and upper edge.
  difference(a, b, [L, T, R, B]) {
    const w = a.width
    let n = 0, l = 1e9, t = 1e9
    for (let y = T; y < B; y++) for (let x = L; x < R; x++) {
      const i = (y * w + x) * 4
      if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 120) { n++; if (x < l) l = x; if (y < t) t = y }
    }
    return { n, l, t }
  }

  // The picture comes late, and only some times a second: what has just been done is on it once it
  // has changed (from: since that picture) and then stayed the same for a while.
  async quiet(area, from = null, { late = 900, calm = 260, longest = 2500 } = {}) {
    const began = performance.now()
    let last = this.look(), since = began, changed = !from
    for (;;) {
      await wait(40)
      const now = this.look(), time = performance.now()
      if (!changed && this.difference(from, now, area).n > 8) changed = true
      if (this.difference(last, now, area).n) since = time
      last = now
      if (changed ? time - since >= calm : time - began >= late) return { picture: now, changed }
      if (time - began >= longest) return { picture: now, changed }
    }
  }

  // The pointer is what moves when the hand moves. Looked for near where it should be.
  async pointer(hand, around = 160) {
    const { width, height } = this.look(), k = this.scale, at = hand.place
    const area = [Math.max(0, Math.floor((at.x - around) * k)), Math.max(0, Math.floor((at.y - around) * k)), Math.min(width, Math.ceil((at.x + around) * k)), Math.min(height, Math.ceil((at.y + around) * k))]
    const { picture: before } = await this.quiet(area)
    for (let i = 0; i < 4; i++) await hand.nudge(2, 0), await wait(TICK)
    const { picture: now, changed } = await this.quiet(area, before)
    for (let i = 0; i < 4; i++) await hand.nudge(-2, 0), await wait(TICK)
    await wait(SETTLE)
    if (!changed) return null
    const { l, t } = this.difference(before, now, area)
    return { x: l / k, y: t / k }
  }

  close() { this.track.stop(); this.shut = true; this.frame?.close(); this.frame = null }
}

// See it, go there, look again, and press only when the pointer is really on it.
export async function press(hand, eyes, colour) {
  const goal = eyes.mark(colour)
  if (!goal) throw new LetGo('not_seen')
  await hand.go(goal.x, goal.y)
  await wait(SETTLE)
  for (let tries = 0; tries < 4; tries++) {
    const at = await eyes.pointer(hand)
    if (!at) throw new LetGo('pointer_not_seen')
    const first = tries === 0 ? Math.hypot(at.x - goal.x, at.y - goal.y) : null
    if (first !== null) goal.blind = first
    hand.place = at
    if (Math.abs(at.x - goal.x) <= goal.width / 4 && Math.abs(at.y - goal.y) <= goal.height / 4) {
      await hand.click()
      return { blind: goal.blind, off: Math.hypot(at.x - goal.x, at.y - goal.y), tries }
    }
    await hand.go(goal.x, goal.y)
    await wait(SETTLE)
  }
  throw new LetGo('missed_target')
}
