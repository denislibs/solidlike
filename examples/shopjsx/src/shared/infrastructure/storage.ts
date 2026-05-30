// Thin wrapper over localStorage with JSON serialization.
// Returns undefined if key missing or parse fails.

export class Storage {
  read<T>(key: string): T | undefined {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return undefined;
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }

  write<T>(key: string, value: T): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // quota exceeded — silently ignore
    }
  }

  remove(key: string): void {
    try { localStorage.removeItem(key); } catch {}
  }
}
