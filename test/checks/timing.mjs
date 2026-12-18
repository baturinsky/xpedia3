/**
 * `src/ui/timing.ts`: the durations a page prints.
 *
 * These are pure functions with an opinionated output — "3–9 d" rather than
 * "9000" — so the interesting part is the wording at each unit boundary, which
 * is what is pinned here.
 */

import {
  eventDelay,
  formatDelay,
  formatMinutes,
  formatSeconds,
  siteDuration,
  waveDelay,
} from "../.gen/timing.mjs";
import { eq, report } from "../helpers/check.mjs";

// --- minutes to a readable span ---------------------------------------------
eq(formatMinutes(0), "0 min", "zero");
eq(formatMinutes(59), "59 min", "just under an hour");
eq(formatMinutes(60), "1 h", "one hour");
eq(formatMinutes(90), "1.5 h", "half an hour keeps one decimal");
eq(formatMinutes(1439), "24 h", "just under a day is rounded hours");
eq(formatMinutes(1440), "1 d", "one day");
// Days are whole numbers: a tenth of a day is not a unit anyone reads
eq(formatMinutes(4410), "3 d", "three days");
eq(formatMinutes(12960), "9 d", "nine days");
eq(formatMinutes(-5), "0 min", "a negative span clamps");

// --- seconds, for the stays on the ground -----------------------------------
eq(formatSeconds(0), "0 s", "no wait");
eq(formatSeconds(30), "30 s", "under a minute");
eq(formatSeconds(60), "1 min", "a minute reads as minutes");
eq(formatSeconds(3000), "50 min", "groundTimer ticks are seconds");

// --- a wave's timer, which the engine halves and rolls ----------------------
// `(ticks/2 + rand(0, ticks)) * 30` with `ticks = timer / 30`, so 900 is
// three quarters of an hour to an hour and a half
eq(waveDelay(900), { min: 450, max: 1350 }, "the usual 900");
eq(waveDelay(0), { min: 0, max: 0 }, "no timer");
// The integer division the engine does first is repeated, or a timer that is
// not a multiple of 30 would disagree with the game
eq(waveDelay(20), { min: 0, max: 0 }, "less than one tick is no ticks");
eq(waveDelay(45), { min: 0, max: 30 }, "one tick");
eq(waveDelay("600"), { min: 300, max: 900 }, "a quoted number");
eq(waveDelay(-1), undefined, "a negative timer is not a duration");
eq(waveDelay(undefined), undefined, "a missing timer is not a duration");
eq(waveDelay("soon"), undefined, "text is not a duration");

// --- the printed delay ------------------------------------------------------
eq(formatDelay({ min: 0, max: 0 }), null, "no wait reads as 'at once' by the page");
eq(formatDelay({ min: 30, max: 30 }), "30 min", "a fixed delay is one number");
// Both ends land in hours here, so the unit is printed once
eq(formatDelay({ min: 450, max: 1350 }), "7.5–23 h", "a range inside one unit keeps the unit once");
// Two units are not merged: "12 h–3 d" is clearer than "0.5 d–3 d"
eq(formatDelay({ min: 720, max: 4320 }), "12 h–3 d", "a range across units spells both");

// --- an event's timer, one rolled countdown ---------------------------------
// `(timer + rand(0, timerRandom)) / 30 * 30` floored to half-hours, at least
// an hour: the sum is the upper edge, not a second delay
eq(eventDelay(60, 43400), { min: 60, max: 43440 }, "the Russia armaments range");
eq(eventDelay(3200, 1200), { min: 3180, max: 4380 }, "engine defaults example");
eq(eventDelay(65, 100), { min: 60, max: 150 }, "non-multiple of 30 floors both ends");
eq(eventDelay(45, 0), { min: 60, max: 60 }, "less than an hour clamps to an hour");
eq(eventDelay(undefined, undefined), { min: 60, max: 60 }, "engine defaults are 30 and 0");
eq(eventDelay(undefined, 1200), { min: 60, max: 1230 }, "missing timer uses the default");
eq(eventDelay(1800, 0), { min: 1800, max: 1800 }, "a fixed timer is one number");
eq(eventDelay(-1, 0), undefined, "a negative timer is not a duration");
eq(eventDelay("soon", 0), undefined, "text is not a duration");
eq(formatDelay(eventDelay(60, 43400)), "1 h–30 d", "the large range spells both units");
eq(formatDelay(eventDelay(3200, 1200)), "2–3 d", "a range inside days shares the unit");

// --- a mission site's stay: `alienDeployments` duration, in hours ------------
eq(siteDuration([100, 200]), { min: 6000, max: 12000 }, "the Isolated Valley range, in minutes");
eq(siteDuration(48), { min: 2880, max: 2880 }, "a fixed stay is both ends");
eq(siteDuration(["6", "12"]), { min: 360, max: 720 }, "quoted numbers");
eq(siteDuration(undefined), undefined, "a missing duration is not a duration");
eq(siteDuration("long"), undefined, "text is not a duration");
eq(siteDuration([-1, 10]), undefined, "a negative stay is not a duration");
eq(formatDelay(siteDuration([100, 200])), "4–8 d", "a site's stay reads in days");

report();
