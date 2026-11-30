/**
 * The splash shown while the first pack loads.
 *
 * Loading a large pack takes seconds (`initDB`, then the ruleset is
 * decompressed and parsed in one synchronous pass), and the app's own UI
 * only mounts after that — so without this the page would sit completely
 * empty. The splash is plain DOM written before any of that work, with the
 * same rotating cog the status window uses (`CogAnimation`), and the UI
 * removes it when it mounts, see `initUI`. It lives apart from React so it
 * can appear before React does.
 */

/** The gear outline, shared with `CogAnimation` in `components.tsx` */
export const cogPath =
  "M37.43995192304605 -6.5 L47.43995192304605 -6.5 L47.43995192304605 6.5 L37.43995192304605 6.5 A38 38 0 0 1 35.67394948182593 13.090810836924174 L35.67394948182593 13.090810836924174 L44.33420351967032 18.090810836924174 L37.83420351967032 29.34914108612188 L29.17394948182593 24.34914108612188 A38 38 0 0 1 24.34914108612188 29.17394948182593 L24.34914108612188 29.17394948182593 L29.34914108612188 37.83420351967032 L18.090810836924184 44.33420351967032 L13.090810836924183 35.67394948182593 A38 38 0 0 1 6.5 37.43995192304605 L6.5 37.43995192304605 L6.500000000000001 47.43995192304605 L-6.499999999999995 47.43995192304606 L-6.499999999999996 37.43995192304606 A38 38 0 0 1 -13.09081083692417 35.67394948182593 L-13.09081083692417 35.67394948182593 L-18.09081083692417 44.33420351967032 L-29.34914108612187 37.834203519670325 L-24.349141086121872 29.173949481825936 A38 38 0 0 1 -29.17394948182592 24.34914108612189 L-29.17394948182592 24.34914108612189 L-37.83420351967031 29.349141086121893 L-44.33420351967031 18.0908108369242 L-35.67394948182592 13.090810836924193 A38 38 0 0 1 -37.43995192304605 6.5000000000000036 L-37.43995192304605 6.5000000000000036 L-47.43995192304605 6.500000000000004 L-47.43995192304606 -6.499999999999993 L-37.43995192304606 -6.499999999999994 A38 38 0 0 1 -35.67394948182593 -13.090810836924167 L-35.67394948182593 -13.090810836924167 L-44.33420351967032 -18.090810836924163 L-37.834203519670325 -29.34914108612187 L-29.173949481825936 -24.34914108612187 A38 38 0 0 1 -24.349141086121893 -29.17394948182592 L-24.349141086121893 -29.17394948182592 L-29.349141086121897 -37.834203519670304 L-18.0908108369242 -44.334203519670304 L-13.090810836924195 -35.67394948182592 A38 38 0 0 1 -6.500000000000005 -37.43995192304605 L-6.500000000000005 -37.43995192304605 L-6.500000000000007 -47.43995192304605 L6.49999999999999 -47.43995192304606 L6.499999999999992 -37.43995192304606 A38 38 0 0 1 13.090810836924149 -35.67394948182594 L13.090810836924149 -35.67394948182594 L18.090810836924142 -44.33420351967033 L29.349141086121847 -37.83420351967034 L24.349141086121854 -29.17394948182595 A38 38 0 0 1 29.17394948182592 -24.349141086121893 L29.17394948182592 -24.349141086121893 L37.834203519670304 -29.349141086121897 L44.334203519670304 -18.0908108369242 L35.67394948182592 -13.090810836924197 A38 38 0 0 1 37.43995192304605 -6.500000000000007 M0 -20A20 20 0 1 0 0 20 A20 20 0 1 0 0 -20";

export const bootSplashId = "xpedia-boot";
export const bootSplashTextId = "xpedia-boot-text";

/** The dark page background, so the splash matches the app before it loads */
const background = "hsl(25, 10%, 10%)";

function splashHtml(text: string) {
  return (
    `<svg width="160" height="160" viewBox="0 0 100 100" aria-hidden="true" ` +
    `style="display:block;margin:0 auto">` +
    `<g transform="translate(50 50)"><g>` +
    `<animateTransform attributeName="transform" type="rotate" values="0;360" ` +
    `keyTimes="0;1" dur="3s" repeatCount="indefinite" />` +
    `<path d="${cogPath}" fill="hsl(25, 10%, 30%)" />` +
    `</g></g></svg>` +
    `<p id="${bootSplashTextId}" style="text-align:center;color:#fff;` +
    `font-family:'Didact Gothic',sans-serif;margin:1rem 0 0">${text}</p>`
  );
}

/**
 * Shows the loading splash, or updates its text when it is already up.
 *
 * The element is created in the document directly, outside React, so it
 * paints as soon as the caller yields — see `afterPaint`.
 */
export function showBootSplash(text: string) {
  let el = document.getElementById(bootSplashId);
  if (!el) {
    el = document.createElement("div");
    el.id = bootSplashId;
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.style.cssText =
      `position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;` +
      `justify-content:center;align-items:center;background:${background}`;
    document.body.appendChild(el);
  }
  el.innerHTML = splashHtml(text);
}

/** Retitles the splash, e.g. once the pack being loaded is known */
export function setBootText(text: string) {
  const el = document.getElementById(bootSplashTextId);
  if (el) el.textContent = text;
}

/** Removes the splash; the app UI takes over from here */
export function hideBootSplash() {
  document.getElementById(bootSplashId)?.remove();
}

/**
 * Resolves after the browser has painted.
 *
 * `new Ruleset(...)` and friends run synchronously for seconds, so without
 * this yield the splash would be written into the DOM but never reach the
 * screen before the main thread blocks.
 */
export function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    // A background tab throttles `requestAnimationFrame` (or never runs it),
    // so the timeout is what actually lets the boot continue there; the
    // frames are what guarantee a paint when the tab is visible
    setTimeout(resolve, 250);
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}
