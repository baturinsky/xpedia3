/**
 * The DIFFICULTIES page: the pack's per-difficulty globals (file-root arrays
 * the merge would otherwise drop) and the scripts gated by a difficulty
 * window. The arrays come from the mods directly, last mod wins; the section
 * exists only when there is something to show.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, ok, report } from "../helpers/check.mjs";
import { testPack } from "../helpers/packs.mjs";

await ensureBuilt();

const pack = await testPack({
  rul: [
    "difficultyCoefficient: [0, 1, 2, 3, 4]",
    "aimAndArmorMultipliers: [0.5, 1.0, 1.0, 1.0, 1.0]",
    "sellPriceCoefficient: [115, 100, 90, 75, 60]",
    "startingDifficulty: 1",
    "difficultyDemigod: false",
    "difficultyCoefficientOverrides:",
    "  monthlyRatingThresholds: [-9999, -1000, -1000, -1000, -1000]",
    "eventScripts:",
    "  - type: STR_EASY_EVENT",
    "    maxDifficulty: 3",
    "  - type: STR_HARD_EVENT",
    "    minDifficulty: 4",
    "  - type: STR_UNGATED_EVENT",
    "missionScripts:",
    "  - type: experiencedRetaliation",
    "    minDifficulty: 1",
    "",
  ].join("\n"),
});

eq(
  pack.difficultyData.arrays.difficultyCoefficient,
  [0, 1, 2, 3, 4],
  "the difficultyCoefficient array survives parsing",
);
eq(
  pack.difficultyData.arrays.aimAndArmorMultipliers,
  [0.5, 1, 1, 1, 1],
  "the aim and armor multipliers survive parsing",
);
eq(
  pack.difficultyData.arrays.sellPriceCoefficient,
  [115, 100, 90, 75, 60],
  "the sell price coefficients survive parsing",
);
eq(
  pack.difficultyData.overrides.monthlyRatingThresholds,
  [-9999, -1000, -1000, -1000, -1000],
  "the per-difficulty overrides survive parsing",
);
eq(pack.difficultyData.starting, 1, "the starting difficulty is kept");
eq(pack.difficultyData.demigod, false, "the demigod flag is kept");
ok(pack.sections.DIFFICULTIES, "a DIFFICULTIES category exists");

const gated = (entries) =>
  Object.values(entries ?? {})
    .filter((e) => e.minDifficulty != null || e.maxDifficulty != null)
    .map((e) => [e.uid, e.minDifficulty ?? 0, e.maxDifficulty ?? 4])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0].localeCompare(b[0]));
eq(
  gated(pack.eventScripts),
  [
    ["STR_EASY_EVENT", 0, 3],
    ["STR_HARD_EVENT", 4, 4],
  ],
  "gated event scripts carry their windows, ungated ones do not count",
);
eq(
  gated(pack.missionScripts),
  [["experiencedRetaliation", 1, 4]],
  "gated mission scripts carry their windows",
);

// A pack with no difficulty data and no gated scripts has no such category.
const plain = await testPack({ rul: "items:\n  - type: STR_GUN\n" });
eq(Object.keys(plain.difficultyData?.arrays ?? {}), [], "no globals, no arrays");
ok(!plain.sections.DIFFICULTIES, "no difficulty data, no DIFFICULTIES category");

report();
