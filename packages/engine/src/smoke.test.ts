import { expect, test } from "vitest";

// Proves the test runner picks up engine tests; remove once real tests exist.
test("vitest runs engine tests", () => {
  expect(1 + 1).toBe(2);
});
