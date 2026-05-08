/**
 * Drain pending microtasks so that effects, derived re-runs, and `resource()`
 * promise chains all settle before assertions. Use instead of ad-hoc
 * `await Promise.resolve()` chains in tests.
 *
 * @example
 * ```ts
 * id.value = 'b';
 * await flushEffects();
 * expect(myResource.data.peek()).toBe('b-result');
 * ```
 */
export async function flushEffects(): Promise<void> {
  // 16 cycles is generous: effects batch in one microtask, and deeper
  // promise chains (resource → fetcher → write) typically land within 3-4.
  for (let i = 0; i < 16; i++) await Promise.resolve();
}
