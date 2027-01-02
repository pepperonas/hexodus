import { BLACK, CLOCKS, CRITICAL_TIME_MS, formatClock, LOW_TIME_MS, other, replay, WHITE, type ClockPreset, type Color } from '../../shared/game/index.ts'
import { LEVELS, type Level } from '../../shared/ai/levels.ts'
import { backBy, CODE_LENGTH, isCode, type End, type ServerMsg } from '../../shared/net/index.ts'
import { Ai } from './ai.ts'
import { Sound } from './audio.ts'
import { Attract } from './attract.ts'
import { codeHere, ground, pause, photos, progress, reveal } from './boot.ts'
import { onLongPress, onTaps, TACTICS_HOLD_MS } from './cheat.ts'
import { lessons } from './guide.ts'
import { getLang, setLang, t, type Key, type Lang } from './i18n.ts'
import { Match, type MatchEvents, type Mode } from './match.ts'
import { Connection, ROOM_KEY } from './net/connection.ts'
import { BUILD, VERSION } from './net/version.ts'
import type { QualitySetting } from './render/quality.ts'
import { Stage } from './render/stage.ts'
import { keepGame, load, save, savedGame } from './store.ts'
import { Tactics } from './tactics.ts'
import { Tour } from './tour.ts'
import { Caption } from './ui/caption.ts'
import { h, icon } from './ui/dom.ts'
import { Draw, lot } from './ui/draw.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('view')
const panel = $('panel')
const hud = $('hud')
const coach = $('coach')
const plates = { me: $('me'), foe: $('foe') }
const S = load()
setLang(S.lang)

const sound = new Sound()
sound.set(S.volume, S.muted)
codeHere()
const stage = await Stage.create(canvas, S.quality, { ground, photos }, pause, (p, what) => progress(p, what && t(({ rock: 'bootRock', fire: 'bootFire', load: 'bootLoad', polish: 'bootPolish' } as const)[what])))
const caption = new Caption($('caption'), () => stage.reduced)
sound.onSpeech = (e) => caption.show(e)
sound.onSpeechStop = () => caption.stop()
const attract = new Attract(stage)

const lots = new Draw($('draw'), { reduced: () => stage.reduced, tick: () => sound.select(), done: (text) => ($('live').textContent = text) })

let match: Match | null = null
let names: { me: string; foe: string } = { me: '', foe: '' }
let foeAway = false
let tour: Tour | Tactics | null = null
/** The best move is shown until the player taps again, also in the next game against the same opponent. */
let hinting = false

// ---- panels ---------------------------------------------------------------------------------------------------------

let current: (() => void) | null = null
function show(render: () => void): void {
  current = render
  panel.hidden = false
  panel.className = ''
  panel.scrollTop = 0
  render()
  layout()
}
function hide(): void {
  current = null
  panel.hidden = true
  panel.replaceChildren()
  layout()
  canvas.focus({ preventScroll: true })
}
const sheet = (...kids: Parameters<typeof h>[2][]) => panel.replaceChildren(h('div', { class: 'sheet' }, ...kids), menuMute)
const btn = (k: Key, fn: () => void, hot = false) => h('button', { class: hot ? 'btn hot' : 'btn', type: 'button', onclick: () => (sound.unlock(), sound.tap(), fn()) }, t(k))
const link = (k: Key, fn: () => void) => h('button', { class: 'link', type: 'button', onclick: () => (sound.unlock(), sound.tap(), fn()) }, t(k))
function seg<T extends string>(label: Key, items: readonly (readonly [T, string])[], value: T, pick: (v: T) => void) {
  const box = h('div', { class: label === 'quality' ? 'seg graphics' : 'seg' }, ...items.map(([v, text]) => h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: (e: Event) => {
    for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget))
    sound.tap()
    pick(v)
  } }, text)))
  return h('fieldset', { class: 'field' }, h('legend', {}, t(label)), box)
}
const set = <K extends keyof typeof S>(k: K, v: (typeof S)[K]) => {
  S[k] = v
  save(S)
}
function clockHintText(v: ClockPreset, online: boolean): string {
  if (v === 'none') return t('clockHintOff')
  const c = CLOCKS[v]
  const min = Math.round(c.initialMs / 60_000)
  const inc = Math.round(c.incrementMs / 1000)
  return `${min} ${t('clockHintOn').replace('{inc}', String(inc))}${online ? t('clockHintNoUndo') : ''}`
}
function clockSeg(online = false) {
  const hint = h('p', { class: 'clock-hint', 'aria-live': 'polite' }, clockHintText(S.clock, online))
  const fs = seg('clock', [['none', t('clockOff')], ['bullet', '2+1'], ['blitz', '5+3'], ['rapid', '10+5'], ['classic', '15+10']] as const, S.clock, (v) => {
    set('clock', v)
    hint.textContent = clockHintText(v, online)
  })
  fs.append(hint)
  return fs
}

/** Tells the camera which part of the screen is free. */
function layout(): void {
  const w = innerWidth
  const ht = innerHeight
  const tall = w <= 900 && ht > w
  const inset = { top: 0, bottom: 0, left: 0, right: 0 }
  if (tour) {
    const card = $('tour').querySelector<HTMLElement>('.card')?.getBoundingClientRect()
    if (tall) {
      inset.top = 24
      inset.bottom = ht - (card?.top ?? ht * 0.56) + 22
    } else inset.left = (card?.right ?? 440) + 14
  } else if (stage.rig.menu || !panel.hidden) {
    // the board keeps clear of the panel, whatever its height
    if (tall) inset.bottom = Math.min(ht * 0.72, Math.max(ht * 0.48, ht - (panel.querySelector('.sheet')?.getBoundingClientRect().top ?? 0)))
    else inset.left = Math.min(w * 0.44, 560)
  } else if (match) {
    if (tall) {
      inset.top = 150
      inset.bottom = match.mode.kind === 'guide' ? 210 : 96
    } else if (match.mode.kind === 'guide') {
      if (ht < 520) inset.left = 290
      else inset.bottom = 170
      inset.top = 20
    } else {
      inset.top = 16
      inset.bottom = 20
      if (w / ht < 1.6 && ht > 520) inset.bottom = 96
    }
  }
  stage.rig.inset = inset
}
addEventListener('resize', layout)

/** One of the big entries of the menu: what it is, and in a few words what to expect. */
const choice = (ic: Parameters<typeof icon>[0], k: Key, sub: string, fn: () => void, hot = false) =>
  h('button', { class: hot ? 'choice hot' : 'choice', type: 'button', onclick: () => (sound.unlock(), sound.tap(), fn()) }, h('span', { class: 'gem' }, icon(ic)), h('span', { class: 'what' }, h('b', {}, t(k)), h('small', {}, sub)), icon('next'))

function home(): void {
  leaveMatch()
  hinting = false
  show(() => {
    const old = savedGame()
    const manual = choice('film', 'manual', t('manualSub'), startTour)
    onLongPress(manual, () => {
      sound.unlock()
      sound.tap()
      navigator.vibrate?.([35])
      startTactics()
    }, TACTICS_HOLD_MS)
    const choices = [
      old && choice('play', 'goOn', `${'duo' in old ? old.duo.every(Boolean) ? old.duo.join(' – ') : t('duel') : t(`l${old.level}` as Key)}${old.clock ? ` · ${CLOCKS[old.clock].label}` : ''} · ${t('move')} ${Math.floor(old.moves.length / 2) + 1}`, resume, true),
      choice('versus', 'playAi', t('aiSub'), () => show(aiMenu), !old),
      choice('duo', 'playLocal', t('localSub'), () => show(localMenu)),
      choice('link', 'playOnline', t('onlineSub'), () => show(onlineMenu)),
      manual,
    ].filter((x) => x !== null)
    panel.classList.add('home')
    sheet(
      h('p', { class: 'mark' }, 'Hex', h('i', {}, 'odus')),
      h('p', { class: 'lead' }, t('tagline')),
      h('div', { class: 'stack' }, ...choices),
      h('div', { class: 'links' }, link('settings', () => show(settings)), link('about', () => show(aboutMenu)), installEvent && link('install', install), h('a', { class: 'link', href: './impressum.html' }, t('imprint')), h('a', { class: 'link', href: './datenschutz.html' }, t('privacy'))),
    )
    panel.append(h('span', { class: 'ver', 'aria-label': `Version ${VERSION}` }, `v${VERSION}`))
  })
}

function aiMenu(): void {
  const about = h('p', { class: 'about', 'aria-live': 'polite' })
  const tell = () => about.replaceChildren(h('b', {}, t(`l${S.level}` as Key)), h('span', {}, t(`d${S.level}` as Key)))
  tell()
  const heat = h('div', { class: 'heat' }, ...LEVELS.map((l) => h('button', { type: 'button', 'aria-pressed': String(l === S.level), 'aria-label': `${l}: ${t(`l${l}` as Key)}`, onclick: (e: Event) => {
    for (const b of heat.children) b.setAttribute('aria-pressed', String(b === e.currentTarget))
    set('level', l)
    sound.tap()
    tell()
  } }, String(l))))
  sheet(
    h('h1', {}, t('playAi')),
    h('p', {}, t('blackFirst')),
    h('fieldset', { class: 'field' }, h('legend', {}, t('level')), heat, about),
    clockSeg(),
    seg('layout', [['daisy', t('daisy')], ['classic', t('classic')]] as const, S.layout, (v) => set('layout', v)),
    h('div', { class: 'stack' }, btn('start', startAi, true)),
    h('div', { class: 'links' }, link('back', home)),
  )
}

/** Two players at this screen. */
function localMenu(): void {
  const field = (i: 0 | 1, who: 'p1' | 'p2') =>
    h('div', { class: 'field' }, h('label', { for: `duo${i}` }, t(who)), h('input', { id: `duo${i}`, type: 'text', maxLength: 16, autocomplete: 'off', placeholder: t('namePh'), value: S.duo[i], oninput: (e: Event) => {
      const duo: typeof S.duo = [...S.duo]
      duo[i] = (e.target as HTMLInputElement).value.trim()
      set('duo', duo)
    } }))
  sheet(
    h('h1', {}, t('playLocal')),
    h('p', {}, t('blackFirst')),
    field(0, 'p1'),
    field(1, 'p2'),
    seg('turning', [['still', t('still')], ['turns', t('turns')]] as const, S.turning ? 'turns' : 'still', (v) => set('turning', v === 'turns')),
    clockSeg(),
    seg('layout', [['daisy', t('daisy')], ['classic', t('classic')]] as const, S.layout, (v) => set('layout', v)),
    h('div', { class: 'stack' }, btn('start', startLocal, true)),
    h('div', { class: 'links' }, link('back', home)),
  )
}

function settings(): void {
  sheet(
    h('h1', {}, t('settings')),
    h('p', {}),
    seg('quality', (['auto', 'low', 'medium', 'high', 'ultra', 'cinematic'] as const).map((q) => [q, t(q)] as const), S.quality, (q: QualitySetting) => {
      set('quality', q)
      stage.setQuality(q)
    }),
    h('div', { class: 'field' }, h('label', { for: 'vol' }, t('volume')), h('input', { id: 'vol', type: 'range', min: '0', max: '1', step: '0.05', value: String(S.muted ? 0 : S.volume), oninput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value)
      if (v > 0) set('volume', v)
      set('muted', v === 0)
      sound.unlock()
      sound.set(S.volume, S.muted)
      syncMuteBtn()
    }, onchange: () => sound.hit(0.8, 0) })),
    seg('language', [['de', 'Deutsch'], ['en', 'English']] as const, getLang(), (l: Lang) => {
      set('lang', l)
      setLang(l)
      sound.onLangChange()
      labels()
      settings()
    }),
    h('div', { class: 'links' }, link('back', home)),
  )
}

const ABOUT_URLS = {
  site: 'https://celox.io',
  github: 'https://github.com/pepperonas',
  repo: 'https://github.com/pepperonas/hexodus',
  insta: 'https://www.instagram.com/pepperonas.dev/',
  donate: 'https://www.paypal.com/donate/?business=martin.pfeffer%40celox.io&item_name=Hexodus&currency_code=EUR',
  review: 'https://g.page/r/CXgdRV3QysvxEBM/review',
} as const

function aboutMenu(): void {
  const ext = (href: string, ic: Parameters<typeof icon>[0], label: Key, sub: string) =>
    h('a', { class: 'about-tile', href, target: '_blank', rel: 'noopener noreferrer', onclick: () => sound.tap() },
      icon(ic),
      h('span', {}, h('b', {}, t(label)), h('small', {}, sub)),
    )
  sheet(
    h('h1', {}, t('about')),
    h('p', {}, t('aboutLead')),
    h('dl', { class: 'about-facts' },
      h('dt', {}, t('aboutVersion')),
      h('dd', {}, h('code', {}, `v${VERSION}`)),
      h('dt', {}, t('aboutBy')),
      h('dd', {}, 'Martin Pfeffer · ', h('a', { href: ABOUT_URLS.site, target: '_blank', rel: 'noopener noreferrer' }, 'celox.io')),
      h('dt', {}, t('aboutTech')),
      h('dd', {}, t('aboutTechVal')),
    ),
    h('p', { class: 'about-sub' }, t('aboutSupport')),
    h('div', { class: 'stack' },
      h('a', { class: 'btn hot', href: ABOUT_URLS.donate, target: '_blank', rel: 'noopener noreferrer', onclick: () => sound.tap() }, icon('heart'), t('aboutDonate')),
      h('a', { class: 'btn', href: ABOUT_URLS.review, target: '_blank', rel: 'noopener noreferrer', onclick: () => sound.tap() }, icon('star'), t('aboutReview')),
    ),
    h('div', { class: 'about-grid' },
      ext(ABOUT_URLS.site, 'globe', 'aboutSite', 'celox.io'),
      ext(ABOUT_URLS.github, 'code', 'aboutGithub', '@pepperonas'),
      ext(ABOUT_URLS.insta, 'insta', 'aboutInsta', '@pepperonas.dev'),
      ext(ABOUT_URLS.repo, 'link', 'aboutRepo', 'pepperonas/hexodus'),
    ),
    h('p', { class: 'about-credits' }, t('aboutCredits')),
    h('div', { class: 'links' }, link('back', home), h('a', { class: 'link', href: './impressum.html' }, t('imprint')), h('a', { class: 'link', href: './datenschutz.html' }, t('privacy'))),
  )
}

// ---- toast ----------------------------------------------------------------------------------------------------------

const toast = $('toast')
let toastTimer: ReturnType<typeof setTimeout> | undefined
/** `ms` 0: stays until replaced or closed. */
function say(text: string | null, ms = 4000, action?: { k: Key; fn: () => void }, action2?: { k: Key; fn: () => void }): void {
  clearTimeout(toastTimer)
  toast.hidden = text === null
  if (text === null) return
  const b = (a?: { k: Key; fn: () => void }) => a && h('button', { class: 'btn', type: 'button', onclick: () => (say(null), a.fn()) }, t(a.k))
  toast.replaceChildren(h('span', {}, text), ...[b(action), b(action2)].filter((x) => x !== undefined))
  if (ms) toastTimer = setTimeout(() => (toast.hidden = true), ms)
}

// ---- in the game ----------------------------------------------------------------------------------------------------

const tools = $('tools')
let undoBtn: HTMLButtonElement
let soundBtn: HTMLButtonElement
const menuMute = h('button', { class: 'tool menu-mute', type: 'button', onclick: () => (sound.unlock(), toggleMute()) })
function syncMuteBtn(): void {
  const k: Key = S.muted ? 'soundOff' : 'sound'
  menuMute.title = t(k)
  menuMute.setAttribute('aria-label', t(k))
  menuMute.setAttribute('aria-pressed', String(S.muted))
  menuMute.replaceChildren(icon(S.muted ? 'mute' : 'sound'))
}
function toggleMute(): void {
  set('muted', !S.muted)
  sound.set(S.volume, S.muted)
  if (S.muted) sound.stopVoice()
  labels()
  plate()
  const vol = panel.querySelector<HTMLInputElement>('#vol')
  if (vol) vol.value = String(S.muted ? 0 : S.volume)
}
function labels(): void {
  canvas.setAttribute('aria-label', t('board'))
  const tool = (ic: Parameters<typeof icon>[0], k: Key, fn: () => void) => h('button', { class: 'tool', type: 'button', title: t(k), 'aria-label': t(k), onclick: () => (sound.unlock(), fn()) }, icon(ic))
  undoBtn = tool('undo', 'undo', takeBack)
  soundBtn = tool(S.muted ? 'mute' : 'sound', S.muted ? 'soundOff' : 'sound', toggleMute)
  syncMuteBtn()
  const quit = () => {
    // every game but one online waits in the menu
    if (!match || match.end || match.mode.kind !== 'online' || !match.game.moves.length) return home()
    say(t('leaveSure'), 0, { k: 'yes', fn: home }, { k: 'no', fn: showAsk })
  }
  tools.replaceChildren(tool('menu', 'menu', quit), undoBtn, tool('camera', 'camera', () => stage.rig.reset()), soundBtn)
}

/** A move to be taken back online: who asked, and the position (number of moves) in which it was refused. */
let asked: 'me' | 'them' | null = null
let refusedAt = -1
let pauseTimer: ReturnType<typeof setTimeout> | undefined
function takeBack(): void {
  if (!match?.canUndo) return
  if (match.mode.kind !== 'online') {
    sound.stopVoice()
    return match.undo()
  }
  const n = match.game.moves.length
  if (asked || refusedAt === n) return
  if (!conn?.send({ t: 'undo', n })) return say(t('lost'))
  setAsked('me')
  say(t('undoSent'), 7000)
}
function setAsked(who: typeof asked): void {
  asked = who
  clearTimeout(pauseTimer)
  match?.pause(who !== null)
  // nobody answers: the game goes on
  if (who) pauseTimer = setTimeout(() => match?.pause(false), 25_000)
  plate()
}
/** The other player's question stays until it is answered or a move settles it. */
function showAsk(): void {
  if (asked !== 'them' || !match || match.end) return
  const n = match.game.moves.length
  const answer = (ok: boolean) => () => {
    setAsked(null)
    if (!conn?.send({ t: 'undoAnswer', n, ok })) say(t('lost'))
  }
  say(`${names.foe} ${t(backBy(n, match.foe) === 2 ? 'undoWants2' : 'undoWants1')}`, 0, { k: 'allow', fn: answer(true) }, { k: 'refuse', fn: answer(false) })
}
/** A move was played: the question is settled. */
function settle(mine: boolean): void {
  if (!asked) return
  const who = asked
  setAsked(null)
  if (who === 'them') say(null)
  else say(mine ? null : t('undoPassed'))
}
const nameOf = (m: Match, c: Color): string => (c === m.seat ? names.me : names.foe)
/** Neither helper makes sense where both players look at the same screen. */
const alone = (m: Match): boolean => m.mode.kind === 'ai' || m.mode.kind === 'online'
/** Refreshes only the clock elements inside both name plates (called at ~10 Hz during timed games). */
function updateClocks(): void {
  if (!match) return
  const snap = match.clock
  const now = performance.now()
  for (const who of ['me', 'foe'] as const) {
    const el = plates[who]
    const clk = el.querySelector<HTMLElement>('.clk')
    if (!clk) continue
    el.classList.toggle('timed', snap !== null)
    clk.hidden = snap === null
    if (!snap) continue
    const color: Color = who === 'me' ? match.near : other(match.near)
    const rem = snap.ms[color]
    const active = !match.end && snap.running === color
    const low = active && rem < LOW_TIME_MS
    const crit = active && rem <= CRITICAL_TIME_MS
    clk.classList.toggle('on', active)
    clk.classList.toggle('low', low)
    clk.classList.toggle('crit', crit)
    const val = clk.querySelector('.clk-val')!
    const text = formatClock(rem)
    if (val.textContent !== text) val.textContent = text
    const incEl = clk.querySelector<HTMLElement>('.clk-inc')!
    const bonus = match.lastBonus
    const showBonus = !!bonus && bonus.color === color && now - bonus.at < 1100
    incEl.classList.toggle('show', showBonus)
    if (showBonus) incEl.textContent = `+${Math.round(bonus.ms / 1000)}s`
  }
}

/** Redraws both name plates. Their elements stay: a finger may be resting on one. */
function plate(): void {
  if (!match) return
  const g = match.game
  for (const who of ['me', 'foe'] as const) {
    const el = plates[who]
    const color: Color = who === 'me' ? match.near : other(match.near)
    const name = nameOf(match, color)
    const local = match.mode.kind === 'local'
    if (!el.firstChild) el.append(h('span', { class: 'stone' }), h('span', { class: 'who' }, h('i', { class: 'dot' }), h('b'), h('small')), h('span', { class: 'pips' }, ...Array.from({ length: 6 }, () => h('i', { class: 'pip' }))), h('span', { class: 'clk', hidden: true }, h('b', { class: 'clk-val' }), h('em', { class: 'clk-inc' })))
    const turn = !match.end && g.turn === color
    el.classList.toggle('turn', turn)
    el.querySelector('.stone')!.className = `stone ${color === BLACK ? 'black' : 'white'}`
    el.querySelector('b')!.textContent = name
    el.querySelector('small')!.textContent = who === 'foe' && foeAway ? t('offline') : turn ? t(who === 'me' || local ? 'yourTurn' : 'thinks') : ''
    const dot = el.querySelector('.dot')!
    dot.classList.toggle('off', who === 'foe' && foeAway)
    dot.classList.toggle('on', who === 'me' && (match.auto || match.hinting))
    // the pips count what this side has pushed over
    const taken = g.lost[color === BLACK ? WHITE : BLACK]
    el.querySelectorAll('.pip').forEach((p, i) => p.classList.toggle('full', i < taken))
    el.setAttribute('aria-label', `${name}: ${taken} / 6`)
  }
  updateClocks()
  const online = match.mode.kind === 'online'
  undoBtn.hidden = match.mode.kind === 'guide' || (online && match.clock !== null)
  undoBtn.disabled = !match.canUndo || (online && (asked !== null || refusedAt === match.game.moves.length))
  undoBtn.title = t(online ? 'undoAsk' : 'undo')
  undoBtn.setAttribute('aria-label', undoBtn.title)
}
let gleamTimer: ReturnType<typeof setTimeout> | undefined
function gleamPlate(): void {
  const el = plates.me
  clearTimeout(gleamTimer)
  el.classList.remove('gleam')
  void el.offsetWidth
  el.classList.add('gleam')
  gleamTimer = setTimeout(() => el.classList.remove('gleam'), 980)
}

onLongPress(plates.me, () => {
  if (!match || match.end || !alone(match)) return
  match.setAuto(!match.auto)
  if (match.auto) gleamPlate()
  navigator.vibrate?.(match.auto ? [35] : [20, 60, 20])
  plate()
})

function toggleHint(): void {
  if (!match || match.end || !alone(match)) return
  hinting = !match.hinting
  match.setHint(hinting)
  if (hinting) gleamPlate()
  navigator.vibrate?.(hinting ? [20] : [12, 50, 12])
  plate()
}

onTaps(plates.me, toggleHint)

function leaveMatch(): void {
  tour?.close()
  tour = null
  match?.dispose()
  match = null
  lots.stop()
  setAsked(null)
  foeAway = false
  sound.voice = false
  sound.stopVoice()
  say(null)
  if (conn) {
    conn.leave()
    conn = null
  }
  hud.hidden = true
  hud.className = ''
  coach.hidden = true
  if (!stage.rig.menu || !attracting) {
    stage.rig.menu = true
    stage.sound = null
    attracting = true
    attract.start()
  }
  layout()
}

let attracting = false
/** The board belongs to a game or to the instructions now. */
function takeBoard(): void {
  attracting = false
  attract.stop()
  stage.sound = sound
  tour?.close()
  tour = null
}
function startTour(): void {
  leaveMatch()
  takeBoard()
  hide()
  tour = new Tour(stage, $('tour'), {
    home,
    practise: () => startGuide(),
    play: () => {
      set('level', 1)
      startAi()
    },
    tap: () => (sound.unlock(), sound.tap()),
    layout,
  })
}

function startTactics(): void {
  leaveMatch()
  takeBoard()
  hide()
  tour = new Tactics(stage, $('tour'), {
    home,
    play: () => {
      leaveMatch()
      show(aiMenu)
    },
    tap: () => (sound.unlock(), sound.tap()),
    layout,
  })
}

function enter(mode: Mode, me: Color, layoutName: typeof S.layout, ev: Partial<MatchEvents>, start?: Match['game'], clock: ClockPreset = 'none', clockMs?: [number, number]): Match {
  match?.dispose()
  match = null
  lots.stop()
  setAsked(null)
  refusedAt = -1
  takeBoard()
  sound.voice = true
  sound.primeVoice()
  const m = (match = new Match(stage, mode, me, layoutName, { update: () => plate(), clock: () => updateClocks(), tick: (u) => sound.clockTick(u), end: ended, send: () => true, select: () => sound.select(), ...ev }, start, clock, clockMs))
  stage.rig.menu = false
  hud.hidden = false
  hud.className = mode.kind === 'guide' ? 'guide' : ''
  hide()
  if (hinting && alone(m)) m.setHint(true)
  plate()
  return m
}

function startAi(): void {
  const me = lot() ? BLACK : WHITE
  names = { me: S.name || t('you'), foe: t(`l${S.level}` as Key) }
  foeAway = false
  playAi(S.level as Level, me, S.layout, undefined, S.clock)
  drawn(me === BLACK)
}
function playAi(level: Level, me: Color, layoutName: typeof S.layout, start?: Match['game'], clock: ClockPreset = 'none', clockMs?: [number, number]): void {
  const saveClock = (m: Match) => {
    const snap = m.clock
    return snap ? { clock: snap.preset, clockMs: [Math.max(100, snap.ms[1]), Math.max(100, snap.ms[2])] as [number, number] } : {}
  }
  const m = enter({ kind: 'ai', level }, me, layoutName, {
    update: () => {
      plate()
      if (match === m) keepGame(m.end || m.game.result ? null : { level, me, layout: layoutName, moves: [...m.game.moves], ...saveClock(m) })
    },
  }, start, clock, clockMs)
  keepGame(null)
  if (start) keepGame({ level, me, layout: layoutName, moves: [...start.moves], ...saveClock(m) })
  m.begin()
}
function playLocal(duo: typeof S.duo, layoutName: typeof S.layout, start?: Match['game'], clock: ClockPreset = 'none', clockMs?: [number, number]): void {
  names = { me: duo[0] || t('black'), foe: duo[1] || t('white') }
  foeAway = false
  const keep = (m: Match) => {
    const snap = m.clock
    const extra = snap ? { clock: snap.preset, clockMs: [Math.max(100, snap.ms[1]), Math.max(100, snap.ms[2])] as [number, number] } : {}
    keepGame({ duo, layout: layoutName, moves: [...m.game.moves], ...extra })
  }
  const m = enter({ kind: 'local', turning: S.turning }, BLACK, layoutName, {
    update: () => {
      plate()
      if (match !== m) return
      if (m.end || m.game.result) keepGame(null)
      else keep(m)
    },
  }, start, clock, clockMs)
  if (start) keep(m)
  else keepGame(null)
  m.begin()
}
/** Two players here: the lot gives one of them the black marbles and with them the first move. */
function startLocal(): void {
  const duo: typeof S.duo = [S.duo[0] || t('p1'), S.duo[1] || t('p2')]
  const first = lot() ? 0 : 1
  playLocal(first === 0 ? duo : [duo[1], duo[0]], S.layout, undefined, S.clock)
  lots.show(duo, first, `${duo[first]} ${t('begins')}`)
}
/** Shows the lot of a game with one player at this page. */
function drawn(mine: boolean): void {
  const who = mine ? names.me : names.foe
  lots.show([names.me, names.foe], mine ? 0 : 1, who === t('you') ? t('youBegin') : `${who} ${t('begins')}`)
}
function resume(): void {
  const g = savedGame()
  const start = g && replay(g.layout, g.moves)
  if (!g || !start || start.result) {
    keepGame(null)
    return home()
  }
  if ('duo' in g) return playLocal(g.duo, g.layout, start, g.clock ?? 'none', g.clockMs)
  names = { me: S.name || t('you'), foe: t(`l${g.level}` as Key) }
  foeAway = false
  playAi(g.level, g.me, g.layout, start, g.clock ?? 'none', g.clockMs)
}

const WHY: Record<End['reason'], [Key, Key]> = { goal: ['winGoal', 'loseGoal'], resign: ['resignWin', 'resignLose'], away: ['awayWin', 'awayLose'], repetition: ['repetition', 'repetition'], quiet: ['quiet', 'quiet'], time: ['timeWin', 'timeLose'] }
let theyLeft = false
let theyWant = false
let iWant = false
function ended(e: End): void {
  if (!match) return
  const m = match
  if (asked) {
    setAsked(null)
    say(null)
  }
  const local = m.mode.kind === 'local'
  const won = local ? e.winner !== null : e.winner === m.me
  sound.finale(e.winner === null ? null : won)
  sound.victory(e.winner)
  $('live').textContent = t(e.winner === null ? 'draw' : won ? 'win' : 'lose')
  hud.hidden = true
  show(() => {
    const online = m.mode.kind === 'online'
    const again = online
      ? theyLeft
        ? h('p', {}, t('left'))
        : iWant
          ? h('p', {}, t('rematchSent'))
          : btn('rematch', () => {
              if (!conn?.send({ t: 'rematch' })) return say(t('lost'))
              iWant = true
              current?.()
            }, true)
      : btn('again', local ? startLocal : startAi, true)
    sheet(
      h('div', { class: `end ${e.winner === null ? '' : won ? 'won' : 'lost'}` },
        h('h1', {}, t(e.winner === null ? 'draw' : won ? 'win' : 'lose')),
        h('p', {}, local && e.winner !== null ? `${t(e.reason === 'time' ? 'localTimeWin' : 'localWin')} ${nameOf(m, e.winner)}.` : t(WHY[e.reason][won || e.winner === null ? 0 : 1])),
        h('p', { class: 'score' }, `${names.me} `, h('b', {}, String(m.game.lost[other(m.seat)])), ' : ', h('b', {}, String(m.game.lost[m.seat])), ` ${names.foe}`),
        online && theyWant && !iWant && !theyLeft && h('p', {}, t('rematchAsk')),
        h('div', { class: 'stack' }, again, btn('menu', home)),
        h('div', { class: 'links' }, link('look', () => {
          hide()
          hud.hidden = false
          plate()
        })),
      ),
    )
  })
}

// ---- guide ----------------------------------------------------------------------------------------------------------

function startGuide(step = 0): void {
  const all = lessons()
  const l = all[step]
  if (!l) return
  let solved = false
  const m = enter({ kind: 'guide' }, BLACK, 'daisy', {
    guide: (e) => {
      if (l.ok(e)) solved = true
      else say(t('gNot'))
      return solved
    },
    update: () => {
      if (!solved || !m || m.game.turn === BLACK) return
      solved = false
      say(null)
      setTimeout(() => {
        if (match !== m) return
        if (step + 1 < all.length) return startGuide(step + 1)
        coach.replaceChildren(h('h2', {}, t('gDone')), h('div', { class: 'row' }, link('menu', home), btn('gPlay', () => {
          set('level', 1)
          startAi()
        }, true)))
      }, step + 1 < all.length ? 1300 : 3200)
    },
  }, l.game)
  coach.hidden = false
  coach.replaceChildren(h('div', { class: 'row' }, h('span', {}, `${t('step')} ${step + 1} / ${all.length}`), link('skip', home)), h('h2', {}, t(l.title)), h('p', {}, t(l.text)))
  layout()
  m.begin()
}

// ---- online ---------------------------------------------------------------------------------------------------------

let conn: Connection | null = null
let waitingCode: string | null = null
let waitingClock: ClockPreset = 'none'

function connect(): Connection {
  conn?.leave()
  const c = (conn = new Connection({
    url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
    socket: (u) => new WebSocket(u) as unknown as import('./net/connection.ts').WebSocketLike,
    now: () => performance.now(),
    setTimeout: (f, ms) => setTimeout(f, ms),
    clearTimeout: (x) => clearTimeout(x as number),
  }))
  c.on((m) => conn === c && server(m))
  c.onStatus((s) => {
    if (conn !== c) return
    if (s === 'replaced') {
      conn = null
      waitingCode = null
      home()
      return say(t('elsewhere'), 0)
    }
    if (s === 'lost' && (match || waitingCode)) say(t('lost'), 0)
    if (s === 'open' && toast.textContent === t('lost')) say(null)
  })
  return c
}
/** Sends once the socket is open; gives up after a few seconds. */
function whenOpen(c: Connection, fn: () => void): void {
  if (c.status === 'open') return fn()
  const off = c.onStatus((s) => {
    if (s !== 'open') return
    off()
    clearTimeout(tm)
    fn()
  })
  const tm = setTimeout(() => {
    off()
    if (conn !== c) return
    c.close()
    conn = null
    failed('errConnect')
  }, 7000)
}
let error: Key | null = null
function failed(k: Key): void {
  error = k
  waitingCode = null
  show(onlineMenu)
}
const invite = () => `${location.origin}${location.pathname}?room=${waitingCode}`

const nameField = () => h('div', { class: 'field' }, h('label', { for: 'nick' }, t('name')), h('input', { id: 'nick', type: 'text', maxLength: 16, autocomplete: 'nickname', placeholder: t('namePh'), value: S.name, oninput: (e: Event) => set('name', (e.target as HTMLInputElement).value.trim()) }))
const errorBox = () => {
  const k = error
  error = null
  return k && h('div', { class: 'err', role: 'alert' }, t(k), k === 'errVersion' && h('div', { class: 'links' }, link('reload', () => location.reload())))
}
function join(code: string): void {
  sound.unlock()
  const c = connect()
  whenOpen(c, () => c.send({ t: 'join', v: BUILD, code, name: S.name }))
}

function onlineMenu(): void {
  const code = h('input', { class: 'code', type: 'text', maxLength: CODE_LENGTH, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'aria-label': t('code'), placeholder: t('code'), oninput: () => (go.disabled = !isCode(code.value.toUpperCase())) })
  const go = btn('join', () => join(code.value.toUpperCase()))
  go.disabled = true
  code.addEventListener('keydown', (e) => e.key === 'Enter' && !go.disabled && go.click())
  sheet(
    h('h1', {}, t('playOnline')),
    h('p', {}),
    errorBox(),
    nameField(),
    clockSeg(true),
    seg('layout', [['daisy', t('daisy')], ['classic', t('classic')]] as const, S.layout, (v) => set('layout', v)),
    h('div', { class: 'stack' }, btn('create', () => {
      const c = connect()
      whenOpen(c, () => c.send({ t: 'create', v: BUILD, name: S.name, layout: S.layout, clock: S.clock }))
    }, true)),
    h('p', { class: 'or' }, t('or')),
    h('div', { class: 'inline field' }, code, go),
    h('div', { class: 'links' }, link('back', home)),
  )
}
const invited = (code: string) => () =>
  sheet(h('h1', {}, t('invited')), h('p', {}, t('invitedText')), errorBox(), nameField(), h('div', { class: 'stack' }, btn('join', () => join(code), true)), h('div', { class: 'links' }, link('menu', () => (clearRoom(), home()))))
const clearRoom = () => history.replaceState(null, '', location.pathname)

function waiting(): void {
  const share = async () => {
    const url = invite()
    // the share sheet where it is a phone's habit, the clipboard elsewhere
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) return void navigator.share({ title: 'Hexodus', text: t('shareText'), url }).catch(() => {})
    try {
      await navigator.clipboard.writeText(url)
      say(t('copied'))
    } catch {
      prompt(t('share'), url)
    }
  }
  sheet(h('h1', {}, t('waiting')), h('p', {}, t('waitingText')), waitingClock !== 'none' && h('p', { class: 'wait-clock' }, `${t('clock')}: `, h('b', {}, CLOCKS[waitingClock].label)), h('div', { class: 'pulse', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('p', { class: 'bigcode' }, waitingCode ?? ''), h('div', { class: 'stack' }, btn('share', () => void share(), true), btn('cancel', home)))
}

const ERR: Partial<Record<string, Key>> = { noRoom: 'errNoRoom', badToken: 'errNoRoom', roomFull: 'errRoomFull', version: 'errVersion', tooMany: 'errTooMany' }
let claimTimer: ReturnType<typeof setTimeout> | undefined
function away(claimIn: number | null): void {
  clearTimeout(claimTimer)
  const was = foeAway
  foeAway = claimIn !== null
  if (match && !match.end) {
    if (claimIn !== null) {
      say(t('away'), 9000)
      claimTimer = setTimeout(() => foeAway && match && !match.end && say(t('awayWin'), 0, { k: 'claim', fn: () => conn?.send({ t: 'claim' }) }), claimIn + 300)
    } else if (was && asked !== 'them') say(t('backAgain'))
    showAsk()
  }
  plate()
}

function server(m: ServerMsg): void {
  switch (m.t) {
    case 'room':
      waitingCode = m.code
      waitingClock = m.clock
      clearRoom()
      if (!match) show(waiting)
      break
    case 'state': {
      waitingCode = null
      theyLeft = false
      const color = m.you
      names = { me: m.names[color] || t('you'), foe: m.names[color === BLACK ? WHITE : BLACK] || t('opponent') }
      const before = match?.game.moves.length ?? 0
      const running = match?.mode.kind === 'online' && match.me === color && !(match.end && !m.end)
      if (running) {
        match!.sync(m.layout, m.moves, m.end)
        match!.syncClock(m.clock)
        refusedAt = -1
        if (m.moves.length < before && !m.end) {
          sound.stopVoice()
          say(t('undoDone'))
        } else if (asked && !m.undo) say(null)
      }
      else {
        const c = conn!
        const n = enter({ kind: 'online' }, color, m.layout, { send: (k, v) => {
          const ok = c.send({ t: 'move', n: k, m: v })
          if (ok) settle(true)
          return ok
        } })
        n.syncClock(m.clock)
        if (m.moves.length || m.end) n.sync(m.layout, m.moves, m.end)
        else {
          n.begin()
          drawn(color === BLACK)
        }
      }
      iWant = m.rematch.me
      theyWant = m.rematch.them
      setAsked(m.undo)
      away(m.claimIn)
      if (match?.end) current?.()
      break
    }
    case 'undo':
      setAsked('them')
      sound.tap()
      showAsk()
      break
    case 'undoNo':
      if (asked !== 'me' || !match) break
      refusedAt = match.game.moves.length
      setAsked(null)
      say(t('undoNo'))
      break
    case 'move':
      if (match && m.n === match.game.moves.length) settle(false)
      if (match && !match.receive(m.n, m.m, m.end, m.clock)) conn?.resume()
      break
    case 'end':
      match?.finish(m.end)
      break
    case 'away':
      away(m.claimIn)
      break
    case 'back':
      away(null)
      break
    case 'rematch':
      theyWant = true
      if (match?.end) current?.()
      break
    case 'left':
      theyLeft = true
      conn?.forget()
      foeAway = true
      plate()
      if (match?.end) current?.()
      break
    case 'error':
      if (m.reason === 'illegal' || m.reason === 'notYourTurn') conn?.resume()
      else if (m.reason === 'noRoom' && match?.end) {
        // the room closed after the game: the result stays on the screen
        theyLeft = true
        conn?.forget()
        current?.()
      } else if (ERR[m.reason]) {
        const k = ERR[m.reason]!
        leaveMatch()
        failed(k)
      }
  }
}

// ---- pointer and keys -----------------------------------------------------------------------------------------------

const fingers = new Map<number, { x: number; y: number }>()
let owner: 'game' | 'camera' | null = null
let pinch = 0
/** A second finger or another mouse button: this press is no tap. */
let noTap = false
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock()
  // who has seen enough of a falling marble taps
  if (stage.skip()) return
  if (!match) return
  canvas.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (fingers.size === 1) noTap = e.button !== 0
  if (fingers.size > 1) noTap = true
  if (fingers.size === 2) {
    if (owner === 'game') match.cancelDrag()
    owner = 'camera'
    const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }]
    pinch = Math.hypot(a.x - b.x, a.y - b.y)
    return
  }
  owner = e.button === 0 && match.down(stage.pick(e.clientX, e.clientY)) ? 'game' : 'camera'
  travelled = 0
})
let travelled = 0
canvas.addEventListener('pointermove', (e) => {
  if (!match) return
  const f = fingers.get(e.pointerId)
  if (!f) {
    if (e.pointerType === 'mouse') match.over(stage.pick(e.clientX, e.clientY))
    return
  }
  const dx = e.clientX - f.x
  const dy = e.clientY - f.y
  travelled += Math.abs(dx) + Math.abs(dy)
  f.x = e.clientX
  f.y = e.clientY
  if (owner === 'game') match.move(stage.pick(e.clientX, e.clientY))
  else if (fingers.size === 2) {
    const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }]
    const d = Math.hypot(a.x - b.x, a.y - b.y)
    if (pinch && d) stage.rig.scale(pinch / d)
    pinch = d
    stage.rig.drag(dx / 2, dy / 2)
  } else if (travelled > 6) stage.rig.drag(dx, dy)
})
const lift = (e: PointerEvent) => {
  if (!fingers.delete(e.pointerId) || !match) return
  if (owner === 'game') e.type === 'pointerup' ? match.up(stage.pick(e.clientX, e.clientY)) : match.cancelDrag()
  else if (owner === 'camera' && fingers.size === 0 && !noTap && travelled <= 6 && e.type === 'pointerup') match.up(stage.pick(e.clientX, e.clientY))
  if (fingers.size === 0) owner = null
}
canvas.addEventListener('pointerup', lift)
canvas.addEventListener('pointercancel', lift)
canvas.addEventListener('contextmenu', (e) => e.preventDefault())
canvas.addEventListener('wheel', (e) => {
  e.preventDefault()
  if (match) stage.rig.scale(Math.exp(e.deltaY * 0.0012))
}, { passive: false })

const deg = Math.PI / 180
const GO: Record<string, number> = { KeyE: 60, KeyD: 0, KeyC: -60, KeyZ: -120, KeyA: 180, KeyQ: 120 }
const ARROW: Record<string, number> = { ArrowRight: 0, ArrowLeft: 180, ArrowUp: 65, ArrowDown: -115 }
const isKey = (e: KeyboardEvent, code: string, ch: string) => e.code === code || e.key.toLowerCase() === ch
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea'))
let xHeld = false
addEventListener('keyup', (e) => {
  if (isKey(e, 'KeyX', 'x')) xHeld = false
})
addEventListener('blur', () => (xHeld = false))
addEventListener('keydown', (e) => {
  if (isKey(e, 'KeyX', 'x')) {
    if (!e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) xHeld = true
    return
  }
  if (xHeld && isKey(e, 'KeyC', 'c') && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
    if (!e.repeat && panel.hidden && match && !match.end && alone(match)) toggleHint()
    e.preventDefault()
    return
  }
  if (tour && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.code === 'ArrowRight') tour.step(1)
    else if (e.code === 'ArrowLeft') tour.step(-1)
    else if (e.code === 'Escape') home()
    return
  }
  if (!e.metaKey && !e.ctrlKey && !e.altKey && panel.hidden && stage.skip()) return void e.preventDefault()
  if (e.metaKey || e.ctrlKey || e.altKey || !panel.hidden || !match || (e.target instanceof HTMLElement && e.target.closest('button, input, a'))) return
  if (e.code in ARROW) match.key({ cursor: ARROW[e.code]! * deg })
  else if (e.code in GO) match.key({ go: stage.directionAt(GO[e.code]! * deg) })
  else if (e.code === 'Enter' || e.code === 'Space') match.key('enter')
  else if (e.code === 'Escape') match.key('escape')
  else if (e.code === 'KeyU' || e.code === 'Backspace') takeBack()
  else return
  e.preventDefault()
})

// ---- app ------------------------------------------------------------------------------------------------------------

interface InstallEvent extends Event {
  prompt(): Promise<unknown>
}
let installEvent: InstallEvent | null = null
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as InstallEvent
  if (current && !match && document.querySelector('.mark')) current()
})
function install(): void {
  void installEvent?.prompt()
  installEvent = null
}
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('./sw.js').then((r) => {
    const offer = (w: ServiceWorker | null) => w && navigator.serviceWorker.controller && say(t('update'), 0, { k: 'reload', fn: () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
      w.postMessage({ t: 'skipWaiting' })
    } })
    offer(r.waiting)
    r.addEventListener('updatefound', () => {
      const w = r.installing
      w?.addEventListener('statechange', () => w.state === 'installed' && !match && offer(w))
    })
  }).catch(() => {})
}

Ai.failed = () => say(t('update'), 0, { k: 'reload', fn: () => location.reload() })
addEventListener('online', () => conn?.check())

const GESTURES = ['pointerdown', 'touchend', 'click', 'keydown'] as const
let welcomeArmed = false
const disarmWelcome = () => {
  if (!welcomeArmed) return
  welcomeArmed = false
  for (const ev of GESTURES) removeEventListener(ev, onWelcomeGesture, true)
}
const onWelcomeGesture = () => {
  sound.unlock()
  if (sound.greet()) disarmWelcome()
}
const armWelcome = () => {
  if (welcomeArmed) return
  welcomeArmed = true
  for (const ev of GESTURES) addEventListener(ev, onWelcomeGesture, true)
}
const scheduleGreet = () => {
  armWelcome()
  sound.tryGreetAuto(armWelcome, disarmWelcome)
}

let hiddenAt = 0
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    xHeld = false
    hiddenAt = Date.now()
    return
  }
  conn?.check()
  if (hiddenAt && Date.now() - hiddenAt >= 1500 && !tour) {
    hiddenAt = 0
    sound.resetGreet()
    scheduleGreet()
  }
})
addEventListener('pageshow', (e) => {
  if (e.persisted && !tour) {
    sound.resetGreet()
    scheduleGreet()
  }
})

labels()
const params = new URLSearchParams(location.search)
const room = params.get('room')?.toUpperCase()
let held: string | null = null
try {
  held = (JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null') as { code?: string } | null)?.code ?? null
} catch {
  /* storage blocked */
}
home()
if (held && !(isCode(room) && room !== held)) {
  // reloaded in the middle of a game: back to the same seat
  connect()
  show(() => sheet(h('h1', {}, t('playOnline')), h('p', {}, t('rejoining')), h('div', { class: 'pulse', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('div', { class: 'stack' }, btn('cancel', home))))
} else if (isCode(room)) show(invited(room))
stage.onFrame = () => {
  if (stage.frames < 2) return
  stage.onFrame = null
  reveal()
  if (!held) scheduleGreet()
}
// for the browser tests and the picture tools
Object.assign(window, { __hexodus: { stage, match: () => match, conn: () => conn, sound, attract, tour: () => tour, net: (t: 'resign') => conn?.send({ t }) } })
