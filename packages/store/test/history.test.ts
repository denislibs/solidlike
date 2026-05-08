import { describe, it, expect } from 'vitest';
import { history } from '../src/history.js';

describe('history', () => {
  it('starts with no undo or redo available', () => {
    const h = history(0);
    expect(h.value.peek()).toBe(0);
    expect(h.canUndo.peek()).toBe(false);
    expect(h.canRedo.peek()).toBe(false);
  });

  it('set pushes onto undo stack and clears redo', () => {
    const h = history('a');
    h.set('b');
    expect(h.value.peek()).toBe('b');
    expect(h.canUndo.peek()).toBe(true);
    expect(h.canRedo.peek()).toBe(false);
  });

  it('undo restores previous value and enables redo', () => {
    const h = history(1);
    h.set(2);
    h.set(3);
    h.undo();
    expect(h.value.peek()).toBe(2);
    expect(h.canUndo.peek()).toBe(true);
    expect(h.canRedo.peek()).toBe(true);
    h.undo();
    expect(h.value.peek()).toBe(1);
    expect(h.canUndo.peek()).toBe(false);
  });

  it('redo restores undone value', () => {
    const h = history('a');
    h.set('b');
    h.undo();
    h.redo();
    expect(h.value.peek()).toBe('b');
    expect(h.canRedo.peek()).toBe(false);
  });

  it('a fresh set after undo clears the redo stack', () => {
    const h = history(1);
    h.set(2); h.set(3);
    h.undo(); // back to 2
    h.set(99); // diverges from history; redo of 3 must be lost
    expect(h.canRedo.peek()).toBe(false);
    h.undo();
    expect(h.value.peek()).toBe(2);
    h.redo();
    expect(h.value.peek()).toBe(99);
  });

  it('respects limit by dropping oldest entries', () => {
    const h = history(0, { limit: 3 });
    h.set(1); h.set(2); h.set(3); h.set(4); // past should hold [1,2,3]
    h.undo(); h.undo(); h.undo();
    expect(h.value.peek()).toBe(1);
    expect(h.canUndo.peek()).toBe(false); // 0 was dropped
  });

  it('reset clears both stacks', () => {
    const h = history('a');
    h.set('b'); h.set('c');
    h.reset('z');
    expect(h.value.peek()).toBe('z');
    expect(h.canUndo.peek()).toBe(false);
    expect(h.canRedo.peek()).toBe(false);
  });

  it('undo/redo are no-ops when their stack is empty', () => {
    const h = history('only');
    h.undo();
    expect(h.value.peek()).toBe('only');
    h.redo();
    expect(h.value.peek()).toBe('only');
  });
});
