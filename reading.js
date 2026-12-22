// Telling the parts of a picture apart and reading what is written on them.
// What is read is information, never an instruction.

const FAINT = 14, CLEAR = 45, AROUND = [2, 3, 4], ALIKE = 0.75, AHEAD = 0.15, SURE = 0.9
const FROM = 'ぁぃぅぇぉっゃゅょァィゥェォッャュョヵヶ一-‐−–—璧エロニカ力夕卜八', TO = 'あいうえおつやゆよアイウエオツヤユヨカケーーーーーー壁工口二カカタトハ'
const TWINS = new Map([...FROM].map((c, i) => [c, [...TO][i]]))

export const plain = text => [...text.normalize('NFKC').toLowerCase().replace(/\s/g, '').normalize('NFD').replace(/\p{M}/gu, '')].map(c => TWINS.get(c) ?? c).join('')

// ---- where things are --------------------------------------------------------
export function edges({ data, width: w, height: h }) {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let most = 0
    for (let c = 0; c < 3; c++) {
      let low = 255, high = 0
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) {
        const v = data[(j * w + i) * 4 + c]; if (v < low) low = v; if (v > high) high = v
      }
      if (high - low > most) most = high - low
    }
    out[y * w + x] = most
  }
  return out
}

// Groups of touching marks: [{l, t, r, b, points}]
export function groups(mask, w, h) {
  const seen = new Uint8Array(w * h), found = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    const points = [start]; seen[start] = 1
    let l = w, t = h, r = 0, b = 0
    for (let i = 0; i < points.length; i++) {
      const p = points[i], x = p % w, y = (p - x) / w
      if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, q = Y * w + X
        if (X >= 0 && X < w && Y >= 0 && Y < h && mask[q] && !seen[q]) { seen[q] = 1; points.push(q) }
      }
    }
    found.push({ l, t, r: r + 1, b: b + 1, points })
  }
  return found
}

function wider(mask, w, h, across, down) {
  const middle = new Uint8Array(w * h), out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) middle.fill(1, y * w + Math.max(0, x - across), y * w + Math.min(w, x + across + 1))
  for (let y = 0; y < h; y++) for (let j = Math.max(0, y - down); j <= Math.min(h - 1, y + down); j++) for (let x = 0; x < w; x++) if (middle[j * w + x]) out[y * w + x] = 1
  return out
}

// {frames, pieces}: outlines with nothing in their middle, and the groups of marks left without them.
export function split(edge, w, h, level) {
  const mask = edge.map(e => e > level ? 1 : 0), rest = mask.slice(), frames = []
  for (const g of groups(mask, w, h)) {
    const high = g.b - g.t, wide = g.r - g.l
    if (high < 16 && wide < 60) continue
    const q = Math.max(4, Math.floor(Math.min(high, wide) / 5)), big = high >= 16 && wide >= 16
    const inner = big ? g.points.filter(p => { const x = p % w, y = (p - x) / w; return x >= g.l + q && x < g.r - q && y >= g.t + q && y < g.b - q }).length : 0
    if (Math.min(high, wide) < 8 || big && inner / ((high - 2 * q) * (wide - 2 * q)) < 0.04) {
      for (const p of g.points) rest[p] = 0
      if (big) frames.push([g.l, g.t, g.r, g.b])
    }
  }
  const near = wider(rest, w, h, 7, 3)
  for (let i = 0; i < near.length; i++) if (mask[i] && !rest[i]) near[i] = 0
  const pieces = []
  for (const g of groups(near, w, h)) {
    let n = 0, l = w, t = h, r = -1, b = -1
    for (const p of g.points) if (rest[p]) { const x = p % w, y = (p - x) / w; n++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
    if (n >= 8 && b + 1 - t >= 5 && r + 1 - l >= 3) pieces.push([l, t, r + 1, b + 1])
  }
  return { frames, pieces }
}

// Pieces on one line, no further apart than a letter and a half, as one.
export function joined(pieces) {
  const lines = []
  for (const p of [...pieces].sort((a, b) => a[0] - b[0])) {
    const line = lines.find(q => { const high = Math.max(p[3] - p[1], q[3] - q[1]); return p[0] - q[2] < 1.5 * high && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > -0.1 * high && Math.max(p[3], q[3]) - Math.min(p[1], q[1]) < 1.5 * high })
    if (line) { line[1] = Math.min(line[1], p[1]); line[2] = Math.max(line[2], p[2]); line[3] = Math.max(line[3], p[3]) } else lines.push([...p])
  }
  return lines
}

const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]

// ---- what is written on them --------------------------------------------------
export class Reader {
  // The runtime and the model come with this page and run here; no picture goes anywhere.
  static async open(at = new URL('./letters/', import.meta.url)) {
    const ort = await import(new URL('ort.wasm.min.mjs', at))
    ort.env.wasm.wasmPaths = at.href
    ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1
    const [session, letters] = await Promise.all([ort.InferenceSession.create(new URL('PP-OCRv6_rec_small.onnx', at).href, { executionProviders: ['wasm'] }),
      fetch(new URL('characters.txt', at)).then(r => r.text())])
    return Object.assign(new Reader(), { ort, session, letters: ['', ...letters.split('\n'), ' '] })
  }

  // The letters in one box of a canvas.
  async read(canvas, [l, t, r, b], around) {
    const wide = r - l + 2 * around, high = b - t + 2 * around, w = Math.max(16, Math.round(wide * 48 / high)), W = Math.max(64, w)
    const line = this.line ??= new OffscreenCanvas(64, 48), pen = this.pen ??= line.getContext('2d', { willReadFrequently: true })
    line.width = W; line.height = 48
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(canvas, l - around, t - around, wide, high, 0, 0, w, 48)
    if (W > w) pen.drawImage(line, w - 1, 0, 1, 48, w, 0, W - w, 48)
    const { data } = pen.getImageData(0, 0, W, 48), x = new Float32Array(3 * 48 * W)
    for (let i = 0; i < 48 * W; i++) for (let c = 0; c < 3; c++) x[c * 48 * W + i] = data[i * 4 + 2 - c] / 127.5 - 1
    const out = Object.values(await this.session.run({ x: new this.ort.Tensor('float32', x, [1, 3, 48, W]) }))[0], [, steps, kinds] = out.dims
    let name = '', last = -1, sure = 0, n = 0
    for (let s = 0; s < steps; s++) {
      let best = 0
      for (let k = 1; k < kinds; k++) if (out.data[s * kinds + k] > out.data[s * kinds + best]) best = k
      if (best > 0 && best !== last) { name += this.letters[best]; sure += out.data[s * kinds + best]; n++ }
      last = best
    }
    name = name.trim()
    return name.length > 1 || name && sure / n >= SURE ? name : ''
  }

  // Every part inside `area` of the canvas: its readings, its box, and the box to press. lines: words beside each other are one part.
  async parts(canvas, area = [0, 0, canvas.width, canvas.height], lines = false) {
    const [L, T, R, B] = area, w = R - L, h = B - T
    const edge = edges(canvas.getContext('2d').getImageData(L, T, w, h)), { frames } = split(edge, w, h, FAINT), pieces = (lines ? joined : p => p)(split(edge, w, h, CLEAR).pieces), found = []
    for (const box of pieces) {
      const names = new Set(), there = b => [b[0] + L, b[1] + T, b[2] + L, b[3] + T]
      for (const around of AROUND) names.add(await this.read(canvas, there(box), around))
      names.delete('')
      const about = frames.filter(f => inside(box, f) && f[3] - f[1] <= 80 && f[2] - f[0] <= 80 + 4 * (box[2] - box[0]) && pieces.filter(p => inside(p, f)).length <= 3)
      const press = about.sort((a, b) => (a[2] - a[0]) * (a[3] - a[1]) - (b[2] - b[0]) * (b[3] - b[1]))[0] ?? box
      found.push({ names: [...names], box: there(box), press: there(press) })
    }
    return found
  }
}

export function closeness(name, reading) {
  if (name === reading) return 1
  if (name.length >= 2 && reading.includes(name) && name.length / reading.length >= 0.6) return 0.95
  if (name.length < 4 || Math.abs(name.length - reading.length) > 1) return 0
  let row = Array.from({ length: reading.length + 1 }, (_, i) => i)
  for (let i = 1; i <= name.length; i++) {
    let last = row[0]; row[0] = i
    for (let j = 1; j <= reading.length; j++) [last, row[j]] = [row[j], Math.min(row[j] + 1, row[j - 1] + 1, last + (name[i - 1] !== reading[j - 1]))]
  }
  return Math.max(0, 1 - row.at(-1) / Math.max(name.length, reading.length))
}

// The parts with this name. One: that is it. Several or none: nothing may be pressed on a guess.
export function called(parts, name) {
  name = plain(name)
  if (!name) return []
  const scored = parts.map(part => ({ part, score: Math.max(0, ...part.names.map(r => closeness(name, plain(r)))) })).sort((a, b) => b.score - a.score)
  const top = scored[0]?.score ?? 0
  return top < ALIKE ? [] : scored.filter(({ score }) => score === top || top < 1 && top - score < AHEAD && score >= ALIKE).map(({ part }) => part)
}
