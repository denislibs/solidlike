// happy-dom's history.replaceState / pushState are no-ops and don't update
// window.location. This setup file patches them so URL-based tests work.
const _patchHistory = (method: 'replaceState' | 'pushState') => {
  const original = history[method].bind(history);
  history[method] = (state: unknown, title: string, url?: string | URL | null) => {
    original(state, title, url);
    if (url != null) {
      const href = typeof url === 'string' ? url : url.toString();
      const base = window.location.origin || 'http://localhost';
      const resolved = new URL(href, base);
      Object.defineProperty(window, 'location', {
        value: {
          href: resolved.href,
          origin: resolved.origin,
          protocol: resolved.protocol,
          host: resolved.host,
          hostname: resolved.hostname,
          port: resolved.port,
          pathname: resolved.pathname,
          search: resolved.search,
          hash: resolved.hash,
          assign: (u: string) => { history.pushState(null, '', u); },
          replace: (u: string) => { history.replaceState(null, '', u); },
          reload: () => {}
        },
        writable: true,
        configurable: true
      });
    }
  };
};

_patchHistory('replaceState');
_patchHistory('pushState');
