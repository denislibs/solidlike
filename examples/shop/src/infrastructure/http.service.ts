// Thin wrapper over fetch with JSON parsing and an optional artificial
// delay for demo skeleton states. In a real app the delay defaults to 0.

export class HttpError extends Error {
  constructor(public readonly status: number, statusText: string) {
    super(`HTTP ${status}: ${statusText}`);
    this.name = 'HttpError';
  }
}

export interface HttpRequestOptions {
  /** Artificial delay in ms applied AFTER the fetch resolves (demo only). */
  delayMs?: number;
  signal?: AbortSignal;
}

export class HttpService {
  /** GET a JSON resource, optionally delayed for skeleton demo purposes. */
  async getJson<T>(url: string, options: HttpRequestOptions = {}): Promise<T> {
    const opts: RequestInit = {};
    if (options.signal) opts.signal = options.signal;
    const [response] = await Promise.all([
      fetch(url, opts),
      options.delayMs ? new Promise(r => setTimeout(r, options.delayMs)) : Promise.resolve(),
    ]);
    if (!response.ok) {
      throw new HttpError(response.status, response.statusText);
    }
    return response.json() as Promise<T>;
  }
}
