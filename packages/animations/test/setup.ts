// happy-dom does not implement Element.animate(). Polyfill a stub for the
// animations package's own tests: returns an Animation-like object whose
// `finished` promise resolves immediately, sufficient to verify our APIs
// without driving real timing.

interface MockAnimation {
  finished: Promise<unknown>;
  cancel(): void;
}

if (!('animate' in Element.prototype)) {
  (Element.prototype as unknown as { animate: (k: unknown, o: unknown) => MockAnimation }).animate =
    function () {
      return {
        finished: Promise.resolve(),
        cancel() {},
      };
    };
}
