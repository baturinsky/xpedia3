/**
 * Medic items: the recovery fields (`heal`, `woundRecovery`, `painKiller`,
 * `moraleRecovery`) and the target matrix are the item's main stats, so the
 * item page shows them before "See details", and the matrix is shown as
 * the categories it allows — friendly/neutral/hostile, downed/standing —
 * instead of the raw bitmask. The decode lives in `medikitTargets`
 * (engine `RuleItem.h`: 1/2 friendly, 4/8 neutral, 16/32 hostile, downed
 * is the lower bit of each pair), so this check covers it without
 * rendering the page.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";
import { loadBuiltinPack, testPack } from "../helpers/packs.mjs";

await ensureBuilt();
const { medikitTargets } = await import("../.gen/medikittargets.mjs");

eq(
  medikitTargets(31),
  [
    "medikitTargetFriendlyDown",
    "medikitTargetFriendlyUp",
    "medikitTargetNeutralDown",
    "medikitTargetNeutralUp",
    "medikitTargetHostileDown",
  ],
  "31: everyone except standing hostiles",
);
eq(
  medikitTargets(63),
  [
    "medikitTargetFriendlyDown",
    "medikitTargetFriendlyUp",
    "medikitTargetNeutralDown",
    "medikitTargetNeutralUp",
    "medikitTargetHostileDown",
    "medikitTargetHostileUp",
  ],
  "63: everyone, the engine default",
);
eq(
  medikitTargets(10),
  ["medikitTargetFriendlyUp", "medikitTargetNeutralUp"],
  "10: friendlies and neutrals standing",
);
eq(
  medikitTargets(3),
  ["medikitTargetFriendlyDown", "medikitTargetFriendlyUp"],
  "3: friendlies only",
);
eq(medikitTargets(0), [], "0: nobody");
eq(medikitTargets(64), [], "bits above 63 name nothing");
eq(medikitTargets(undefined), [], "no matrix, no targets");
eq(
  medikitTargets("31"),
  [
    "medikitTargetFriendlyDown",
    "medikitTargetFriendlyUp",
    "medikitTargetNeutralDown",
    "medikitTargetNeutralUp",
    "medikitTargetHostileDown",
  ],
  "a matrix written as a string decodes the same",
);

// The pack values the page shows: the raw fields are kept on the entry
// (declared on `Item`, copied verbatim by `Entry.from`), which is what
// `firstFields` reads when it draws the first block of rows.
const pack = await testPack({
  rul: [
    "items:",
    "  - type: AUX_MEDIPACK",
    "    painKiller: 20",
    "    heal: 20",
    "    stimulant: 20",
    "    medikitTargetMatrix: 31",
    "    woundRecovery: 1",
    "    healthRecovery: 5",
    "    stunRecovery: 30",
    "    energyRecovery: 25",
    "    moraleRecovery: 15",
    "",
  ].join("\n"),
});
const medipack = pack.items.AUX_MEDIPACK;
eq(medipack?.heal, 20, "heal stays on the entry for the first rows");
eq(medipack?.woundRecovery, 1, "woundRecovery stays on the entry for the first rows");
eq(medipack?.painKiller, 20, "painKiller stays on the entry for the first rows");
eq(medipack?.moraleRecovery, 15, "moraleRecovery stays on the entry for the first rows");
eq(medipack?.medikitTargetMatrix, 31, "medikitTargetMatrix stays on the entry for the first rows");
eq(
  medikitTargets(medipack?.medikitTargetMatrix),
  [
    "medikitTargetFriendlyDown",
    "medikitTargetFriendlyUp",
    "medikitTargetNeutralDown",
    "medikitTargetNeutralUp",
    "medikitTargetHostileDown",
  ],
  "the medipack's matrix expands to its five categories",
);

// Every category the expansion can name has a label, so the list never
// renders as a bare id. Labels are the builtin pack's, so they are read
// there rather than from the synthetic pack above.
const builtin = await loadBuiltinPack();
for (const key of [
  "medikitTargetFriendlyDown",
  "medikitTargetFriendlyUp",
  "medikitTargetNeutralDown",
  "medikitTargetNeutralUp",
  "medikitTargetHostileDown",
  "medikitTargetHostileUp",
  "medikitTargetNone",
]) {
  eq(typeof builtin.lang[key], "string", `label exists: ${key}`);
}

// Row names for the elevated fields already have labels and tips.
for (const key of [
  "heal",
  "woundRecovery",
  "painKiller",
  "moraleRecovery",
  "medikitTargetMatrix",
]) {
  eq(typeof builtin.lang[key], "string", `field label exists: ${key}`);
  eq(typeof builtin.lang[`tip_${key}`], "string", `field tip exists: tip_${key}`);
}

report();
