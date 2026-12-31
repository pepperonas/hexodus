type Kid = Node | string | null | false | undefined
type Props = Record<string, unknown>
/** Small element builder: `on…` are listeners, `class`, `aria-…` and the like attributes, the rest properties. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'class' || k.includes('-') || k === 'for') e.setAttribute(k, String(v))
    else (e as unknown as Props)[k] = v
  }
  e.append(...kids.filter((x): x is Node | string => x !== null && x !== false && x !== undefined))
  return e
}
const PATHS: Record<string, string> = {
  undo: 'M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2',
  camera: 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9zM12 12l7.8-4.5M12 12v9M12 12 4.2 7.5',
  sound: 'M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  mute: 'M4 10v4h3l5 4V6L7 10zM16 9.5l5 5M21 9.5l-5 5',
  flag: 'M6 21V4M6 4h11l-2 4 2 4H6',
  menu: 'M5 7h14M5 12h14M5 17h14',
}
export function icon(name: keyof typeof PATHS): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 24 24')
  s.setAttribute('aria-hidden', 'true')
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', PATHS[name]!)
  s.append(p)
  return s
}
