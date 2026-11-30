/**
 * What a medikit may target, as `medikitTargetMatrix` spells it.
 *
 * The ruleset stores a bitmask whose bits name a faction and a posture:
 * 1 friendly on the ground, 2 friendly standing, 4 neutral on the ground,
 * 8 neutral standing, 16 hostile on the ground, 32 hostile standing. The
 * engine renders it in its own in-game list ("friend down", "friend up",
 * ...) in `StatsForNerdsState::addMediKitTargets`, which this pedia does
 * not copy; here the bits are turned into translatable category names so
 * the item page lists the targets instead of the raw number. Kept apart
 * from the item component so a check can cover the decode without
 * rendering React.
 */

export const medikitTargetCategories = [
  { bit: 1, key: "medikitTargetFriendlyDown" },
  { bit: 2, key: "medikitTargetFriendlyUp" },
  { bit: 4, key: "medikitTargetNeutralDown" },
  { bit: 8, key: "medikitTargetNeutralUp" },
  { bit: 16, key: "medikitTargetHostileDown" },
  { bit: 32, key: "medikitTargetHostileUp" },
] as const;

/**
 * The category keys a `medikitTargetMatrix` value allows, in bit order.
 * A matrix with no bits set allows nobody, matching the engine's `0`
 * ("cannot use on anyone"); a value the pack wrote that names an unknown
 * bit (above 63) names nothing extra — the engine ignores those bits too.
 */
export function medikitTargets(matrix: unknown): string[] {
  const bits = Number(matrix);
  if (!Number.isFinite(bits)) return [];
  return medikitTargetCategories.filter((c) => (bits & c.bit) !== 0).map((c) => c.key);
}
