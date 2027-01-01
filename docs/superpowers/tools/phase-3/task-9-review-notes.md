Named checks:
- The "within 2 s" assertions really prove a broadcast (an expect timeout under the 5 s poll), and nothing in the specs makes them pass by reloading or polling by hand.
- No spec asserts on global counts or depends on the other Playwright project's parties; every player is its own browser context.
- No server timing was shortened, and no test-only switch was added to the product or the SQL to make the specs pass.
- Every product fix the report lists is at the root, is pinned by a unit or server test, and leaves the Phase 2 migrations (20270101*.sql) untouched.
- No `test.fixme`, `test.skip` or loosened assertion hides a product defect without a matching concern in the report.
- The README's Phase 3 section matches the product: page addresses, button labels and mode names exist as written; the live checklist has the four items from the brief; wording is original and NZ English.
