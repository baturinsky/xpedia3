/**
 * `readme.md` is the single source of truth for the XPedia intro page.
 *
 * The part between the `xpedia:article` markers is the article body. Two
 * invisible blocks say what changes on the way into the in-app article
 * (`src/builtinMods/mods/xpedia/Language/STR_ABOUT_XPEDIA_HTML.en-US.md`,
 * written here before every build, serve and test):
 *
 * - `xpedia:version` — the visible version number in the readme becomes the
 *   `${xpediaVersion}` placeholder the page substitutes at runtime, so the
 *   article always names the build that carries it.
 * - `xpedia:exclude` — a section the readme shows but the article must not
 *   contain (the screenshots: their `docs/` paths mean nothing in the app,
 *   which is offline-first).
 *
 * Everything outside the article markers stays readme-only. Running this is
 * not required by hand: `npm run build`, `npm start` and `npm test` all run
 * it first.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const readmePath = path.join(root, "readme.md");
const articlePath = path.join(root, "src/builtinMods/mods/xpedia/Language/STR_ABOUT_XPEDIA_HTML.en-US.md");

const readme = fs.readFileSync(readmePath, "utf8");

const article = readme.match(/<!-- xpedia:article -->([\s\S]*?)<!-- \/xpedia:article -->/);
if (!article) {
  console.error(`No <!-- xpedia:article --> ... <!-- /xpedia:article --> block in ${path.basename(readmePath)}`);
  process.exit(1);
}

let body = article[1];

// The version the readme shows should be the version of the build, so a
// stale line is a readme edit away from the article naming the wrong build.
const version = readme.match(/<!-- xpedia:version -->(.*?)<!-- \/xpedia:version -->/);
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  if (version && version[1] !== pkg.version) {
    console.warn(`readme.md shows version "${version[1]}" but package.json is "${pkg.version}"`);
  }
} catch {
  // A missing or unreadable package.json is not worth failing the build over
}
body = body.replace(/<!-- xpedia:version -->.*?<!-- \/xpedia:version -->/s, "${xpediaVersion}");

body = body.replace(/<!-- xpedia:exclude -->[\s\S]*?<!-- \/xpedia:exclude -->/g, "");

body = body.replace(/\n{3,}/g, "\n\n").trim() + "\n";

if (fs.existsSync(articlePath) && fs.readFileSync(articlePath, "utf8") === body) {
  console.log("About article is up to date");
} else {
  fs.writeFileSync(articlePath, body);
  console.log(`About article written from ${path.basename(readmePath)}`);
}
