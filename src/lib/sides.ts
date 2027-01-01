/**
 * The three halves of the app: Plee (music), Pleetube (video) and Pleeterest (pictures). Each has its own pages,
 * its own tabs in the dock and its own accent; the switch at the top of every page goes between them.
 */
export type Side = 'plee' | 'tube' | 'pins';
export const SIDES: Side[] = ['plee', 'tube', 'pins'];
export const ROOT: Record<Side, string> = { plee: '/', tube: '/tube', pins: '/pins' };
export const SIDE_NAME: Record<Side, string> = { plee: 'Plee Music', tube: 'Pleetube', pins: 'Pleeterest' };
export const sideOf = (path: string): Side => (path === '/tube' || path.startsWith('/tube/') ? 'tube' : path === '/pins' || path.startsWith('/pins/') ? 'pins' : 'plee');
/** Where a side was left in this visit (the Shell writes it down), or its first page. */
export function leftAt(side: Side): string {
  try {
    return sessionStorage.getItem(`plee.at.${side}`) || ROOT[side];
  } catch {
    return ROOT[side];
  }
}
