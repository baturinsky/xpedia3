/**
 * Section-table row keys: a row is named after its entry, but attacks of one
 * item all answer with the item's uid. Duplicate React keys leave the old
 * order on screen after a re-sort — the arrow moves, the rows do not — so a
 * repeated id gets a `#n` suffix and every row is movable.
 */

import { uniqueRowKeys } from "../.gen/rowkeys.mjs";
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";

await ensureBuilt();

eq(uniqueRowKeys([]), [], "no rows, no keys");
eq(uniqueRowKeys(["A", "B", "C"]), ["A", "B", "C"], "distinct ids pass through");
eq(
  uniqueRowKeys(["ITEM", "ITEM", "OTHER", "ITEM"]),
  ["ITEM", "ITEM#1", "OTHER", "ITEM#2"],
  "a shared id keeps the plain key first and suffixes the rest, in order",
);
eq(
  uniqueRowKeys(["A#1", "A", "A"]),
  ["A#1", "A", "A#2"],
  "a generated suffix that lands on a literal id climbs to the next free key",
);

report();
