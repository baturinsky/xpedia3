/**
 * A damage type's page lists what deals it and what resists it: `dealingItems`
 * (the old `items` row, renamed so it no longer reads like "all items") and
 * `resistItems` — the gear granting resistance through the `ITEM_RESIST_TYPE_<n>`
 * tag script, gated on the same nonzero minimum the Tags subtable interprets.
 * Armors are deliberate: every armor resists every type a little, so listing
 * them would bury the gear that matters.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";
import { testPack } from "../helpers/packs.mjs";

await ensureBuilt();

const pack = await testPack({
  rul: [
    "items:",
    "  - type: STR_GUN",
    "    damageType: 4",
    "  - type: STR_MASK",
    "    tags:",
    "      ITEM_RESIST_TYPE_9: 30",
    "      ITEM_MINIMUM_RESIST_TYPE_9: 50",
    "  - type: STR_BROKEN",
    "    tags:",
    "      ITEM_RESIST_TYPE_9: 30",
    "      ITEM_MINIMUM_RESIST_TYPE_9: 0",
    "",
  ].join("\n"),
});

eq(
  pack.damageTypes?.STR_DAMAGE_LASER_BEAM?.dealingItems,
  ["STR_GUN"],
  "the weapon is listed under dealingItems",
);
eq(
  pack.damageTypes?.STR_DAMAGE_LASER_BEAM?.items,
  undefined,
  "the old `items` field is gone, so its row label cannot mislead",
);
eq(
  pack.damageTypes?.STR_DAMAGE_SMOKE?.resistItems,
  { STR_MASK: "-70%, min 50%" },
  "the gated gear is listed under resistItems, with its signed change and minimum",
);
eq(
  pack.damageTypes?.STR_DAMAGE_SMOKE?.dealingItems ?? [],
  [],
  "the mask deals no damage and is not listed as dealing it",
);

// A pack with no resist gear has no such row content, not an error.
const plain = await testPack({ rul: "items:\n  - type: STR_GUN\n    damageType: 4\n" });
eq(
  plain.damageTypes?.STR_DAMAGE_LASER_BEAM?.resistItems ?? {},
  {},
  "no resist gear, no resistItems",
);

report();
