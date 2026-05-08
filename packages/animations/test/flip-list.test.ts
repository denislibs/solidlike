import { describe, it, expect, beforeEach } from 'vitest';
import { signal } from '@flint/core';
import { flipList } from '../src/flip-list.js';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

beforeEach(() => { document.body.replaceChildren(); });

interface Item { id: string; x: number; y: number }

function makeChild(item: Item): HTMLDivElement {
  const el = document.createElement('div');
  el.dataset.id = item.id;
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: item.x, y: item.y, top: item.y, left: item.x,
      bottom: item.y + 10, right: item.x + 10, width: 10, height: 10,
      toJSON() { return this; },
    } as DOMRect),
  });
  return el;
}

function rebuild(container: HTMLElement, items: Item[]): void {
  container.replaceChildren(...items.map(makeChild));
}

describe('flipList', () => {
  it('animates children whose positions changed between snapshots', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const items = signal<Item[]>([
      { id: 'a', x: 0,  y: 0 },
      { id: 'b', x: 20, y: 0 },
    ]);
    rebuild(container, items.peek());

    // Capture animate() calls per element.
    const calls: Array<{ id: string; keyframes: unknown }> = [];
    for (const child of Array.from(container.children) as HTMLElement[]) {
      child.animate = ((kfs: Keyframe[]) => {
        calls.push({ id: child.dataset.id!, keyframes: kfs });
        return { finished: Promise.resolve() } as Animation;
      }) as HTMLElement['animate'];
    }

    const dispose = flipList(container, items, (i) => i.id, { duration: 100 });

    // Reorder: swap a and b. Reposition x coords too.
    const next: Item[] = [
      { id: 'b', x: 0,  y: 0 },
      { id: 'a', x: 20, y: 0 },
    ];
    rebuild(container, next);
    // Re-mock animate on the new children (they're fresh DOM nodes).
    for (const child of Array.from(container.children) as HTMLElement[]) {
      child.animate = ((kfs: Keyframe[]) => {
        calls.push({ id: child.dataset.id!, keyframes: kfs });
        return { finished: Promise.resolve() } as Animation;
      }) as HTMLElement['animate'];
    }
    items.value = next;

    await wait(20); // RAF in happy-dom is timer-backed; small wait suffices
    expect(calls.length).toBe(2);
    // 'b' moved from x=20 to x=0 → dx=20, kf starts at translate(20px,0px)
    const bCall = calls.find(c => c.id === 'b')!;
    const bKfs = bCall.keyframes as Keyframe[];
    expect((bKfs[0] as { transform: string }).transform).toBe('translate(20px, 0px)');
    // 'a' moved from x=0 to x=20 → dx=-20
    const aCall = calls.find(c => c.id === 'a')!;
    expect(((aCall.keyframes as Keyframe[])[0] as { transform: string }).transform)
      .toBe('translate(-20px, 0px)');
    dispose();
  });

  it('does not animate items whose position did not change', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const items = signal<Item[]>([{ id: 'a', x: 5, y: 5 }]);
    rebuild(container, items.peek());

    let calls = 0;
    const child = container.firstElementChild as HTMLElement;
    child.animate = (() => { calls++; return { finished: Promise.resolve() } as Animation; }) as HTMLElement['animate'];

    const dispose = flipList(container, items, (i) => i.id);
    items.value = [{ id: 'a', x: 5, y: 5 }];
    await wait(20);
    // Same position → no animation.
    expect(calls).toBe(0);
    dispose();
  });

  it('skips items that are newly added (no prior rect)', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const items = signal<Item[]>([{ id: 'a', x: 0, y: 0 }]);
    rebuild(container, items.peek());

    const dispose = flipList(container, items, (i) => i.id);

    // Add a new item; rebuild DOM with both. The new item has no `prev` rect.
    const next: Item[] = [{ id: 'a', x: 0, y: 0 }, { id: 'new', x: 30, y: 0 }];
    rebuild(container, next);
    let newCalls = 0;
    for (const child of Array.from(container.children) as HTMLElement[]) {
      child.animate = (() => { newCalls++; return { finished: Promise.resolve() } as Animation; }) as HTMLElement['animate'];
    }
    items.value = next;
    await wait(20);
    expect(newCalls).toBe(0); // 'a' didn't move; 'new' has no prior rect — skipped
    dispose();
  });
});
