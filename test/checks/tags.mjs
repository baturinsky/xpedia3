/**
 * The script-tag interpreter: known tag families become rows in plain language
 * and everything else falls through verbatim. Covers the families the big
 * mods use — item resistances gated on a minimum, the resistance-slot bucket,
 * armor/item energy shields, per-turn regeneration, vampirism — plus the raw
 * fallback for private flags.
 */

import {
  interpretTags,
  resistSlotPeers,
  resistTrinkets,
  resistValueText,
} from "../.gen/taginterpretation.mjs";
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";

await ensureBuilt();

const run = (tags) => interpretTags(tags);

// The XPiratez gas mask: one resistance type and its slot, fully interpreted.
{
  const { rows, raw } = run({
    ITEM_RESIST_SLOT_INDEX: 1,
    ITEM_RESIST_TYPE_9: 30,
    ITEM_MINIMUM_RESIST_TYPE_9: 50,
  });
  eq(rows.length, 2, "gas mask yields two rows");
  eq(
    rows[0],
    {
      key: "ITEM_RESIST_TYPE_9",
      labelKey: "xpediaTagsResist",
      dt: 9,
      valueText: "×30% above 50%",
      detailsHref: "##DAMAGE_TYPES",
    },
    "the smoke resistance, minimally gated",
  );
  eq(
    rows[1],
    {
      key: "ITEM_RESIST_SLOT_INDEX",
      labelKey: "xpediaTagsResistSlot",
      valueKey: "ITEM_RESIST_SLOT_INDEX_1",
      valueText: "1",
    },
    "then the slot bucket, named rather than numbered",
  );
  eq(raw.length, 0, "nothing left raw");
}

// The shawl (STR_SHAWL): slot 3 names the Shawl, like every known slot.
{
  const { rows } = run({ ITEM_RESIST_SLOT_INDEX: 3 });
  eq(
    rows,
    [
      {
        key: "ITEM_RESIST_SLOT_INDEX",
        labelKey: "xpediaTagsResistSlot",
        valueKey: "ITEM_RESIST_SLOT_INDEX_3",
        valueText: "3",
      },
    ],
    "slot 3 is the Shawl",
  );
}

// An index outside the known slots has no name and stays a bare number.
{
  const { rows } = run({ ITEM_RESIST_SLOT_INDEX: 99 });
  eq(
    rows,
    [{ key: "ITEM_RESIST_SLOT_INDEX", labelKey: "xpediaTagsResistSlot", valueText: "99" }],
    "an unknown slot number falls back to the number",
  );
}

// Other items with the same slot, A–Z, self excluded.
{
  const items = {
    STR_A: { tags: { ITEM_RESIST_SLOT_INDEX: 3 } },
    STR_SHAWL: { tags: { ITEM_RESIST_SLOT_INDEX: 3 } },
    STR_J: { tags: { ITEM_RESIST_SLOT_INDEX: 3 } },
    STR_B: { tags: { ITEM_RESIST_SLOT_INDEX: 3 } },
    STR_OTHER_SLOT: { tags: { ITEM_RESIST_SLOT_INDEX: 4 } },
    STR_NO_TAGS: {},
  };
  eq(
    resistSlotPeers(items, 3, "STR_SHAWL"),
    ["STR_A", "STR_B", "STR_J"],
    "slot peers exclude self, other slots and tagless items, in A–Z order",
  );
  eq(resistSlotPeers(items, 4, "STR_OTHER_SLOT"), [], "a lone slot member has no peers");
}

// The damage-types page's data: every gated resist item A–Z, slot attached,
// ungated coefficients excluded.
{
  const items = {
    STR_B: {
      tags: { ITEM_RESIST_SLOT_INDEX: 1, ITEM_RESIST_TYPE_9: 30, ITEM_MINIMUM_RESIST_TYPE_9: 50 },
    },
    STR_A: { tags: { ITEM_RESIST_TYPE_2: 70, ITEM_MINIMUM_RESIST_TYPE_2: 30 } },
    STR_BROKEN: { tags: { ITEM_RESIST_TYPE_9: 30, ITEM_MINIMUM_RESIST_TYPE_9: 0 } },
    STR_NOTHING: {},
  };
  eq(
    resistTrinkets(items),
    [
      { id: "STR_A", slot: null, resists: [{ dt: 2, coeff: 70, min: 30 }] },
      { id: "STR_B", slot: 1, resists: [{ dt: 9, coeff: 30, min: 50 }] },
    ],
    "trinkets are A–Z, slotless included, ungated excluded",
  );
  eq(resistValueText(65, 1), "×65% above 1%", "the row's plain-language form");
}

// A coefficient without a nonzero minimum does nothing in the script, so it
// stays raw instead of reading like a real resistance.
{
  const { rows, raw } = run({
    ITEM_RESIST_TYPE_2: 120,
    ITEM_MINIMUM_RESIST_TYPE_2: 0,
    ITEM_RESIST_TYPE_3: 90,
  });
  eq(rows.length, 0, "no interpreted rows without a nonzero minimum");
  eq(
    raw.map((t) => t.name),
    ["ITEM_MINIMUM_RESIST_TYPE_2", "ITEM_RESIST_TYPE_2", "ITEM_RESIST_TYPE_3"],
    "all three fall through, sorted by name",
  );
}

// The Luxury Fur: ×100% is the no-op multiplier, so values below it are
// stronger (less damage taken) and above it are worse. The row prints the
// multiplier and the floor it pulls toward, not a signed change.
{
  const { rows } = run({
    ITEM_RESIST_TYPE_18: 70,
    ITEM_MINIMUM_RESIST_TYPE_18: 30,
    ITEM_RESIST_TYPE_2: 120,
    ITEM_MINIMUM_RESIST_TYPE_2: 1,
  });
  eq(
    rows.map((r) => r.valueText),
    ["×120% above 1%", "×70% above 30%"],
    "burn worsens, cold improves",
  );
  eq(
    rows.map((r) => r.detailsHref),
    ["##DAMAGE_TYPES", "##DAMAGE_TYPES"],
    "every resist row links out to the damage-types page",
  );
}

// Armor energy shield: capacity plus recharge, priming suffix, and a zero
// capacity stays raw rather than reading as a shield.
{
  const { rows, raw } = run({
    ARMOR_ENERGY_SHIELD_CAPACITY: 750,
    ARMOR_ENERGY_SHIELD_PER_TURN: 75,
    ARMOR_ENERGY_SHIELD_FLASH_COLOR: 13,
    ITEM_ENERGY_SHIELD_CAPACITY: 133,
    ITEM_ENERGY_SHIELD_PER_TURN: 0,
    ITEM_ENERGY_SHIELD_NEEDS_PRIMING: 1,
  });
  eq(
    rows[0],
    {
      key: "ARMOR_ENERGY_SHIELD_CAPACITY",
      labelKey: "xpediaTagsEnergyShield",
      valueText: "750 (+75 per turn)",
    },
    "armor shield recharges",
  );
  eq(rows[1].valueText, "133 (needs priming)", "item shield starts empty, no recharge row");
  eq(raw, [{ name: "ARMOR_ENERGY_SHIELD_FLASH_COLOR", value: 13 }], "the colour tag stays raw");

  eq(run({ ARMOR_ENERGY_SHIELD_CAPACITY: 0 }).rows.length, 0, "zero capacity is not a shield");
  eq(run({ ARMOR_ENERGY_SHIELD_CAPACITY: 0 }).raw.length, 1, "and stays raw");
}

// Per-turn regeneration keeps its sign.
{
  const { rows } = run({
    ITEM_MORALE_PER_TURN: -6,
    ITEM_TIME_PER_TURN: 1,
    ITEM_ENERGY_PER_TURN: -2,
  });
  eq(
    rows.map((r) => [r.labelKey, r.valueText]),
    [
      ["xpediaTagsPerTurnMorale", "-6"],
      ["xpediaTagsPerTurnEnergy", "-2"],
      ["xpediaTagsPerTurnTime", "+1"],
    ],
    "degeneration stays negative, gains stay positive, in family order",
  );
}

// Vampirism: item and armor variants, each with its own resist-type tag.
{
  const { rows, raw } = run({
    YTAG_DAMAGE_RETURNED_AS_HP: 50,
    YTAG_DAMAGE_RETURNED_RESIST_TYPE: 11,
    YTAG_DAMAGE_RETURNED_AS_ENERGY_BUFF: 25,
    YTAG_DAMAGE_RETURNED_RESIST_TYPE_ARMOR: 14,
    YTAG_DAMAGE_RETURNED_AS_STUN: -5,
  });
  eq(
    rows[0],
    {
      key: "YTAG_DAMAGE_RETURNED_AS_HP",
      labelKey: "xpediaTagsDamageReturned",
      statKey: "xpediaTagsAsHp",
      vsDt: 11,
      valueText: "50%",
    },
    "item return names its damage type",
  );
  eq(
    rows[1],
    {
      key: "YTAG_DAMAGE_RETURNED_AS_STUN",
      labelKey: "xpediaTagsDamageReturned",
      statKey: "xpediaTagsAsStun",
      vsDt: 11,
      valueText: "-5%",
    },
    "the item resist type governs all of its returns",
  );
  eq(
    rows[2],
    {
      key: "YTAG_DAMAGE_RETURNED_AS_ENERGY_BUFF",
      labelKey: "xpediaTagsDamageReturned",
      statKey: "xpediaTagsAsEnergy",
      vsDt: 14,
      valueText: "25%",
    },
    "the armor buff uses the armor resist type",
  );
  eq(raw.length, 0, "both resist tags ride along with their rows");

  // A resist tag with no return using it is meaningless alone.
  eq(
    run({ YTAG_DAMAGE_RETURNED_RESIST_TYPE: 11 }).raw.length,
    1,
    "a lone resist-type tag stays raw",
  );
}

// One-tag families.
{
  const { rows, raw } = run({
    HANDCUFF_PROTECTION: 100,
    FTAG_FLASHBANG_RESISTANCE: 30,
    STEALTH_CHANCE: 60,
    ACCURACY_BONUS_AMMO: -15,
    ARMOR_IS_MECHANICAL: 1,
    ITEM_REPAIR_KIT: 1,
    ITEM_REPAIR_KIT_POWER: 10,
    ITEM_EYE_TRAP_FLAG: 1,
    CORPSE_SWITCH_RESOURCES_MOD: "piratez",
  });
  const byKey = Object.fromEntries(rows.map((r) => [r.labelKey, r.valueText]));
  eq(byKey.xpediaTagsHandcuff, "100%", "handcuff protection");
  eq(byKey.xpediaTagsFlashbang, "30%", "flashbang resistance");
  eq(byKey.xpediaTagsStealth, "60%", "stealth chance");
  eq(byKey.xpediaTagsAccuracyAmmo, "-15%", "accuracy modifier keeps its sign");
  eq(byKey.xpediaTagsMechanical, "", "mechanical is a flag");
  eq(byKey.xpediaTagsRepairKit, "10%", "repair kit shows the power, not the flag");
  eq(
    raw.map((t) => [t.name, t.value]),
    [
      ["CORPSE_SWITCH_RESOURCES_MOD", "piratez"],
      ["ITEM_EYE_TRAP_FLAG", 1],
    ],
    "private flags (including the one string tag) fall through verbatim",
  );
}

// No tags at all produces no subtable.
eq(run(undefined), { rows: [], raw: [] }, "absent tags");
eq(run({}), { rows: [], raw: [] }, "empty tags");

report();
