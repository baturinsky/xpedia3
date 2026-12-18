/**
 * Durations as this pedia prints them.
 *
 * The ruleset stores times in several different units, and almost none of them
 * are the unit they are named after: a wave `timer` is minutes that the engine
 * halves and rolls against, a `groundTimer` is five-second ticks. Everything
 * here exists so a page can say "3–9 d" instead of "9000", and so several pages
 * say it the same way.
 */

function round(value: number) {
  return Number(value.toFixed(value < 10 ? 1 : 0));
}

/**
 * A span of minutes as the game's clock would say it.
 *
 * Mission delays run from "at once" to several months, so one unit cannot cover
 * them: minutes are useful for a wave that lands almost immediately, hours for a
 * landing, days for the usual weeks-long gaps. Days are whole numbers because a
 * tenth of a day is not a unit anyone reads: `9000` is "3–9 days", not
 * "3.1–9.4 days". Values past a year stay in days, because "1.4 years" is not how
 * a campaign is measured.
 */
export function formatMinutes(minutes: number): string {
  const mins = Math.max(0, Math.round(minutes));
  if (mins < 60) return `${mins} min`;
  const hours = mins / 60;
  if (hours < 24) return `${round(hours)} h`;
  return `${Math.round(hours / 24)} d`;
}

/** A span of seconds, for the stays on the ground that are not in minutes */
export function formatSeconds(seconds: number): string {
  const secs = Math.max(0, Math.round(seconds));
  return secs < 60 ? `${secs} s` : formatMinutes(secs / 60);
}

/**
 * The wait a wave's `timer` really produces, in minutes.
 *
 * `AlienMission::start` and `think` turn the declared minutes into half-hour
 * ticks and roll `(ticks/2 + rand(0, ticks)) * 30`, so the stated number is the
 * *upper half* of the real spread rather than a delay you can plan around. The
 * integer division the engine does first is repeated here so the range matches
 * the game for a timer that is not a multiple of 30.
 */
export function waveDelay(timer: unknown): { min: number; max: number } | undefined {
  const declared = Number(timer);
  if (!Number.isFinite(declared) || declared < 0) return undefined;
  const ticks = Math.floor(declared / 30);
  return {
    min: Math.floor(ticks / 2) * 30,
    max: (Math.floor(ticks / 2) + ticks) * 30,
  };
}

/**
 * The wait a geoscape event's `timer` really produces, in minutes.
 *
 * `SavedGame::spawnEvent` turns the declared minutes into
 * `(timer + rand(0, timerRandom)) / 30 * 30` with an inclusive generator and a
 * floor of 60, so the stated `timer` is the lower edge and the sum with the
 * random extra is the upper edge rather than two separate delays. The integer
 * division the engine does first is repeated here so the range matches the
 * game for a timer that is not a multiple of 30. A missing `timer` is the
 * engine's default of 30 (`RuleEvent.cpp`) and a missing `timerRandom` its
 * default of 0, so an event that states neither still has a delay to show.
 */
export function eventDelay(
  timer: unknown,
  timerRandom: unknown,
): { min: number; max: number } | undefined {
  const declared = timer == null ? 30 : Number(timer);
  const extra = timerRandom == null ? 0 : Number(timerRandom);
  if (!Number.isFinite(declared) || !Number.isFinite(extra) || declared < 0 || extra < 0)
    return undefined;
  const floored = Math.max(60, Math.floor(declared / 30) * 30);
  const ceiling = Math.max(60, Math.floor((declared + extra) / 30) * 30);
  return { min: floored, max: ceiling };
}

/**
 * `3–9 d`, or one number when the engine would not vary it.
 *
 * `null` means "not a duration at all": the only way that happens is a zero
 * delay, which the engine treats as the next tick rather than as a very short
 * wait, so the article says "at once" instead.
 */
export function formatDelay(delay: { min: number; max: number }): string | null {
  if (delay.max <= 0) return null;
  if (delay.max === delay.min) return formatMinutes(delay.min);
  // A range reads better with one unit than two: "0–30 min", not "0 min–30 min".
  // Units are only shared when both ends land in the same one, because "12 h–3 d"
  // is clearer than "0.5 d–3 d".
  const [lo, hi] = [formatMinutes(delay.min), formatMinutes(delay.max)];
  const unitOf = (text: string) => text.split(" ").pop();
  if (unitOf(lo) === unitOf(hi)) return `${lo.replace(/\s*\D+$/, "")}–${hi}`;
  return `${lo}–${hi}`;
}

/**
 * How long a mission site stays on the globe, in minutes.
 *
 * The site's lifetime lives on the site's `alienDeployments` entry, not on
 * the mission: `AlienDeployment::load` reads `duration: [min, max]` **hours**,
 * and the engine rolls once at spawn into the site's countdown. A bare number
 * is a fixed stay; a range is rolled between the two ends. Anything that is
 * not a number pair is no duration at all — the site then stays until the
 * engine's own rules take it down, and there is nothing to print.
 */
export function siteDuration(duration: unknown): { min: number; max: number } | undefined {
  const hours = Array.isArray(duration) ? duration : [duration, duration];
  const [min, max] = hours.map((value) => Number(value));
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < 0) return undefined;
  return { min: Math.round(min * 60), max: Math.round(max * 60) };
}
