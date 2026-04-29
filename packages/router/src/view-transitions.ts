/**
 * Run `commit` inside `document.startViewTransition` if available, else call directly.
 * Returns a Promise that resolves after the transition's `updateCallbackDone`.
 */
export function withViewTransition(commit: () => void, enabled: boolean): Promise<void> {
  type StartViewTransition = (cb: () => void) => { updateCallbackDone: Promise<void> };
  const doc = document as unknown as { startViewTransition?: StartViewTransition };
  if (enabled && typeof doc.startViewTransition === 'function') {
    const transition = doc.startViewTransition(commit);
    return transition.updateCallbackDone.catch(() => {});
  }
  commit();
  return Promise.resolve();
}
