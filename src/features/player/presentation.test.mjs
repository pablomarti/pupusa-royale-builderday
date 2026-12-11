import { strict as assert } from "node:assert";
import { test } from "node:test";
import { money, secondsUntil, canAcceptSnapshot } from "./presentation.ts";

test("deadline display follows server time, rounds up and never becomes negative", () => {
  const deadline = "2030-01-01T12:00:15.000Z";
  const end = Date.parse(deadline);
  assert.equal(secondsUntil(deadline, end - 1001), 2);
  assert.equal(secondsUntil(deadline, end - 1), 1);
  assert.equal(secondsUntil(deadline, end), 0);
  assert.equal(secondsUntil(deadline, end + 999999), 0);
  assert.equal(secondsUntil(null, end), null);
  assert.equal(secondsUntil("invalid", end), null);
});

test("late snapshots cannot overwrite a newer room version or a replayed run", () => {
  assert.equal(canAcceptSnapshot("old-run", 40, "old-run", 39), false);
  assert.equal(canAcceptSnapshot("new-run", 41, "old-run", 999), false);
  assert.equal(canAcceptSnapshot("new-run", 41, "new-run", 41), true);
  assert.equal(canAcceptSnapshot("new-run", 41, "new-run", 42), true);
  assert.equal(canAcceptSnapshot(null, null, "first-run", 1), true);
});

test("currency preserves cent precision and Spanish dollar display", () => {
  assert.match(money(666), /6[.,]66/);
  assert.match(money(0), /0[.,]00/);
  assert.match(money(1332), /13[.,]32/);
});
