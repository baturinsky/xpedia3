/**
 * Interprets the script tags (`tags:` blocks) mods attach to items and armors,
 * into plain-language rows for a "Tags" subtable. Tags carry no display
 * metadata in the ruleset — only a name and an integer — and the engine never
 * reads them: every named tag is declared by the mod and consumed only by the
 * mod's own YAML scripts. So the meaning lives in pack convention, and this
 * interpreter knows the families the big mods use (XPiratez/XFiles convention:
 * `ITEM_RESIST_TYPE_<N>` coefficients gated on `ITEM_MINIMUM_RESIST_TYPE_<N>`,
 * `ARMOR_/ITEM_ENERGY_SHIELD_*` pools, per-turn regeneration tags, and the
 * vampirism `YTAG_DAMAGE_RETURNED_AS_*` family).
 *
 * Anything unrecognized falls through as a raw name/value pair, so a pack's
 * private flags still reach the page verbatim for anyone reading the scripts.
 * The damage-type suffix in `ITEM_RESIST_TYPE_<N>` is an index into the same
 * `damageTypes` list the engine's `ItemDamageType` enum uses (DT_NONE = 0 ..
 * DT_SMOKE = 9, DT_10 .. DT_19 = 10 .. 19), so the component resolves it with
 * the ordinary damage-type lookup.
 */

/** One interpreted tag family, as a `row-name` label plus a value cell. */
export interface TagRow {
  /** Stable row identity: the source tag name the row was built from. */
  key: string;
  /** Lang key for the label head, e.g. `xpediaTagsResist`. */
  labelKey: string;
  /** Damage-type index appended to the label, e.g. the `9` in `ITEM_RESIST_TYPE_9`. */
  dt?: number;
  /** Lang key for a stat noun appended to the label, e.g. "as HP". */
  statKey?: string;
  /** Damage-type index ending the label in "(vs …)", for damage-returned tags. */
  vsDt?: number;
  /** Lang key for the value, overriding the plain `valueText` (e.g. a named
   *  resistance slot such as Mask, Hat, Shawl). */
  valueKey?: string;
  /** Plain text for the value cell, e.g. `×65% above 1%` or `-2`. Used when
   *  `valueKey` is absent, and kept as the number fallback for named slots. */
  valueText: string;
  /** Anchor the value's "(details)" link points to, e.g. the damage-types
   *  category page explaining the resistance formula. */
  detailsHref?: string;
}

/** A tag the interpreter does not understand, shown verbatim. */
export interface TagRaw {
  name: string;
  value: number | string;
}

const num = (tags: Record<string, number | string>, name: string): number | null => {
  const v = tags[name];
  return typeof v === "number" ? v : null;
};

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

/** One item resistance in plain language: the coefficient multiplies the gap
 *  above the minimum, i.e. the script's `R_new = min + (R − min) × coeff/100`.
 *  The DAMAGE_TYPES page spells the formula out, see the row's details link. */
export const resistValueText = (coeff: number, min: number) => `×${coeff}% above ${min}%`;

/** One resist trinket: an item with at least one gated resistance, its slot
 *  (or none — a slotless item stacks with everything) and its resistances. */
export interface ResistTrinket {
  id: string;
  slot: number | null;
  resists: { dt: number; coeff: number; min: number }[];
}

/** Every resist trinket in the pack, A–Z by item id: the data for the
 *  damage-types page's by-type and by-slot tables. Same gate as the row
 *  interpreter: a coefficient only counts with a nonzero minimum. */
export function resistTrinkets(items: {
  [id: string]: { tags?: Record<string, number | string> } | undefined;
}): ResistTrinket[] {
  const out: ResistTrinket[] = [];
  for (const id of Object.keys(items).sort()) {
    const tags = items[id]?.tags;
    if (tags == null) continue;
    const resists: ResistTrinket["resists"] = [];
    for (let n = 0; n <= 19; n++) {
      const coeff = num(tags, `ITEM_RESIST_TYPE_${n}`);
      const min = num(tags, `ITEM_MINIMUM_RESIST_TYPE_${n}`);
      if (coeff != null && min != null && min !== 0) resists.push({ dt: n, coeff, min });
    }
    if (resists.length === 0) continue;
    const slot = num(tags, "ITEM_RESIST_SLOT_INDEX");
    out.push({ id, slot, resists });
  }
  return out;
}

/** Per-turn regeneration stats, as label keys. */
const perTurn: [string, string][] = [
  ["ITEM_STUN_PER_TURN", "xpediaTagsPerTurnStun"],
  ["ITEM_MORALE_PER_TURN", "xpediaTagsPerTurnMorale"],
  ["ITEM_ENERGY_PER_TURN", "xpediaTagsPerTurnEnergy"],
  ["ITEM_TIME_PER_TURN", "xpediaTagsPerTurnTime"],
  ["ITEM_HP_PER_TURN", "xpediaTagsPerTurnHp"],
  ["ITEM_MANA_PER_TURN", "xpediaTagsPerTurnMana"],
];

/** Vampirism stats: the `…_AS_<STAT>` family and its noun keys. */
const returned: [string, string][] = [
  ["HP", "xpediaTagsAsHp"],
  ["ENERGY", "xpediaTagsAsEnergy"],
  ["TIME", "xpediaTagsAsTime"],
  ["MORALE", "xpediaTagsAsMorale"],
  ["STUN", "xpediaTagsAsStun"],
];

export function interpretTags(tags: Record<string, number | string> | undefined): {
  rows: TagRow[];
  raw: TagRaw[];
} {
  const used = new Set<string>();
  const rows: TagRow[] = [];

  if (tags != null) {
    // Item resistances: the script gates each type on the minimum being
    // non-zero, so a coefficient without a minimum (or with a zero minimum)
    // does nothing and stays raw rather than reading like a real resistance.
    for (let n = 0; n <= 19; n++) {
      const coeff = num(tags, `ITEM_RESIST_TYPE_${n}`);
      const min = num(tags, `ITEM_MINIMUM_RESIST_TYPE_${n}`);
      if (coeff != null && min != null && min !== 0) {
        used.add(`ITEM_RESIST_TYPE_${n}`);
        used.add(`ITEM_MINIMUM_RESIST_TYPE_${n}`);
        rows.push({
          key: `ITEM_RESIST_TYPE_${n}`,
          labelKey: "xpediaTagsResist",
          dt: n,
          valueText: resistValueText(coeff, min),
          detailsHref: "##DAMAGE_TYPES",
        });
      }
    }

    // The dedup bucket: only the first resistance item per slot feeds the unit.
    // The slot index is meaningful only as its builtin name (Mask, Hat, …);
    // an index outside the known range stays a bare number.
    const slot = num(tags, "ITEM_RESIST_SLOT_INDEX");
    if (slot != null) {
      used.add("ITEM_RESIST_SLOT_INDEX");
      const named = slot >= 1 && slot <= 17;
      rows.push({
        key: "ITEM_RESIST_SLOT_INDEX",
        labelKey: "xpediaTagsResistSlot",
        ...(named ? { valueKey: `ITEM_RESIST_SLOT_INDEX_${slot}` } : {}),
        valueText: `${slot}`,
      });
    }

    // Energy shields (armor and item variants): a capacity pool that recharges
    // (or decays) every turn. Colour/type tags stay raw.
    for (const prefix of ["ARMOR_", "ITEM_"]) {
      const cap = num(tags, `${prefix}ENERGY_SHIELD_CAPACITY`);
      if (cap == null || cap === 0) continue;
      used.add(`${prefix}ENERGY_SHIELD_CAPACITY`);
      const perTurn = num(tags, `${prefix}ENERGY_SHIELD_PER_TURN`);
      if (perTurn != null) used.add(`${prefix}ENERGY_SHIELD_PER_TURN`);
      const priming = num(tags, `${prefix}ENERGY_SHIELD_NEEDS_PRIMING`);
      if (priming != null) used.add(`${prefix}ENERGY_SHIELD_NEEDS_PRIMING`);
      rows.push({
        key: `${prefix}ENERGY_SHIELD_CAPACITY`,
        labelKey: "xpediaTagsEnergyShield",
        valueText:
          `${cap}` +
          (perTurn ? ` (${signed(perTurn)} per turn)` : "") +
          (priming ? " (needs priming)" : ""),
      });
    }

    // Per-turn regeneration while carried.
    for (const [name, labelKey] of perTurn) {
      const v = num(tags, name);
      if (v == null) continue;
      used.add(name);
      rows.push({ key: name, labelKey, valueText: signed(v) });
    }

    // Vampirism: a share of damage dealt returns as a stat. The optional
    // resist-type tag says which damage type the return applies to; it rides
    // with the item (`AS_…`) or armor (`AS_…_BUFF`) variant.
    const takeReturned = (suffix: string, resistName: string) => {
      const resist = num(tags, resistName);
      let consumed = false;
      for (const [stat, statKey] of returned) {
        const v = num(tags, `YTAG_DAMAGE_RETURNED_AS_${stat}${suffix}`);
        if (v == null) continue;
        used.add(`YTAG_DAMAGE_RETURNED_AS_${stat}${suffix}`);
        consumed = true;
        rows.push({
          key: `YTAG_DAMAGE_RETURNED_AS_${stat}${suffix}`,
          labelKey: "xpediaTagsDamageReturned",
          statKey,
          vsDt: resist != null && resist !== 0 ? resist : undefined,
          valueText: `${v}%`,
        });
      }
      // A resist-type tag only means something to a return that uses it.
      if (consumed && resist != null) used.add(resistName);
    };
    takeReturned("", "YTAG_DAMAGE_RETURNED_RESIST_TYPE");
    takeReturned("_BUFF", "YTAG_DAMAGE_RETURNED_RESIST_TYPE_ARMOR");

    // One-tag families.
    const oneTag = (name: string, labelKey: string, text: (v: number) => string) => {
      const v = num(tags, name);
      if (v == null) return;
      used.add(name);
      rows.push({ key: name, labelKey, valueText: text(v) });
    };
    oneTag("HANDCUFF_PROTECTION", "xpediaTagsHandcuff", (v) => `${v}%`);
    oneTag("FTAG_FLASHBANG_RESISTANCE", "xpediaTagsFlashbang", (v) => `${v}%`);
    oneTag("STEALTH_CHANCE", "xpediaTagsStealth", (v) => `${v}%`);
    oneTag("ACCURACY_BONUS_AMMO", "xpediaTagsAccuracyAmmo", (v) => `${v}%`);
    oneTag("ARMOR_IS_MECHANICAL", "xpediaTagsMechanical", () => "");

    // Repair kits: the flag plus the power it restores.
    const kit = num(tags, "ITEM_REPAIR_KIT");
    if (kit != null) {
      used.add("ITEM_REPAIR_KIT");
      const power = num(tags, "ITEM_REPAIR_KIT_POWER");
      if (power != null) used.add("ITEM_REPAIR_KIT_POWER");
      rows.push({
        key: "ITEM_REPAIR_KIT",
        labelKey: "xpediaTagsRepairKit",
        valueText: power != null ? `${power}%` : "",
      });
    }
  }

  const raw: TagRaw[] =
    tags == null
      ? []
      : Object.entries(tags)
          .filter(([name]) => !used.has(name))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([name, value]) => ({ name, value }));

  return { rows, raw };
}

/** The items that share an item's `ITEM_RESIST_SLOT_INDEX` dedup bucket:
 *  the "Other items with this resistance slot" row on the item's Tags
 *  subtable. The page's own item is excluded; the result is A–Z by uid, and
 *  the caller re-sorts by translated label for display. */
export function resistSlotPeers(
  items: { [id: string]: { tags?: Record<string, number | string> } | undefined },
  slot: number,
  currentId: string,
): string[] {
  return Object.keys(items)
    .filter((id) => id !== currentId && items[id]?.tags?.ITEM_RESIST_SLOT_INDEX === slot)
    .sort();
}
