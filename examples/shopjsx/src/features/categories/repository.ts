import { derived, inject, resource } from "@flint/core";
import type { Category } from "~/features/categories/domain.js";
import { HttpService } from "~/shared/infrastructure/http.service.js";

export class CategoryRepository {
  #http = inject(HttpService);

  #res = resource<Category[]>(
    (signal) => this.#http.getJson<Category[]>("/api/categories", { signal }),
    { initialValue: [] },
  );

  isLoading = this.#res.loading;
  isReady = derived(
    () => !this.#res.loading.value && this.#res.error.value === null,
  );
  error = derived<string | null>(() => {
    const e = this.#res.error.value;
    if (!e) return null;
    return e instanceof Error ? e.message : String(e);
  });

  list(): Category[] {
    return this.#res.data.value ?? [];
  }
  bySlug(slug: string): Category | undefined {
    return this.list().find((c) => c.slug === slug);
  }
  byId(id: string): Category | undefined {
    return this.list().find((c) => c.id === id);
  }

  /** Manual retry (e.g. after a network error). */
  load(): void {
    this.#res.refetch();
  }
}
