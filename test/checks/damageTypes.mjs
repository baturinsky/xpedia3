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

/**
 * STUN: `STR_DAMAGE_STUN` is also the stun summary page. Weapons whose
 * effective stun multiplier differs from the 0.25 engine default split into
 * `stunBoostItems` (above) and `stunReducedItems` (below) — the stun and smoke
 * types default to 1.0, incendiary to 0, a `damageTypes:` entry restates the
 * default, and `damageAlter`/`meleeAlter` `ToStun` overrides it per item.
 * The reducers split into `stunRecoveryItems`, `stunImmuneArmors` and
 * `stunRegenArmors`.
 */
const stunPack = await testPack({
  rul: [
    "damageTypes:",
    "  - type: STR_DAMAGE_LASER_BEAM",
    "    ToStun: 0.5",
    "items:",
    "  - type: STR_STUN_ROD",
    "    damageType: 6",
    "  - type: STR_SMOKE_GRENADE",
    "    damageType: 9",
    "  - type: STR_FLAME_THROWER",
    "    damageType: 2",
    "  - type: STR_GUN",
    "    damageType: 4",
    "  - type: STR_HE_ROUNDS",
    "    damageType: 3",
    "    damageAlter:",
    "      ToStun: 0.5",
    "  - type: STR_LAZY_ROUNDS",
    "    damageType: 3",
    "    damageAlter:",
    "      ToStun: 0.1",
    "  - type: STR_MAIL_ROUNDS",
    "    damageType: 3",
    "    damageAlter:",
    "      ToStun: 0.25",
    "  - type: STR_CLUB",
    "    damageType: 7",
    "    meleeAlter:",
    "      ToStun: 2",
    "  - type: STR_MEDIKIT",
    "    stunRecovery: 25",
    "  - type: STR_PLACEBO",
    "    stunRecovery: 0",
    "armors:",
    "  - type: STR_BONE_ARMOR",
    "    painImmune: true",
    "  - type: STR_CLOTH_ARMOR",
    "    painImmune: false",
    "    recovery:",
    "      stun:",
    "        flatOne: 4",
    "  - type: STR_JELLY_ARMOR",
    "    recovery:",
    "      stun:",
    "        flatHundred: 0.5",
    "",
  ].join("\n"),
});

const stunPage = stunPack.damageTypes?.STR_DAMAGE_STUN;
eq(
  stunPage?.stunBoostItems,
  {
    STR_CLUB: "200%",
    STR_SMOKE_GRENADE: "100%",
    STR_STUN_ROD: "100%",
    STR_GUN: "50%",
    STR_HE_ROUNDS: "50%",
  },
  "stunBoostItems: type defaults, a `damageTypes:` restatement and per-item overrides, highest first",
);
eq(
  stunPage?.stunReducedItems,
  { STR_FLAME_THROWER: "0%", STR_LAZY_ROUNDS: "10%" },
  "stunReducedItems: the incendiary default and a reduced explicit override, lowest first",
);
eq(
  stunPage?.stunRecoveryItems,
  { STR_MEDIKIT: "25" },
  "stunRecoveryItems: only a positive stunRecovery counts",
);
eq(stunPage?.stunImmuneArmors, ["STR_BONE_ARMOR"], "stunImmuneArmors: painImmune true only");
eq(
  stunPage?.stunRegenArmors,
  { STR_CLOTH_ARMOR: "4", STR_JELLY_ARMOR: "50" },
  "stunRegenArmors: flattened recovery.stun, flatOne and flatHundred",
);
eq(
  stunPage?.dealingItems?.includes("STR_STUN_ROD"),
  true,
  "the stun page keeps the DT 6 weapons under dealingItems too",
);

// No stun anywhere: no STUN page is forced into existence.
const dull = await testPack({ rul: "items:\n  - type: STR_GUN\n    damageType: 3\n" });
eq(
  dull.damageTypes?.STR_DAMAGE_STUN?.stunBoostItems ?? {},
  {},
  "a pack with no non-default stun has no boost list",
);

report();
