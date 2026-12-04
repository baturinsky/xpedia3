/**
 * `${...}` placeholders in an article body.
 *
 * A pack writes `${STR_SOMETHING}` in `article.text` to splice a translated
 * string in, and `${xpediaVersion}` for the printed version. Two things have to
 * hold or the About page breaks in a way nothing else would catch:
 *
 * - a real id expands, and the `${...}` form is *not* the game's `{...}` markup,
 *   so it survives the stripper;
 * - an id that is not a string — a pack mistyping `${NEWLINE}` for `{NEWLINE}` —
 *   is left exactly as the `$`-less token, so the stripper handles it as before.
 */
import { eq, ok, report } from "../helpers/check.mjs";
import { loadBuiltinPack } from "../helpers/packs.mjs";

const rul = await loadBuiltinPack();

// `Article.text` is a getter over the entry's `text` id, so a probe body is put
// into the language table and an article pointed at it. The constructor is
// reached through a real article, which is the only way to get the class.
const Article = Object.getPrototypeOf(rul.articles.STR_ABOUT_XPEDIA).constructor;
let probes = 0;

function bodyOf(text) {
  const id = `STR_PROBE_${++probes}`;
  rul.lang[id] = text;
  return String(
    new Article({ id: `STR_PROBE_ARTICLE_${probes}`, section: "SERVICES", text: id }).text,
  );
}

// --- a real id expands --------------------------------------------------------
// biome-ignore lint/suspicious/noTemplateCurlyInString: the `${...}` is the literal test input, not interpolation
eq(bodyOf("A ${STR_ABOUT_XPEDIA} B"), "A About XPedia B", "a real string id expands");
// biome-ignore lint/suspicious/noTemplateCurlyInString: the `${...}` is the literal test input, not interpolation
eq(bodyOf("x ${ xpediaVersion } y"), "x 0-test y", "spaces inside the braces are allowed");
// biome-ignore lint/suspicious/noTemplateCurlyInString: the `${...}` is the literal test input, not interpolation
eq(bodyOf("v ${xpediaVersion}"), "v 0-test", "${xpediaVersion} is the printed version");

// --- an unknown id keeps the old behaviour -----------------------------------
// The whole point of the `$`: it must come out exactly as the `$`-less token
// does, so a pack's `${NEWLINE}` typo still becomes a line break
for (const token of ["NEWLINE", "ALT", "STR_NOT_A_REAL_KEY"]) {
  eq(
    bodyOf(`a \${${token}} b`),
    bodyOf(`a {${token}} b`),
    `unknown \${${token}} matches {${token}}`,
  );
}

// --- `{NEWLINE}` renders as an HTML line break ---------------------------------
// Article bodies are injected as HTML, where a raw newline collapses to a
// space, so the split has to become `<br/>`: a hotkey list must render one
// entry per line, not one long paragraph.
eq(
  bodyOf("RMB: Open{NEWLINE}MMB: Examine"),
  "RMB: Open<br/>MMB: Examine",
  "a single {NEWLINE} becomes one line break",
);
eq(
  bodyOf("a{NEWLINE}{NEWLINE}b"),
  "a<br/><br/>b",
  "consecutive {NEWLINE} keep the blank line between them",
);
ok(!bodyOf("x{NEWLINE}y").includes("\n"), "no raw newline survives into the HTML body");

// --- preformatted blocks keep their newlines and merge when adjacent -----------
// A newline inside `<pre>` is the author's formatting, not a soft-wrap: it
// must not be collapsed to a space (which would join the whole block into one
// unwrappable line). Adjacent `<pre>` blocks — two consecutive fences — read
// as one passage, so they merge instead of stacking boxes.
eq(
  bodyOf("<pre><code>alpha\nbeta</code></pre>"),
  "<pre><code>alpha\nbeta</code></pre>",
  "newlines inside <pre> are kept",
);
eq(
  bodyOf("<pre><code>foo\n</code></pre>\n<pre><code class=\"language-text\">bar\n</code></pre>\n"),
  "<pre><code>foo\n\nbar\n</code></pre>",
  "two adjacent <pre> blocks merge into a single one",
);
eq(
  bodyOf("<pre><code>foo\n</code></pre>\r\n<pre><code>bar\n</code></pre>"),
  "<pre><code>foo\n\nbar\n</code></pre>",
  "merging also works over a CRLF separator",
);
eq(
  bodyOf("<p>one.</p>\n<pre><code>foo\n</code></pre>\n<p>two.</p>"),
  "<p>one.</p> <pre><code>foo\n</code></pre> <p>two.</p>",
  "a <pre> between paragraphs is left alone outside its content",
);

// --- a bare newline in an HTML body is a soft-wrap, not a break ----------------
// Markdown soft-wraps arrive as `\n` inside `<p>`/`<li>` and mean one space;
// only an explicit `{NEWLINE}` is a line break. Formatting newlines `marked`
// writes between block tags render nothing at all.
eq(
  bodyOf("<p>one.\ntwo.</p>"),
  "<p>one. two.</p>",
  "a soft-wrap inside a paragraph becomes a single space",
);
eq(
  bodyOf("<p>one.</p>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n"),
  "<p>one.</p> <ul> <li>a</li> <li>b</li> </ul>",
  "formatting newlines between block tags collapse to spaces",
);
eq(
  bodyOf("<p>alpha{NEWLINE}beta</p>"),
  "<p>alpha<br/>beta</p>",
  "an explicit {NEWLINE} still breaks inside an HTML body",
);

// --- nothing is left unexpanded in the real page -----------------------------
const about = String(rul.articles.STR_ABOUT_XPEDIA.text);
ok(about.length > 0, "the About article has a body");
ok(!about.includes("${"), "no placeholder survives in the About body");
ok(about.includes("0-test"), "the About body carries the version");
// Its markup is stripped like every other body: no raw `{...}` token is left
ok(!/\{(NEWLINE|ALT)\}/.test(about), "markup tokens are stripped from the About body");

report();
