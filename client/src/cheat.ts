/** Hold your own name plate this long: the autopilot takes over (or hands back). */
export const HOLD_MS = 1500
/** Hold the manual entry this long: the hidden tactics guide opens. */
export const TACTICS_HOLD_MS = 3000
/** Moving further than this breaks the hold off. */
const SLACK = 14

/**
 * Watches one element for a long press. Nothing shows while the finger is down: whoever looks over the player's
 * shoulder sees a finger resting on a name. When used on a button, a triggered long press suppresses the following
 * click so the button's normal action does not also fire.
 */
export function onLongPress(el: HTMLElement, fire: () => void, ms = HOLD_MS): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let suppressClick = false
  let x = 0
  let y = 0
  const stop = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  el.addEventListener('pointerdown', (e) => {
    stop()
    suppressClick = false
    if (e.button !== 0) return
    x = e.clientX
    y = e.clientY
    timer = setTimeout(() => {
      timer = null
      suppressClick = true
      fire()
    }, ms)
  })
  el.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - x, e.clientY - y) > SLACK) stop()
  })
  for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(t, stop)
  el.addEventListener(
    'click',
    (e) => {
      if (!suppressClick) return
      suppressClick = false
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true,
  )
  // no context menu, no text selection on a long press
  el.addEventListener('contextmenu', (e) => e.preventDefault())
}

/** This many quick taps on the own name plate: the best move is shown (or no longer). */
export const TAPS = 5
/** Longest pause between two of them, and longest single touch. */
const GAP_MS = 550

export function onTaps(el: HTMLElement, fire: () => void, n = TAPS): void {
  let count = 0
  let last = -Infinity
  let down = 0
  el.addEventListener('pointerdown', (e) => {
    if (e.button === 0) down = e.timeStamp
  })
  el.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || e.timeStamp - down > GAP_MS) {
      count = 0
      return
    }
    count = e.timeStamp - last < GAP_MS ? count + 1 : 1
    last = e.timeStamp
    if (count < n) return
    count = 0
    fire()
  })
}

/** How long a person would take for this move: mostly 2–4 s, now and then up to 7, quicker when a marble falls. */
export function humanDelay(random: () => number, captures: boolean): number {
  const base = 2000 + 2200 * random()
  const ponder = random() < 0.28 ? 2800 * random() : 0
  return Math.round((base + ponder) * (captures ? 0.85 : 1))
}
