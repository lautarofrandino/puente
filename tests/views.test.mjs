import { test } from "node:test";
import assert from "node:assert/strict";
import { viewFromPath, viewPaths } from "../lib/views.ts";

test("all product modules have stable direct entry paths", () => {
  for (const [view, path] of Object.entries(viewPaths)) {
    assert.equal(viewFromPath(path), view);
    if (path !== "/") assert.equal(viewFromPath(path + "/"), view);
  }
  assert.equal(viewFromPath("/unknown"), undefined);
});
