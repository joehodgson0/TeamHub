import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SQUAD_NUMBER_MAX,
  DEFAULT_SQUAD_NUMBER_MIN,
  listAvailableSquadNumbers,
} from "./squad-number-rules.ts";

test("available numbers default to 1-99 and omit taken values", () => {
  const available = listAvailableSquadNumbers({
    min: DEFAULT_SQUAD_NUMBER_MIN,
    max: DEFAULT_SQUAD_NUMBER_MAX,
    takenNumbers: [1, 7, 99],
  });

  assert.equal(available[0], 2);
  assert.equal(available.includes(1), false);
  assert.equal(available.includes(7), false);
  assert.equal(available.includes(8), true);
  assert.equal(available.includes(99), false);
  assert.equal(available.length, 96);
});

test("a custom club range only lists numbers inside that range", () => {
  const available = listAvailableSquadNumbers({
    min: 10,
    max: 12,
    takenNumbers: [11],
  });
  assert.deepEqual(available, [10, 12]);
});
