import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { mountJSX } from '../src/jsx-mount.js';
import { jsx, jsxs } from '../src/jsx-runtime.js';
import { Show, For, Switch, Match, Otherwise } from '../src/control-flow.js';

function root(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('<Show>', () => {
  it('renders children when `when` is truthy', () => {
    const r = root();
    mountJSX(
      jsx(Show as never, {
        when: true,
        children: () => jsx('p', { children: 'hi' }),
      }),
      r,
    );
    expect(r.querySelector('p')!.textContent).toBe('hi');
  });

  it('renders nothing when `when` is falsy and no fallback', () => {
    const r = root();
    mountJSX(
      jsx(Show as never, {
        when: false,
        children: () => jsx('p', { children: 'hi' }),
      }),
      r,
    );
    expect(r.querySelector('p')).toBeNull();
  });

  it('renders fallback when `when` is falsy', () => {
    const r = root();
    mountJSX(
      jsx(Show as never, {
        when: false,
        fallback: () => jsx('em', { children: 'empty' }),
        children: () => jsx('p', { children: 'hi' }),
      }),
      r,
    );
    expect(r.querySelector('em')!.textContent).toBe('empty');
  });

  it('reactively swaps content when `when` signal changes', async () => {
    const r = root();
    const visible = signal(true);
    mountJSX(
      jsx(Show as never, {
        when: visible,
        fallback: () => jsx('em', { children: 'hidden' }),
        children: () => jsx('p', { children: 'shown' }),
      }),
      r,
    );
    expect(r.querySelector('p')).not.toBeNull();
    visible.value = false;
    await flush();
    expect(r.querySelector('p')).toBeNull();
    expect(r.querySelector('em')!.textContent).toBe('hidden');
    visible.value = true;
    await flush();
    expect(r.querySelector('p')!.textContent).toBe('shown');
  });

  it('passes the non-null value to children when used as a guard', () => {
    const r = root();
    const user = signal<{ name: string } | null>({ name: 'Ada' });
    mountJSX(
      jsx(Show as never, {
        when: user,
        children: (u: { name: string }) => jsx('span', { children: u.name }),
      }),
      r,
    );
    expect(r.querySelector('span')!.textContent).toBe('Ada');
  });
});

describe('<For>', () => {
  it('renders each item', () => {
    const r = root();
    mountJSX(
      jsx('ul', {
        children: jsx(For as never, {
          each: [1, 2, 3],
          children: (n: number) => jsx('li', { key: n, children: String(n) }),
        }),
      }),
      r,
    );
    const lis = [...r.querySelectorAll('li')].map(li => li.textContent);
    expect(lis).toEqual(['1', '2', '3']);
  });

  it('reacts to signal-backed lists', async () => {
    const r = root();
    const items = signal<number[]>([1, 2]);
    mountJSX(
      jsx('ul', {
        children: jsx(For as never, {
          each: items,
          children: (n: number) => jsx('li', { key: n, children: String(n) }),
        }),
      }),
      r,
    );
    expect([...r.querySelectorAll('li')].map(li => li.textContent)).toEqual(['1', '2']);
    items.value = [3, 4, 5];
    await flush();
    expect([...r.querySelectorAll('li')].map(li => li.textContent)).toEqual(['3', '4', '5']);
  });

  it('renders empty fallback for empty arrays', () => {
    const r = root();
    mountJSX(
      jsx(For as never, {
        each: [],
        empty: () => jsx('p', { children: 'nothing here' }),
        children: () => jsx('span', { children: 'x' }),
      }),
      r,
    );
    expect(r.querySelector('p')!.textContent).toBe('nothing here');
    expect(r.querySelector('span')).toBeNull();
  });
});

describe('<Switch> / <Match> / <Otherwise>', () => {
  it('picks the first matching branch', () => {
    const r = root();
    mountJSX(
      jsx(Switch as never, {
        children: [
          jsx(Match as never, { when: false, children: () => jsx('span', { class: 'a', children: 'A' }) }),
          jsx(Match as never, { when: true, children: () => jsx('span', { class: 'b', children: 'B' }) }),
          jsx(Otherwise as never, { children: () => jsx('span', { class: 'c', children: 'C' }) }),
        ],
      }),
      r,
    );
    expect(r.querySelector('span.b')!.textContent).toBe('B');
    expect(r.querySelector('span.a')).toBeNull();
    expect(r.querySelector('span.c')).toBeNull();
  });

  it('falls through to <Otherwise> when no match', () => {
    const r = root();
    mountJSX(
      jsx(Switch as never, {
        children: [
          jsx(Match as never, { when: false, children: () => jsx('span', { class: 'a' }) }),
          jsx(Match as never, { when: 0, children: () => jsx('span', { class: 'b' }) }),
          jsx(Otherwise as never, { children: () => jsx('span', { class: 'fallback', children: 'else' }) }),
        ],
      }),
      r,
    );
    expect(r.querySelector('span.fallback')!.textContent).toBe('else');
  });

  it('reacts to signal-backed `when`', async () => {
    const r = root();
    const mode = signal<'a' | 'b' | 'c'>('a');
    mountJSX(
      jsx(Switch as never, {
        children: [
          jsx(Match as never, { when: () => mode.value === 'a', children: () => jsx('span', { class: 'a', children: 'A' }) }),
          jsx(Match as never, { when: () => mode.value === 'b', children: () => jsx('span', { class: 'b', children: 'B' }) }),
          jsx(Otherwise as never, { children: () => jsx('span', { class: 'c', children: 'C' }) }),
        ],
      }),
      r,
    );
    expect(r.querySelector('span.a')!.textContent).toBe('A');
    mode.value = 'b';
    await flush();
    expect(r.querySelector('span.b')!.textContent).toBe('B');
    expect(r.querySelector('span.a')).toBeNull();
    mode.value = 'c';
    await flush();
    expect(r.querySelector('span.c')!.textContent).toBe('C');
  });
});

describe('mixed JSX integration', () => {
  it('Show + For nested', async () => {
    const r = root();
    const visible = signal(true);
    const items = signal([10, 20]);
    mountJSX(
      jsx('div', {
        children: jsx(Show as never, {
          when: visible,
          children: () => jsxs('ul', {
            children: jsx(For as never, {
              each: items,
              children: (n: number) => jsx('li', { key: n, children: String(n) }),
            }),
          }),
        }),
      }),
      r,
    );
    expect([...r.querySelectorAll('li')].map(li => li.textContent)).toEqual(['10', '20']);
    items.value = [30];
    await flush();
    expect([...r.querySelectorAll('li')].map(li => li.textContent)).toEqual(['30']);
    visible.value = false;
    await flush();
    expect(r.querySelectorAll('li').length).toBe(0);
  });
});
