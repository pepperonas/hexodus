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
  versus: 'M8.2 4.6a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2zM15.8 10.2a4.6 4.6 0 1 1-4.3 6.2',
  duo: 'M7.5 4.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM16.5 4.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM2.5 19v-1.5a4 4 0 0 1 4-4h2a4 4 0 0 1 2.6 1M21.5 19v-1.5a4 4 0 0 0-4-4h-2a4 4 0 0 0-4 4V19',
  link: 'M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7l1-1',
  film: 'M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4zM10 8.8v6.4l5.2-3.2z',
  play: 'M8 5.5v13l10.5-6.5z',
  next: 'M9 5l7 7-7 7',
  menu: 'M5 7h14M5 12h14M5 17h14',
  heart: 'M12 20s-7.5-4.8-9.2-9C1.6 7.9 3.7 5 6.8 5c1.9 0 3.4 1 5.2 2.8C13.8 6 15.3 5 17.2 5c3.1 0 5.2 2.9 4 6-1.7 4.2-9.2 9-9.2 9z',
  star: 'M12 3.2l2.6 5.4 6 .9-4.3 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.3-4.2 6-.9z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18',
  code: 'M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.5 5.5l-3 13',
  insta: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM17.3 6.7h.01',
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
