import type { ScrollPosition } from './types.js';

export interface HistoryState {
  scroll?: ScrollPosition;
}

export function getCurrentLocation(): { path: string; fullPath: string; query: Record<string, string>; hash: string } {
  const { pathname, search, hash } = window.location;
  return {
    path: pathname,
    fullPath: pathname + search + hash,
    query: parseQuery(search),
    hash: hash || ''
  };
}

export function parseQuery(search: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!search || search === '?') return result;
  const s = search.startsWith('?') ? search.slice(1) : search;
  for (const part of s.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq < 0) result[decodeURIComponent(part)] = '';
    else result[decodeURIComponent(part.slice(0, eq))] = decodeURIComponent(part.slice(eq + 1));
  }
  return result;
}

export function stringifyQuery(query: Record<string, string>): string {
  const entries = Object.entries(query).filter(([_, v]) => v !== undefined);
  if (entries.length === 0) return '';
  return '?' + entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

export function pushUrl(fullPath: string, state: HistoryState = {}): void {
  history.pushState(state, '', fullPath);
}

export function replaceUrl(fullPath: string, state: HistoryState = {}): void {
  history.replaceState(state, '', fullPath);
}
