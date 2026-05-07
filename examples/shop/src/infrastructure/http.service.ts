export class HttpError extends Error {
  constructor(public readonly status: number, statusText: string, public readonly body?: unknown) {
    super(`HTTP ${status}: ${statusText}`);
    this.name = 'HttpError';
  }
}

export interface HttpRequestOptions {
  delayMs?: number;
  signal?: AbortSignal;
  query?: Record<string, string | number | boolean | undefined>;
}

const API_BASE = (typeof window !== 'undefined' && (window as unknown as { __API_BASE?: string }).__API_BASE) || 'http://localhost:5180';

function buildUrl(path: string, query?: HttpRequestOptions['query']): string {
  const url = path.startsWith('http') ? path : (path.startsWith('/api') || path.startsWith('/uploads')) ? `${API_BASE}${path}` : path;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.append(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}${url.includes('?') ? '&' : '?'}${qs}` : url;
}

export class HttpService {
  #csrfToken: string | null = null;

  async #ensureCsrfToken(): Promise<string> {
    if (this.#csrfToken) return this.#csrfToken;
    const res = await fetch(`${API_BASE}/api/csrf-token`, { credentials: 'include' });
    if (!res.ok) throw new HttpError(res.status, res.statusText);
    const { token } = await res.json() as { token: string };
    this.#csrfToken = token;
    return token;
  }

  invalidateCsrf(): void { this.#csrfToken = null; }

  async getJson<T>(path: string, options: HttpRequestOptions = {}): Promise<T> {
    const url = buildUrl(path, options.query);
    const opts: RequestInit = { credentials: 'include' };
    if (options.signal) opts.signal = options.signal;
    const [response] = await Promise.all([
      fetch(url, opts),
      options.delayMs ? new Promise(r => setTimeout(r, options.delayMs)) : Promise.resolve(),
    ]);
    if (!response.ok) {
      throw new HttpError(response.status, response.statusText, await this.#safeBody(response));
    }
    return response.json() as Promise<T>;
  }

  async send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, options: HttpRequestOptions = {}): Promise<T> {
    const url = buildUrl(path, options.query);
    const headers: Record<string, string> = { 'x-csrf-token': await this.#ensureCsrfToken() };
    const init: RequestInit = { method, credentials: 'include', headers, signal: options.signal };
    if (body instanceof FormData) {
      init.body = body;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let response = await fetch(url, init);
    if (response.status === 403) {
      const errBody = await this.#safeBody(response.clone());
      if (errBody && typeof errBody === 'object' && 'error' in errBody && (errBody as { error: string }).error.includes('CSRF')) {
        this.invalidateCsrf();
        headers['x-csrf-token'] = await this.#ensureCsrfToken();
        response = await fetch(url, init);
      }
    }
    if (!response.ok) {
      throw new HttpError(response.status, response.statusText, await this.#safeBody(response));
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }

  post<T>(path: string, body?: unknown, options: HttpRequestOptions = {}): Promise<T> { return this.send('POST', path, body, options); }
  patch<T>(path: string, body?: unknown, options: HttpRequestOptions = {}): Promise<T> { return this.send('PATCH', path, body, options); }
  put<T>(path: string, body?: unknown, options: HttpRequestOptions = {}): Promise<T> { return this.send('PUT', path, body, options); }
  delete<T>(path: string, options: HttpRequestOptions = {}): Promise<T> { return this.send('DELETE', path, undefined, options); }

  uploadUrl(relative: string): string {
    if (!relative) return '';
    if (relative.startsWith('http')) return relative;
    if (relative.startsWith('/uploads')) return `${API_BASE}${relative}`;
    return relative;
  }

  async #safeBody(response: Response): Promise<unknown> {
    try { return await response.json(); } catch { return null; }
  }
}
