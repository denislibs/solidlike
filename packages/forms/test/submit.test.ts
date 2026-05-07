import { describe, it, expect, vi } from 'vitest';
import { control, createForm } from '../src/factories.js';

describe('handleSubmit', () => {
  it('does nothing if invalid', async () => {
    const handler = vi.fn();
    const form = createForm({
      email: control('', undefined, { validators: [v => (v ? null : 'req')] }),
    });
    const submit = form.handleSubmit(handler);
    const event = new Event('submit') as unknown as SubmitEvent;
    submit(event);
    await Promise.resolve();
    expect(handler).not.toHaveBeenCalled();
  });

  it('marks all touched on submit attempt', async () => {
    const form = createForm({
      a: control('x'),
      b: control('y'),
    });
    const submit = form.handleSubmit(() => {});
    submit(new Event('submit') as unknown as SubmitEvent);
    expect(form.controls.a.touched.value).toBe(true);
    expect(form.controls.b.touched.value).toBe(true);
  });

  it('calls handler with current values when valid', async () => {
    const handler = vi.fn();
    const form = createForm({ a: control('x'), b: control(42) });
    const submit = form.handleSubmit(handler);
    submit(new Event('submit') as unknown as SubmitEvent);
    await new Promise(r => setTimeout(r, 5));
    expect(handler).toHaveBeenCalledWith({ a: 'x', b: 42 });
  });

  it('submitting signal toggles during async handler', async () => {
    let resolveHandler!: () => void;
    const handler = () =>
      new Promise<void>(r => {
        resolveHandler = r;
      });
    const form = createForm({ a: control('x') });
    const submit = form.handleSubmit(handler);
    submit(new Event('submit') as unknown as SubmitEvent);
    await new Promise(r => setTimeout(r, 5));
    expect(form.submitting.value).toBe(true);
    resolveHandler();
    await new Promise(r => setTimeout(r, 5));
    expect(form.submitting.value).toBe(false);
  });
});
