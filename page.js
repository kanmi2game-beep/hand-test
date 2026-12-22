import { Errand, fileStem, webAddress } from './errand.js'
import { Eyes, Hand, LetGo, press, Stretch, wait } from './body.js'
import { Reader } from './reading.js'
import { Solver } from './solve.js'
import { COLOUR, KINDS, show } from './trials.js'

const $ = id => document.getElementById(id)
const WORDS = {
  no_serial: 'このブラウザーは、基板とつながる機能を持っていないみたい。', none_chosen: '基板が選ばれなかったよ。一覧に何も無ければ、挿し直してみて。',
  serial_refused: '基板とつなぐことが、この機器では許されていないみたい。', other_port: '基板の別の口だったよ。もう一度押して、もう片方を選んでね。',
  usb_gone: '基板が抜けたから、止まったよ。', no_screen: 'このブラウザーは、画面を映像で受け取る機能を持っていないみたい。',
  screen_refused: '画面を見せるのが、取り消されたか、この機器では許されていないみたい。', not_whole_screen: '「画面全体」を選んでね。', screen_closed: '画面を見せるのが終わったから、止まったよ。',
  pointer_not_felt: 'カーソルが動かなかったよ。', not_seen: '映像の中に、的が見つからなかったよ。', pointer_not_seen: '映像の中に、カーソルが見つからなかったよ。',
  bad_address: 'ページの場所は https:// から始まる物を入れてね。', popup_blocked: '新しいタブを開けなかったよ。Chrome の「ポップアップをブロック」を、このページだけ許可してね。',
  no_letters: '字を読む目を用意できなかったよ。ネットにつながっているか見てね。', nothing_happened: '画面が変わらなかったから、止まったよ。', no_pictures: '保存できそうな大きさの写真が見つからなかったよ。',
  cannot_save_here: '右クリックしても「名前を付けて画像を保存」が見つからなかったよ。', no_save_window: '保存の窓が出なかったよ。', save_unsure: '保存の窓が閉じなかったよ。同じ名前がもうあるなど、何か聞かれていないか見てね。',
  cannot_read: '問題の字を、うまく読めなかったよ。', no_field: '書く場所が見つからなかったよ。', not_typed: '打った字が入らなかったよ。', not_marked: '文を選べなかったよ。', not_in_list: '最後まで動かしたけど、見つからなかったよ。',
  missed_target: '的に乗れなかったから、押さなかったよ。', stopped: '止めたよ。',
}
let hand, eyes, reader, busy = false, feel = null
const result = { browser: navigator.userAgent, screen: [screen.width, screen.height, devicePixelRatio] }
const say = (id, text) => { $(id).textContent = text }
const why = e => WORDS[e.code] ?? `思わぬ所で止まったよ（${e.name}: ${e.message}）。`
// How this device stretches the mouse, learned once here.
const remembered = () => { try { return JSON.parse(localStorage.stretch2) } catch { return {} } }
const tests = document.querySelectorAll('#tests button')
const ready = () => { $('go').disabled = !(hand && eyes) || busy; $('back').disabled = !eyes || busy; $('copy').disabled = busy; $('keep').disabled = !(hand && eyes && reader && Object.keys(hand.stretch.known).length) || busy; for (const b of tests) b.disabled = !(hand && eyes && reader) || busy }

// Counted from the corner of the screen this page is on, as the video is.
addEventListener('mousemove', e => { feel = { x: e.screenX - (screen.availLeft ?? 0), y: e.screenY - (screen.availTop ?? 0) } })
addEventListener('keydown', e => { if (e.key === 'Escape' && hand) hand.stopped = true })

$('hand').onclick = async () => {
  try {
    await hand?.close(); hand = null
    hand = await Hand.connect(); result.hand = 'ok'; hand.stretch = new Stretch(remembered()); say('hand_said', 'つながったよ。')
  } catch (e) { result.hand = e.code ?? String(e); say('hand_said', why(e)) }
  ready()
}
$('eyes').onclick = async () => {
  try {
    eyes?.close(); eyes = null
    eyes = await Eyes.open(); eyes.look()
    result.eyes = [eyes.canvas.width, eyes.canvas.height]; say('eyes_said', `見えてるよ（${result.eyes.join('×')}）。字を読む目を用意しているよ…`)
    try { reader ??= await (globalThis.standInReader ?? Reader.open()) } catch (e) { result.letters = String(e); throw new LetGo('no_letters') }
    say('eyes_said', `見えてるよ（${result.eyes.join('×')}）。`)
  } catch (e) { result.eyes = e.code ?? String(e); say('eyes_said', why(e)) }
  ready()
}
async function learn() {
  if (!Object.keys(hand.stretch.known).length) { say('said', '手の動き方を覚えているよ…'); await hand.learn(() => feel); localStorage.stretch2 = JSON.stringify(hand.stretch.known) }
  result.stretch = hand.stretch.known
}
// One trial, or all of them. The side that does it gets the hand, the eyes and the reader, and nothing of the page.
for (const button of tests) button.onclick = async () => {
  busy = true; hand.stopped = false; ready()
  const told = []; result.trials = {}
  try {
    await learn()
    for (const kind of button.dataset.kind ? [button.dataset.kind] : Object.keys(KINDS)) {
      const solver = new Solver(hand, eyes, reader), before = eyes.look(), frames = eyes.count
      hand.place = { ...feel }
      const score = show($('stage'), kind), began = performance.now()
      let stopped
      try { await solver.open(before); await solver[kind]() } catch (e) { stopped = e } finally { $('stage').hidden = true }
      const seconds = Math.round((performance.now() - began) / 100) / 10
      result.trials[kind] = { ...score, seconds, fps: Math.round((eyes.count - frames) / seconds * 10) / 10, notes: solver.notes, ...(stopped && { stopped: stopped.code ?? String(stopped) }) }
      told.push(`${KINDS[kind]}：${score.right}/${score.total}${score.wrong ? `（まちがい ${score.wrong}）` : ''}　${seconds} 秒${stopped ? '　' + why(stopped) : ''}`)
      if (['stopped', 'usb_gone', 'screen_closed'].includes(stopped?.code)) break
      await wait(400)
    }
  } catch (e) { result.trials.stopped = e.code ?? String(e); told.push(why(e)) }
  say('said', told.join('\n')); busy = false; ready()
}
$('go').onclick = async () => {
  busy = true; hand.stopped = false; ready(); result.presses = []
  $('errand').hidden = $('tests').hidden = true; $('arena').hidden = false  // the targets must be in view
  const goal = $('goal'), arena = $('arena')
  try {
    await learn()
    for (let i = 0; i < 5; i++) {
      hand.place = { ...feel }
      goal.style.cssText = `display:block;left:${20 + Math.random() * (arena.clientWidth - 110)}px;top:${20 + Math.random() * (arena.clientHeight - 80)}px`
      say('said', `${i + 1} 回目…`)
      await wait(400)
      let hit = false
      goal.onclick = () => { hit = true }
      const began = performance.now(), got = await press(hand, eyes, COLOUR)
      await wait(150)
      result.presses.push({ hit, blind: Math.round(got.blind), off: Math.round(got.off), tries: got.tries, ms: Math.round(performance.now() - began) })
    }
    const good = result.presses.filter(p => p.hit)
    say('said', `${good.length}/5 回、押せたよ。1 回 ${(good.reduce((s, p) => s + p.ms, 0) / 1000 / (good.length || 1)).toFixed(1)} 秒くらい。`)
  } catch (e) { result.stopped = e.code ?? String(e); say('said', why(e)) }
  goal.style.display = 'none'; $('arena').hidden = true; $('errand').hidden = $('tests').hidden = false; busy = false; ready()
}
// The page is opened by a press of the user, in a tab of its own; this page goes on working behind it.
$('keep').onclick = async () => {
  busy = true; hand.stopped = false; ready(); delete result.errand
  try {
    const address = webAddress($('url').value), stem = fileStem($('name').value), before = eyes.look()
    hand.place = { ...feel }
    if (stem) await navigator.clipboard.writeText(stem)
    if (!window.open(address, '_blank')) throw new LetGo('popup_blocked')
    const began = performance.now(), errand = new Errand(hand, eyes, reader, step => { result.step = step })
    await errand.keep(before, { pointing: $('pointing').checked, named: !!stem })
    result.took = Math.round((performance.now() - began) / 100) / 10
    result.errand = 'saved'; say('said', 'できたよ。この機器のダウンロードか、保存の窓で開いていた場所に置いたよ。')
  } catch (e) { result.errand = e.code ?? String(e); say('said', why(e)) }
  document.title = (result.errand === 'saved' ? '✓' : '！') + ' 自動カーソル'
  busy = false; ready()
}
// Whether the video goes on while another window covers this page.
$('back').onclick = async () => {
  busy = true; ready()
  say('said', '10 秒の間、別のタブを開いて、何か動かしてから戻ってきてね。')
  let changed = 0, hidden = 0, last = 0
  try {
    for (let i = 0; i < 50; i++) {
      await wait(200)
      const d = eyes.look().data
      let sum = 0
      for (let p = 0; p < d.length; p += 4004) sum = (sum * 31 + d[p] + d[p + 1] * 3) % 1e9
      if (document.hidden) { hidden++; if (sum !== last) changed++ }
      last = sum
    }
    result.behind = { hidden, changed }
    say('said', !hidden ? 'このページが裏に回らなかったよ。もう一度押して、別のタブを開いてみて。' : changed > 1 ? '裏に回っても、見えていたよ。' : '裏に回ると、映像が止まっていたよ。')
  } catch (e) { result.behind = e.code ?? String(e); say('said', why(e)) }
  busy = false; ready()
}
$('copy').onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(result)); say('said', 'コピーしたよ。') }
window.done = () => result  // for the test
