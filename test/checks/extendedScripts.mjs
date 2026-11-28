/**
 * Yankee/extended scripts (`extended.scripts`) become their own category:
 * one article per script name, carrying the hooks and offsets it attaches to
 * and the `Tag.*` names its code reads or writes, indexed so an item's Tags
 * subtable can link a tag to the scripts that give it meaning.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";
import { testPack } from "../helpers/packs.mjs";

await ensureBuilt();

const pack = await testPack({
  rul: [
    "items:",
    "  - type: STR_MASK",
    "    tags:",
    "      ITEM_RESIST_TYPE_9: 30",
    "      ITEM_MINIMUM_RESIST_TYPE_9: 50",
    "extended:",
    "  tags:",
    "    RuleItem:",
    "      ITEM_RESIST_TYPE_9: int",
    "      ITEM_MINIMUM_RESIST_TYPE_9: int",
    "      UNIT_RESIST_ITEM_SLOT_1: int",
    "  scripts:",
    "    newTurnItem:",
    "      - new: YSCRIPT_ITEMS_OF_RESISTANCE",
    "        offset: 3",
    "        code: |",
    "          itemRuleset.getTag itemResistCoeff Tag.ITEM_RESIST_TYPE_9;",
    "          itemRuleset.getTag itemResistMinimum Tag.ITEM_MINIMUM_RESIST_TYPE_9;",
    "          itemOwner.setTag Tag.UNIT_RESIST_ITEM_SLOT_1 1;",
    "",
  ].join("\n"),
});

const script = pack.extendedScripts?.YSCRIPT_ITEMS_OF_RESISTANCE;
eq(script != null, true, "the script is filed under its name");
eq(script?.hooks, ["newTurnItem"], "the hook it attaches to");
eq(script?.offsets, [3], "the offset it attaches at");
eq(script?.readsTags, ["ITEM_MINIMUM_RESIST_TYPE_9", "ITEM_RESIST_TYPE_9"], "the tags it reads");
eq(script?.writesTags, ["UNIT_RESIST_ITEM_SLOT_1"], "the tags it writes");
eq(
  pack.extendedScriptsByTag?.ITEM_RESIST_TYPE_9,
  ["YSCRIPT_ITEMS_OF_RESISTANCE"],
  "the tag index points back at the script",
);
eq(
  pack.extendedScriptsByTag?.UNIT_RESIST_ITEM_SLOT_1,
  ["YSCRIPT_ITEMS_OF_RESISTANCE"],
  "a written tag is indexed too",
);
eq(
  typeof script?.code === "string" && script.code.includes("Tag.ITEM_RESIST_TYPE_9"),
  true,
  "the script text is kept, so the page can show it",
);
eq(
  (pack.articles.YSCRIPT_ITEMS_OF_RESISTANCE?.sections ?? []).map((s) => s.id),
  ["EXTENDED_SCRIPTS"],
  "the script gets its own category section",
);

const tag = pack.scriptTags?.ITEM_RESIST_TYPE_9;
eq(tag != null, true, "the tag gets its own entry");
eq(tag?.declaredAs, ["RuleItem"], "the tag's declaration kind");
eq(tag?.scriptsReads, ["YSCRIPT_ITEMS_OF_RESISTANCE"], "the tag lists the script reading it");
eq(tag?.scriptsWrites, undefined, "no script writes this tag");
eq(tag?.items, ["STR_MASK"], "the tag lists the item carrying it");
eq(
  (pack.articles.ITEM_RESIST_TYPE_9?.sections ?? []).map((s) => s.id),
  ["SCRIPT_TAGS"],
  "the tag gets its own category section",
);
eq(
  (pack.scriptTags?.UNIT_RESIST_ITEM_SLOT_1?.scriptsWrites ?? []).length,
  1,
  "a written-only tag still gets a page",
);
eq(
  pack.scriptTags?.ITEM_MINIMUM_RESIST_TYPE_9?.items,
  ["STR_MASK"],
  "every tag the item carries is filed",
);

// The builtins ship no extended scripts, so they must stay empty rather than
// fail: the category only appears for packs that declare scripts.
const builtin = await testPack({ rul: "items:\n  - type: STR_PLAIN\n" });
eq(Object.keys(builtin.extendedScripts ?? {}), [], "no scripts, no entries");
eq(builtin.sections?.EXTENDED_SCRIPTS, undefined, "no scripts, no empty section");

report();
