/**
 * Full text search matches the complete query line as a substring, not
 * each word separately. `read or` used to match "ready for the trip"
 * (`read` inside "ready", `or` inside "for") and flooded the In Body list,
 * while `ead or` has to keep finding "Read Or Die" — the line stands
 * inside it as a substring. A single word still matches by substring.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";
import { testPack } from "../helpers/packs.mjs";

await ensureBuilt();

const pack = await testPack({
  lang: {
    READ_OR_DIE_UFOPEDIA: "A manga about a girl who would rather read or die trying.",
    SMOKE_GRENADE_UFOPEDIA:
      "There is no shortage of smoke on the battlefield once explosives start to go off.",
    CONVOY_UFOPEDIA: "READY FOR THE TRIP? LET US START A JOURNEY.",
    READY_SET_UFOPEDIA: "The crew is ready for launch at dawn.",
    GRENADE_ONLY_UFOPEDIA: "A grenade and nothing else.",
    // The split is a `{NEWLINE}` in the raw string; the body carries it as a
    // `<br/>`, and search has to fold that break back to a space.
    HOTKEYS_UFOPEDIA: "alpha{NEWLINE}beta",
    // Special symbols are ignored on the broad pass and checked when
    // narrowing: `GALS` and its `lookup` alias share a body, but only the
    // alias's raw label carries the trailing `?`. The display title is the
    // lookup topic's (no `?`), so the symbol only survives via the label.
    GALS: "Gals Are Superior",
    GALS_PREQ: "Gals Are Superior?",
    GALS_UFOPEDIA: "A plain common body.",
    XCOM_UFOPEDIA: "The x-com arcade hall.",
    XSPACED_UFOPEDIA: "The x com arcade hall.",
  },
  rul: [
    "research:",
    "  - name: GALS_PREQ",
    "    lookup: GALS",
    "  - name: GALS",
    "items:",
    "  - type: READ_OR_DIE",
    "  - type: SMOKE_GRENADE",
    "  - type: CONVOY",
    "  - type: READY_SET",
    "  - type: GRENADE_ONLY",
    "  - type: HOTKEYS",
    "  - type: XCOM",
    "  - type: XSPACED",
    "",
  ].join("\n"),
});

const found = (query) => pack.findArticles(query).then((ids) => ids?.sort());

eq(await found("read or"), ["READ_OR_DIE"], "the complete line, in order, in the body");
eq(await found("ead or"), ["READ_OR_DIE"], "a substring of the line still finds it");
eq(await found("read_or"), ["READ_OR_DIE"], "underscores fold to spaces, id included");
eq(await found("read  or"), ["READ_OR_DIE"], "runs of whitespace fold to one space");
eq(await found("or read"), [], "the words alone, in the wrong order, do not match");
eq(await found("smok"), ["SMOKE_GRENADE"], "a single word still matches by substring");
eq(
  await found("no shortage"),
  ["SMOKE_GRENADE"],
  "a phrase inside the body matches, even though neither word is in the title",
);
eq(
  await found("smoke grenade"),
  ["SMOKE_GRENADE"],
  "the phrase stands in the id, normalized from smoke_grenade",
);
eq(await found("ready set"), ["READY_SET"], "a phrase in the id matches");
eq(
  await found("ready for"),
  ["CONVOY", "READY_SET"],
  "a phrase in the body matches, ready for the trip and ready for launch alike",
);
eq(
  await found("ready"),
  ["CONVOY", "READY_SET"],
  "the single word matches everywhere it stands as a substring",
);
eq(await found("read"), ["CONVOY", "READY_SET", "READ_OR_DIE"], "read alone is still a substring");
eq(
  await found("grenade"),
  ["GRENADE_ONLY", "SMOKE_GRENADE"],
  "the single word matches title and body alike",
);
eq(
  await found("alpha beta"),
  ["HOTKEYS"],
  "a phrase across a {NEWLINE} break matches, the <br/> folds to a space",
);
eq(
  String(pack.article("HOTKEYS").text),
  "alpha<br/>beta",
  "the {NEWLINE} split renders as a line break in the body",
);
// The lookup alias displays the topic's title, so the `?` is only in the
// raw label. The broad pass (no symbols checked) finds both twins; the
// narrowing pass keeps the alias alone.
eq(
  await found("superior"),
  ["GALS", "GALS_PREQ"],
  "a bare word finds the topic and its alias alike",
);
eq(
  await found("superior?"),
  ["GALS_PREQ"],
  "the symbol narrows to the article whose raw label carries it",
);
eq(await found("gals are superior?"), ["GALS_PREQ"], "the full marked line narrows to the alias");
eq(
  await found("gals are superior"),
  ["GALS", "GALS_PREQ"],
  "the unmarked line still finds both twins",
);
eq(
  await found("x-com"),
  ["XCOM"],
  "a hyphen in the line narrows to the literal hyphen, not the spaced twin",
);
eq(
  await found("x com"),
  ["XCOM", "XSPACED"],
  "a spaced line has no symbol to check, so both twins stand",
);
eq(
  await found("x!com"),
  ["XCOM", "XSPACED"],
  "a wrong symbol broadens instead of turning hits into misses",
);

report();
