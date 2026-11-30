/**
 * Morale: `stats.morale` is the morale summary page. It gathers everything
 * that gives or takes morale: armor and soldier-bonus `recovery.morale`,
 * `fearImmune` armors, painkiller items (`moraleRecovery`), weapons whose
 * effective `ToMorale` differs from the 0.0 engine default, and the morale
 * script tags. Stat-name links redirect: `stun` lands on the stun damage
 * page (`STR_DAMAGE_STUN`) and `energy` on the stamina page. The engine's
 * current-value scalings (`moraleCurrent`, `energyCurrent`, ...) fold into
 * the same pages, so morale-scaling weapons sit on the morale summary
 * rather than a thin `moraleCurrent` page of their own.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";
import { testPack } from "../helpers/packs.mjs";

await ensureBuilt();

const moralePack = await testPack({
  rul: [
    "damageTypes:",
    "  - type: STR_DAMAGE_LASER_BEAM",
    "    ToMorale: 2.0",
    "items:",
    "  - type: STR_PANIC_WHISTLE",
    "    damageType: 4",
    "  - type: STR_SCREAM_ROUNDS",
    "    damageType: 3",
    "    damageAlter:",
    "      ToMorale: 5.0",
    "  - type: STR_BATTLE_BELL",
    "    damageType: 6",
    "    damageAlter:",
    "      ToMorale: -1.0",
    "  - type: STR_GUN",
    "    damageType: 3",
    "  - type: STR_PAIN_PILLS",
    "    moraleRecovery: 25",
    "  - type: STR_PLACEBO",
    "    moraleRecovery: 0",
    "  - type: STR_CHOCOLATE",
    "    tags:",
    "      ITEM_MORALE_PER_TURN: 3",
    "      YTAG_DAMAGE_RETURNED_AS_MORALE: 20",
    "armors:",
    "  - type: STR_GIANT_ARMOR",
    "    fearImmune: true",
    "  - type: STR_TIRED_ARMOR",
    "    fearImmune: false",
    "    recovery:",
    "      morale:",
    "        flatOne: 4",
    "  - type: STR_JELLY_ARMOR",
    "    recovery:",
    "      morale:",
    "        flatHundred: 0.5",
    "soldierBonuses:",
    "  - name: STR_MEDAL_BRAVE_1",
    "    recovery:",
    "      morale:",
    "        flatOne: 2",
    "",
  ].join("\n"),
});

const moralePage = moralePack.stats?.morale;
eq(
  moralePage?.moraleRegenArmors,
  { STR_TIRED_ARMOR: "4", STR_JELLY_ARMOR: "50" },
  "moraleRegenArmors: flattened recovery.morale, flatOne and flatHundred",
);
eq(moralePage?.fearImmuneArmors, ["STR_GIANT_ARMOR"], "fearImmuneArmors: fearImmune true only");
eq(
  moralePage?.moraleRecoveryBonuses,
  { STR_MEDAL_BRAVE_1: "2" },
  "moraleRecoveryBonuses: the bonus stage's recovery.morale",
);
eq(
  moralePage?.moraleRecoveryItems,
  { STR_PAIN_PILLS: "25" },
  "moraleRecoveryItems: only a nonzero moraleRecovery counts",
);
eq(
  moralePage?.moraleDamageItems,
  { STR_SCREAM_ROUNDS: "500%", STR_PANIC_WHISTLE: "200%" },
  "moraleDamageItems: a damageTypes ToMorale and a per-item override, highest first",
);
eq(
  moralePage?.moraleReducedItems,
  { STR_BATTLE_BELL: "-100%" },
  "moraleReducedItems: a negative ToMorale restores morale on a hit",
);
eq(
  moralePage?.moralePerTurnItems,
  { STR_CHOCOLATE: "+3" },
  "moralePerTurnItems: ITEM_MORALE_PER_TURN, signed",
);
eq(
  moralePage?.moraleReturnedItems,
  { STR_CHOCOLATE: "20%" },
  "moraleReturnedItems: YTAG_DAMAGE_RETURNED_AS_MORALE",
);

// The morale page exists even for a pack with no morale data at all.
const tiny = await testPack({ rul: "items:\n  - type: STR_GUN\n    damageType: 3\n" });
eq(moralePack.stats?.morale != null, true, "the morale page is created for any pack");
eq(moralePack.article("morale") != null, true, "the morale page is an article");

// Stat-name links: `stun` to the stun damage page, `energy` to stamina.
eq(moralePack.redirect["stun"], "STR_DAMAGE_STUN", "stun redirects to the stun damage page");
eq(
  moralePack.redirect["STR_STUN"],
  "STR_DAMAGE_STUN",
  "STR_STUN redirects to the stun damage page",
);
eq(
  moralePack.article("stun")?.id,
  "STR_DAMAGE_STUN",
  "going to `stun` lands on the stun damage page",
);

// `energy` needs a stamina page to point at.
const staminaPack = await testPack({
  rul: [
    "items:",
    "  - type: STR_DREAMCRUSHER",
    "    damageType: 15",
    "    damageBonus:",
    "      stamina: 0.1",
    "",
  ].join("\n"),
});
eq(staminaPack.redirect["energy"], "stamina", "energy redirects to the stamina page");
eq(staminaPack.redirect["STR_ENERGY"], "stamina", "STR_ENERGY redirects to the stamina page");
eq(staminaPack.article("energy")?.id, "stamina", "going to `energy` lands on the stamina article");
eq(
  staminaPack.article("stamina")?.id,
  "stamina",
  "the stamina article exists through weapon scaling",
);
eq(tiny.redirect["energy"], undefined, "energy is not redirected when there is no stamina page");
eq(tiny.redirect["stun"], undefined, "stun is not redirected when there is no stun damage page");

// Current-value scalings fold into the base-name pages.
const scalingPack = await testPack({
  rul: [
    "items:",
    "  - type: STR_SEDUCTION",
    "    damageType: 0",
    "    damageBonus:",
    "      moraleCurrent: -1.0",
    "  - type: STR_NERVE_ZAPPER",
    "    damageType: 6",
    "    damageBonus:",
    "      stunCurrent: 0.5",
    "  - type: STR_TIRED_CLUB",
    "    damageType: 3",
    "    damageBonus:",
    "      energyCurrent: 0.2",
    "  - type: STR_TU_SCALED",
    "    damageType: 3",
    "    damageBonus:",
    "      tuCurrent: 0.5",
    "  - type: STR_PRESSURE_CLUB",
    "    damageType: 3",
    "    damageBonus:",
    "      tu: 0.4",
    "  - type: STR_FLESH_FLAYER",
    "    damageType: 3",
    "    damageBonus:",
    "      healthCurrent: 0.3",
    "  - type: STR_MINDSPIKE",
    "    damageType: 3",
    "    damageBonus:",
    "      manaCurrent: 2.0",
    "",
  ].join("\n"),
});
eq(
  scalingPack.stats?.morale?.weaponDamage,
  ["STR_SEDUCTION"],
  "moraleCurrent damageBonus lands on the morale page",
);
eq(scalingPack.stats?.moraleCurrent, undefined, "the standalone moraleCurrent page is gone");
eq(scalingPack.redirect["moraleCurrent"], "morale", "moraleCurrent redirects to the morale page");
eq(
  scalingPack.article("moraleCurrent")?.id,
  "morale",
  "going to `moraleCurrent` lands on the morale article",
);
eq(
  scalingPack.stats?.stamina?.weaponDamage,
  ["STR_TIRED_CLUB"],
  "energyCurrent damageBonus lands on the stamina page",
);
eq(scalingPack.stats?.energyCurrent, undefined, "the standalone energyCurrent page is gone");
eq(scalingPack.redirect["energyCurrent"], "stamina", "energyCurrent redirects to the stamina page");
eq(
  scalingPack.damageTypes?.STR_DAMAGE_STUN?.weaponDamage,
  ["STR_NERVE_ZAPPER"],
  "stunCurrent damageBonus lands on the stun damage page",
);
eq(scalingPack.stats?.stunCurrent, undefined, "the standalone stunCurrent page is gone");
eq(
  scalingPack.redirect["stunCurrent"],
  "STR_DAMAGE_STUN",
  "stunCurrent redirects to the stun damage page",
);
eq(
  scalingPack.article("stunCurrent")?.id,
  "STR_DAMAGE_STUN",
  "going to `stunCurrent` lands on the stun damage article",
);
eq(
  scalingPack.stats?.tu?.weaponDamage,
  ["STR_PRESSURE_CLUB", "STR_TU_SCALED"],
  "tuCurrent damageBonus folds into the TU page beside tu scalings",
);
eq(scalingPack.stats?.tuCurrent, undefined, "the standalone tuCurrent page is gone");
eq(scalingPack.redirect["tuCurrent"], "tu", "tuCurrent redirects to the TU page");
eq(scalingPack.article("tuCurrent")?.id, "tu", "going to `tuCurrent` lands on the TU article");
eq(
  scalingPack.stats?.health?.weaponDamage,
  ["STR_FLESH_FLAYER"],
  "healthCurrent damageBonus creates and lands on the health page",
);
eq(scalingPack.stats?.healthCurrent, undefined, "the standalone healthCurrent page is gone");
eq(scalingPack.redirect["healthCurrent"], "health", "healthCurrent redirects to the health page");
eq(
  scalingPack.stats?.mana?.weaponDamage,
  ["STR_MINDSPIKE"],
  "manaCurrent damageBonus creates and lands on the freshness page",
);
eq(scalingPack.stats?.manaCurrent, undefined, "the standalone manaCurrent page is gone");
eq(scalingPack.redirect["manaCurrent"], "mana", "manaCurrent redirects to the freshness page");

report();
