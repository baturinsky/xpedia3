/**
 * The boot splash: plain DOM shown while the first pack loads, because the
 * app UI only mounts after the (synchronous, seconds-long) parse. It has
 * to appear before that work, name the pack, and come down when the UI
 * mounts — so this check drives it against a minimal DOM and pins the
 * show / retitle / hide contract, including that a second show reuses the
 * same element instead of stacking another one.
 */
import "../helpers/page.mjs";
import { ensureBuilt } from "../build.mjs";
import { eq, ok, report } from "../helpers/check.mjs";

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.style = {};
    this._html = "";
    this.textContent = "";
    this.id = "";
  }

  get innerHTML() {
    return this._html;
  }

  set innerHTML(html) {
    this._html = html;
    // The splash nests its text element inside the HTML string rather than
    // as a child node; register what it names so lookups by id find it
    const text = /id="([^"]+)"[^>]*>([^<]*)<\/p>/.exec(html);
    if (text) {
      const el = new FakeElement("p");
      el.id = text[1];
      el.textContent = text[2];
      byId.set(el.id, el);
    }
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  remove() {
    const parent = this.parent;
    if (parent) parent.children = parent.children.filter((c) => c !== this);
    if (this.id) byId.delete(this.id);
    this.parent = undefined;
  }
}

const body = new FakeElement("body");
const byId = new Map();

globalThis.document = {
  body,
  createElement: (tag) => new FakeElement(tag),
  getElementById: (id) => byId.get(id) ?? null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
};

const origAppend = body.appendChild.bind(body);
body.appendChild = (child) => {
  child.parent = body;
  if (child.id) byId.set(child.id, child);
  return origAppend(child);
};

await ensureBuilt();
const { bootSplashId, bootSplashTextId, hideBootSplash, setBootText, showBootSplash } =
  await import("../.gen/bootsplash.mjs");

showBootSplash("Loading Pack.zip…");
const splash = byId.get(bootSplashId);
ok(splash, "the splash is in the document");
eq(splash?.attributes.role, "status", "the splash announces itself to assistive tech");
eq(splash?.attributes["aria-live"], "polite", "the splash announces itself to assistive tech");
ok(
  splash?.innerHTML.includes("<animateTransform") && splash.innerHTML.includes('values="0;360"'),
  "the splash carries the rotating cog animation",
);
ok(splash?.innerHTML.includes("M37.4399"), "the splash draws the shared cog path");
ok(
  splash?.innerHTML.includes(`id="${bootSplashTextId}"`) &&
    splash.innerHTML.includes("Loading Pack.zip…"),
  "the splash names the pack being loaded",
);

showBootSplash("Loading Other.zip…");
eq(body.children.length, 1, "showing the splash again reuses the same element");
ok(splash?.innerHTML.includes("Loading Other.zip…"), "showing the splash again retitles it");

setBootText("Loading XPedia…");
eq(byId.get(bootSplashTextId)?.textContent, "Loading XPedia…", "the text updates in place");

hideBootSplash();
eq(byId.get(bootSplashId), undefined, "hiding the splash removes it");
hideBootSplash();
ok(true, "hiding an absent splash is a no-op");

setBootText("nobody is listening");
ok(true, "retitling an absent splash is a no-op");

report();
