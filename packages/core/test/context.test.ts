// All context-API tests are obsolete: T3 removed Component.useContext/provide
// in favor of hierarchical inject(). The whole context.ts module — and this
// test file — are deleted in T6. Keeping a skipped placeholder so this run
// remains a no-op without compile errors.

import { describe, it } from 'vitest';

describe.skip('context (removed in T6)', () => {
  it('replaced by inject() / @Component({ providers })', () => {
    // intentionally blank
  });
});
