import { describe, it, expect } from 'vitest';
import { signal } from '../src/signal.js';
import { html, mount } from '../src/template.js';
import { jsx } from '../src/jsx-runtime.js';
import { mountJSX } from '../src/jsx-mount.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';

function root(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

describe('JSX SVG — namespace', () => {
  it('creates <svg> root in SVG namespace', () => {
    const r = root();
    mountJSX(jsx('svg', { width: 100, height: 100, children: null }), r);
    const svg = r.querySelector('svg')!;
    expect(svg.namespaceURI).toBe(SVG_NS);
  });

  it('propagates SVG namespace to nested children', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('g', {
        children: jsx('circle', { cx: 50, cy: 50, r: 20 }),
      }),
    }), r);
    const svg = r.querySelector('svg')!;
    const g = svg.querySelector('g')!;
    const circle = svg.querySelector('circle')!;
    expect(g.namespaceURI).toBe(SVG_NS);
    expect(circle.namespaceURI).toBe(SVG_NS);
    // Sanity — these are real SVG elements, not unknown HTML
    // happy-dom doesn't expose SVGCircleElement globally; namespaceURI is the
    // authoritative check.
  });

  it('reverts to HTML inside <foreignObject>', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('foreignObject', {
        width: 200, height: 100,
        children: jsx('div', { class: 'inside', children: 'hi' }),
      }),
    }), r);
    const fo = r.querySelector('foreignObject')!;
    expect(fo.namespaceURI).toBe(SVG_NS);
    const div = fo.querySelector('.inside')!;
    expect(div.namespaceURI).toBe(XHTML_NS);
    expect(div).toBeInstanceOf(HTMLDivElement);
  });

  it('creates <math> in MathML namespace', () => {
    const r = root();
    mountJSX(jsx('math' as 'math', { children: null } as object), r);
    const math = r.querySelector('math')!;
    expect(math.namespaceURI).toBe(MATHML_NS);
  });
});

describe('JSX SVG — attributes', () => {
  it('sets shape attributes', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('rect', { x: 10, y: 20, width: 30, height: 40, fill: 'red' }),
    }), r);
    const rect = r.querySelector('rect')!;
    expect(rect.getAttribute('x')).toBe('10');
    expect(rect.getAttribute('y')).toBe('20');
    expect(rect.getAttribute('width')).toBe('30');
    expect(rect.getAttribute('height')).toBe('40');
    expect(rect.getAttribute('fill')).toBe('red');
  });

  it('sets kebab-case presentation attributes', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('path', {
        d: 'M0 0 L10 10',
        'stroke-width': 2,
        'stroke-linecap': 'round',
      }),
    }), r);
    const path = r.querySelector('path')!;
    expect(path.getAttribute('d')).toBe('M0 0 L10 10');
    expect(path.getAttribute('stroke-width')).toBe('2');
    expect(path.getAttribute('stroke-linecap')).toBe('round');
  });

  it('binds reactive signal to SVG attribute', async () => {
    const r = root();
    const radius = signal(10);
    mountJSX(jsx('svg', {
      children: jsx('circle', { cx: 50, cy: 50, r: radius }),
    }), r);
    const circle = r.querySelector('circle')!;
    expect(circle.getAttribute('r')).toBe('10');

    radius.value = 25;
    await Promise.resolve();
    expect(circle.getAttribute('r')).toBe('25');
  });
});

describe('JSX SVG — reactive children inside <svg>', () => {
  it('thunk-rendered JSX inside <svg> inherits SVG namespace', async () => {
    const r = root();
    const show = signal(true);
    mount(r, html`
      <svg width="100" height="100">
        ${() => show.value ? jsx('circle', { cx: 50, cy: 50, r: 20, fill: 'blue' }) : null}
      </svg>
    `);
    const svg = r.querySelector('svg')!;
    const circle = svg.querySelector('circle')!;
    // happy-dom doesn't expose SVGCircleElement globally; namespaceURI is the
    // authoritative check.
    expect(circle.namespaceURI).toBe(SVG_NS);
  });

  it('keyed reorder of JSX <circle>s preserves SVG namespace', async () => {
    const r = root();
    const items = signal([
      { id: 'a', cx: 10 },
      { id: 'b', cx: 30 },
      { id: 'c', cx: 50 },
    ]);
    mount(r, html`
      <svg>${() => items.value.map(it => jsx('circle', { key: it.id, cx: it.cx, cy: 20, r: 5 }))}</svg>
    `);
    const svg = r.querySelector('svg')!;
    let circles = Array.from(svg.querySelectorAll('circle'));
    expect(circles).toHaveLength(3);
    for (const c of circles) expect(c.namespaceURI).toBe(SVG_NS);

    const first = circles[0]!;
    // Reorder
    items.value = [items.value[2]!, items.value[0]!, items.value[1]!];
    await Promise.resolve();
    circles = Array.from(svg.querySelectorAll('circle'));
    expect(circles.map(c => c.getAttribute('cx'))).toEqual(['50', '10', '30']);
    // DOM identity for moved items preserved
    expect(circles).toContain(first);
  });
});

describe('JSX SVG — filter primitives and gradients', () => {
  it('renders a filter primitive chain', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('defs', {
        children: jsx('filter', {
          id: 'blur',
          children: jsx('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 3 }),
        }),
      }),
    }), r);
    const blur = r.querySelector('feGaussianBlur')!;
    expect(blur.namespaceURI).toBe(SVG_NS);
    expect(blur.getAttribute('stdDeviation')).toBe('3');
    expect(blur.getAttribute('in')).toBe('SourceGraphic');
  });

  it('renders a linear gradient with stops', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('defs', {
        children: jsx('linearGradient', {
          id: 'g1', x1: 0, y1: 0, x2: 100, y2: 0,
          children: [
            jsx('stop', { offset: 0, 'stop-color': 'red' }),
            jsx('stop', { offset: 1, 'stop-color': 'blue' }),
          ],
        }),
      }),
    }), r);
    const lg = r.querySelector('linearGradient')!;
    expect(lg.namespaceURI).toBe(SVG_NS);
    const stops = r.querySelectorAll('stop');
    expect(stops).toHaveLength(2);
    expect(stops[0]!.getAttribute('stop-color')).toBe('red');
    expect(stops[1]!.getAttribute('stop-color')).toBe('blue');
  });
});

describe('JSX SVG — text', () => {
  it('renders <text> with content', () => {
    const r = root();
    mountJSX(jsx('svg', {
      children: jsx('text', { x: 10, y: 20, 'font-size': 14, children: 'hello' }),
    }), r);
    const text = r.querySelector('text')!;
    expect(text.namespaceURI).toBe(SVG_NS);
    expect(text.textContent).toBe('hello');
    expect(text.getAttribute('font-size')).toBe('14');
  });
});
