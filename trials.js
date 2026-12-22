// Four trials and their marks: sums, aim, copying a text, finding a word by scrolling. This side
// sets the questions and judges. The side that does them (solve.js) is told nothing but what is on the screen.

export const COLOUR = [255, 0, 170]
export const KINDS = { sums: '計算', aim: 'エイム', copy: '文字コピー', scroll: 'スクロール' }
export const THINGS = ['りんご', '自転車', 'ひまわり', '望遠鏡', 'カレンダー', '電車', 'たまねぎ', '図書館', 'ペンギン', '時計', 'さくらもち', '飛行機', 'トランペット', '長靴', 'かたつむり', '消防署', 'ヨーグルト', '地球儀',
  'しまうま', '郵便局', 'ハンモック', '折り紙', 'どんぐり', '水族館', 'キャベツ', '灯台', 'ふうりん', '新幹線', 'マフラー', '石けん', 'たけのこ', '温度計', 'ピアノ', '公園', 'にわとり', '写真立て', 'スリッパ', '虫めがね', 'ゆきだるま', '植木鉢']
const TEXTS = ['明日の朝は7時に駅の前で会いましょう。', '赤い屋根の家を左に曲がってください。', 'The quick brown fox jumps over the lazy dog.', '荷物は3つ、重さは全部で12.5kgです。', 'この道をまっすぐ行くと、海が見えます。', 'Please open the second door on the right.']
const any = (from, to) => from + Math.floor(Math.random() * (to - from + 1))
const mixed = list => list.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v)

const SET = {
  sums({ make, turn }) {
    const ask = { '+': () => { const a = any(12, 89), b = any(11, 89); return [a, b, a + b] }, '-': () => { const b = any(11, 49), c = any(10, 49); return [b + c, b, c] },
      '×': () => { const a = any(3, 9), b = any(4, 19); return [a, b, a * b] }, '÷': () => { const b = any(2, 9), c = any(10, 24); return [b * c, b, c] } }
    turn(mixed(['+', '-', '×', '÷', '+', '×']), sign => {
      const [a, b, answer] = ask[sign](), field = make('input', 'field')
      field.placeholder = '答え'
      return { shows: [make('div', 'line', `${a} ${sign} ${b} =`), field], button: () => field.value.normalize('NFKC').trim() === String(answer) }
    })
  },
  copy({ make, turn }) {
    turn(mixed(TEXTS).slice(0, 3), text => {
      const field = make('input', 'field long')
      field.placeholder = 'ここに写す'
      return { shows: [make('div', 'line', '写す文'), make('div', 'text', text), field], button: () => field.value.trim() === text }
    })
  },
  scroll({ make, turn }) {
    turn([1, 2, 3], (_, answer) => {
      const list = make('div', 'list'), goal = THINGS[any(0, THINGS.length - 1)]
      for (const thing of mixed(THINGS)) { const row = make('div', 'row', thing); row.onclick = () => answer(thing === goal); list.append(row) }
      return { shows: [make('div', 'line', `さがす物：${goal}`), list] }
    })
  },
  aim({ make, turn, panel, score }) {
    let last = null
    panel.onclick = () => { score.wrong++ }
    turn(Array.from({ length: 12 }, () => any(24, 64)), (size, answer) => {
      const dot = make('div', 'dot'), w = panel.clientWidth - size - 20, h = panel.clientHeight - size - 20
      let x, y
      do { x = any(10, w); y = any(10, h) } while (last && Math.hypot(x - last.x, y - last.y) < 120)
      last = { x, y }
      dot.style.cssText = `width:${size}px;height:${size}px;left:${x}px;top:${y}px`
      dot.onclick = e => { e.stopPropagation(); answer(true) }
      return { shows: [dot] }
    })
  },
}

// Puts a trial on the stage; the score it returns goes on changing until the trial says it is over.
export function show(stage, kind) {
  const score = { right: 0, wrong: 0, total: 0 }, panel = document.createElement('div')
  const make = (tag, name, text = '') => Object.assign(document.createElement(tag), { className: name, textContent: text })
  const turn = (rounds, set) => {
    score.total = rounds.length
    const next = i => {
      if (i === rounds.length) { panel.onclick = null; score.over = true; panel.replaceChildren(make('div', 'line', 'おわり')); return }
      let done = false
      const answer = good => { if (done) return; done = true; score[good ? 'right' : 'wrong']++; next(i + 1) }
      const { shows, button } = set(rounds[i], answer), end = button && make('button', 'end', '決定')
      if (end) end.onclick = () => answer(button())
      panel.replaceChildren(...shows, ...(end ? [end] : []))
    }
    next(0)
  }
  panel.className = 'panel'
  stage.replaceChildren(panel); stage.hidden = false
  SET[kind]({ make, turn, panel, score })
  return score
}
