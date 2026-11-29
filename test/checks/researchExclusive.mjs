/**
 * Exclusive (permanently blockable) research paths: a topic listed in
 * another topic's `disables` can be blocked for good. For each such topic the
 * pedia lists what strictly needs it and what needs it only as one side of a
 * choice — and both directions are stamped on the dependents themselves.
 * (See `src/rul/researchExclusive.ts`: strict means unreachable without it on
 * any road — dependencies and `requires` as AND, shortcuts and grants as OR —
 * and alternatives are the one-of groups, e.g. X-Piratez's Codex pairs.)
 */
import { eq, report } from "../helpers/check.mjs";
import { testPack } from "../helpers/packs.mjs";

const rul = (t) => testPack({ rul: t });

/** A strict chain behind a blocked topic, plus the disabledBy backlink. */
{
  const pack = await rul(
    [
      "research:",
      "  - name: STR_EX_BLK",
      "  - name: STR_EX_OTHER",
      "    disables: [STR_EX_BLK]",
      "  - name: STR_EX_MID",
      "    dependencies: [STR_EX_BLK]",
      "  - name: STR_EX_TOP",
      "    dependencies: [STR_EX_MID]",
    ].join("\n"),
  );
  eq(
    [...(pack.research.STR_EX_BLK.strictDependents ?? [])].sort(),
    ["STR_EX_MID", "STR_EX_TOP"],
    "blocked topic strictly gates its whole chain",
  );
  eq(
    [...(pack.research.STR_EX_TOP.strictlyRequiresBlocked ?? [])].sort(),
    ["STR_EX_BLK"],
    "the chain top backlinks strictly to the blocked topic",
  );
  eq(
    [...(pack.research.STR_EX_BLK.disabledBy ?? [])].sort(),
    ["STR_EX_OTHER"],
    "blocked topic names who blocks it",
  );
  eq(
    pack.research.STR_EX_OTHER.strictDependents,
    undefined,
    "an unblocked disabler gets no strict row (only blocked topics do)",
  );
}

/**
 * Totally invented Codex pair: PAIR lists both partners in dependencies but
 * is unlocked by either one alone, so it needs GOLD or GREEN — and a topic
 * depending on PAIR inherits the group. QUEEN needs one partner outright.
 */
{
  const pack = await rul(
    [
      "research:",
      "  - name: STR_EX_GOLD",
      "    disables: [STR_EX_GREEN]",
      "    unlocks: [STR_EX_PAIR]",
      "  - name: STR_EX_GREEN",
      "    disables: [STR_EX_GOLD]",
      "    unlocks: [STR_EX_PAIR]",
      "  - name: STR_EX_PAIR",
      "    dependencies: [STR_EX_GOLD, STR_EX_GREEN]",
      "  - name: STR_EX_DOWN",
      "    dependencies: [STR_EX_PAIR]",
      "  - name: STR_EX_QUEEN",
      "    dependencies: [STR_EX_GOLD]",
    ].join("\n"),
  );
  const pairAlt = (pack.research.STR_EX_GOLD.alternativeDependents ?? []).find(
    (e) => e.topic === "STR_EX_PAIR",
  );
  eq(
    pairAlt ? [...pairAlt.with].sort() : undefined,
    ["STR_EX_GOLD", "STR_EX_GREEN"],
    "the pair appears on each partner with its one-of group",
  );
  eq(
    (pack.research.STR_EX_GOLD.strictDependents ?? []).includes("STR_EX_PAIR"),
    false,
    "the pair is not strict on either partner",
  );
  eq(
    (pack.research.STR_EX_GOLD.strictDependents ?? []).includes("STR_EX_QUEEN"),
    true,
    "the queen strictly needs its partner",
  );
  const downAlt = (pack.research.STR_EX_GREEN.alternativeDependents ?? []).find(
    (e) => e.topic === "STR_EX_DOWN",
  );
  eq(
    downAlt ? [...downAlt.with].sort() : undefined,
    ["STR_EX_GOLD", "STR_EX_GREEN"],
    "downstream of the pair inherits the one-of group",
  );
  eq(
    [...((pack.research.STR_EX_DOWN.alternativelyRequiresBlocked ?? [])[0] ?? [])].sort(),
    ["STR_EX_GOLD", "STR_EX_GREEN"],
    "the dependent's own block lists the group",
  );
  eq(
    pack.research.STR_EX_DOWN.strictlyRequiresBlocked,
    undefined,
    "the downstream topic strictly needs no blocked topic itself",
  );
}

/** `requires` is never bypassed by a shortcut: strict through it. */
{
  const pack = await rul(
    [
      "research:",
      "  - name: STR_EX_GATE",
      "  - name: STR_EX_DISABLER",
      "    disables: [STR_EX_GATE]",
      "  - name: STR_EX_SHORT",
      "    unlocks: [STR_EX_TGT]",
      "  - name: STR_EX_TGT",
      "    requires: [STR_EX_GATE]",
      "    dependencies: [STR_EX_GATE]",
    ].join("\n"),
  );
  eq(
    (pack.research.STR_EX_GATE.strictDependents ?? []).includes("STR_EX_TGT"),
    true,
    "a topic requiring the gate stays strict behind a shortcut",
  );
}

/**
 * A shortcut from an unblocked, reachable topic bypasses the gate entirely:
 * the target is neither strict nor one-of the gate.
 */
{
  const pack = await rul(
    [
      "research:",
      "  - name: STR_EX_GATE",
      "  - name: STR_EX_DISABLER",
      "    disables: [STR_EX_GATE]",
      "  - name: STR_EX_SHORT",
      "    unlocks: [STR_EX_TGT]",
      "  - name: STR_EX_TGT",
      "    dependencies: [STR_EX_GATE]",
    ].join("\n"),
  );
  eq(pack.research.STR_EX_GATE.strictDependents, undefined, "a bypassed target is not strict");
  eq(
    pack.research.STR_EX_GATE.alternativeDependents,
    undefined,
    "a bypassed target is not a one-of either (the shortcut needs no blocked side)",
  );
  eq(
    pack.research.STR_EX_TGT.strictlyRequiresBlocked,
    undefined,
    "the bypassed target backlinks nothing",
  );
}

/** A shortcut that itself needs the gate keeps its target strict. */
{
  const pack = await rul(
    [
      "research:",
      "  - name: STR_EX_GATE",
      "  - name: STR_EX_DISABLER",
      "    disables: [STR_EX_GATE]",
      "  - name: STR_EX_SHORT",
      "    dependencies: [STR_EX_GATE]",
      "    unlocks: [STR_EX_TGT]",
      "  - name: STR_EX_TGT",
      "    dependencies: [STR_EX_GATE]",
    ].join("\n"),
  );
  eq(
    (pack.research.STR_EX_GATE.strictDependents ?? []).includes("STR_EX_TGT"),
    true,
    "a target whose only shortcut needs the gate stays strict",
  );
}

/** A topic with both a strict gate and a pair inherits both rows. */
{
  const pack = await rul(
    [
      "research:",
      "  - name: STR_EX_GOLD",
      "    disables: [STR_EX_GREEN]",
      "    unlocks: [STR_EX_PAIR]",
      "  - name: STR_EX_GREEN",
      "    disables: [STR_EX_GOLD]",
      "    unlocks: [STR_EX_PAIR]",
      "  - name: STR_EX_Q",
      "  - name: STR_EX_QDIS",
      "    disables: [STR_EX_Q]",
      "  - name: STR_EX_PAIR",
      "    dependencies: [STR_EX_GOLD, STR_EX_GREEN]",
      "  - name: STR_EX_BOTH",
      "    dependencies: [STR_EX_PAIR, STR_EX_Q]",
    ].join("\n"),
  );
  eq(
    [...(pack.research.STR_EX_BOTH.strictlyRequiresBlocked ?? [])].sort(),
    ["STR_EX_Q"],
    "the mixed dependent strictly needs the other gate",
  );
  eq(
    [...((pack.research.STR_EX_BOTH.alternativelyRequiresBlocked ?? [])[0] ?? [])].sort(),
    ["STR_EX_GOLD", "STR_EX_GREEN"],
    "and keeps the pair's one-of group alongside",
  );
}

/**
 * Cross-product artifacts are not shown: a hub reachable through five
 * ceremonies, each needing both variants of a path, is DNF-simple, but its
 * CNF is dozens of size-5 clauses. One-of groups above four sides are
 * dropped, so the hub shows no alternative row rather than unreadable
 * "one of five" artifacts.
 */
{
  const rows = ["research:"];
  const pairs = ["A", "B", "C", "D", "E"];
  for (const p of pairs) {
    rows.push(
      `  - name: STR_EX_${p}1`,
      `  - name: STR_EX_${p}2`,
      `  - name: STR_EX_${p}DIS`,
      `    disables: [STR_EX_${p}1, STR_EX_${p}2]`,
    );
    rows.push(`  - name: STR_EX_CER_${p}`, `    dependencies: [STR_EX_${p}1, STR_EX_${p}2]`);
  }
  rows.push(
    `  - name: STR_EX_HUB`,
    `    dependencies: [${pairs.map((p) => `STR_EX_CER_${p}`).join(", ")}]`,
    `    unlocks: [${pairs.map((p) => `STR_EX_CER_${p}`).join(", ")}]`,
  );
  const pack = await rul(rows.join("\n"));
  eq(
    pack.research.STR_EX_HUB.alternativelyRequiresBlocked,
    undefined,
    "a hub whose CNF is only size-5 artifacts shows no one-of row",
  );
  eq(
    pack.research.STR_EX_HUB.strictlyRequiresBlocked,
    undefined,
    "the hub strictly needs no single blocked topic",
  );
}

report();
