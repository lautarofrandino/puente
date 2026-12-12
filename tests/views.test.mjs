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

import { appRoute, areaAddress } from "../lib/views.ts";
const id = "00000000-0000-4000-8000-000000000001";
const root = new URL("https://puente.invalid");
test("memory selection is addressable, leaving removes it and Back can restore it", () => {
  const first = areaAddress(root, "memory", id);
  const other = areaAddress(first, "memory", id.slice(0, -1) + "2");
  assert.notEqual(other.href, first.href);
  assert.equal(appRoute(first).session, id);
  assert.equal(appRoute(areaAddress(other, "live")).session, null);
  assert.equal(appRoute(new URL("/memory?session=" + "-".repeat(36), root)).session, null);
  assert.equal(appRoute(new URL("/learn", root)).view, "live");
  assert.equal(root.search, "");
});
test("team invitation survives account settings and is removed from other areas", () => {
  const link = new URL("/build?room=" + id, root);
  const settings = areaAddress(link, "settings");
  assert.equal(appRoute(settings).view, "settings");
  assert.equal(areaAddress(settings, "build").searchParams.get("room"), id);
  for (const view of ["home", "live", "connect", "assistant", "memory"])
    assert.equal(areaAddress(settings, view).search, "");
});
test("private message and voice invites survive settings without reaching team URLs", () => {
  for (const mode of ["messages", "remote"]) {
    const url = new URL("/connect?connect=" + id + "&mode=" + mode, root);
    const settings = areaAddress(url, "settings");
    assert.deepEqual(appRoute(areaAddress(settings, "connect")), { view: "connect", mode, session: null });
    assert.equal(areaAddress(settings, "build").search, "");
    assert.equal(areaAddress(settings, "memory", id).search, "?session=" + id);
  }
});
