/** Hold your own name plate this long: the autopilot takes over (or hands back). */
export const HOLD_MS = 1500
/** Moving further than this breaks the hold off. */
const SLACK = 14

/**
 * Watches one element for a long press. Nothing shows while the finger is down: whoever looks over the player's
 * shoulder sees a finger resting on a name.
 */
export function onLongPress(el: HTMLElement, fire: () => void, ms = HOLD_MS): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let x = 0
  let y = 0
  const stop = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  el.addEventListener('pointerdown', (e) => {
    stop()
    if (e.button !== 0) return
    x = e.clientX
    y = e.clientY
    timer = setTimeout(() => {
      timer = null
      fire()
    }, ms)
  })
  el.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - x, e.clientY - y) > SLACK) stop()
  })
  for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(t, stop)
  // no context menu, no text selection on a long press
  el.addEventListener('contextmenu', (e) => e.preventDefault())
}

/** How long a person would take for this move: mostly 2–4 s, now and then up to 7, quicker when a marble falls. */
export function humanDelay(random: () => number, captures: boolean): number {
  const base = 2000 + 2200 * random()
  const ponder = random() < 0.28 ? 2800 * random() : 0
  return Math.round((base + ponder) * (captures ? 0.85 : 1))
}
