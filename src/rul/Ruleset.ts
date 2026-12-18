import { emptyImg } from "../imgPlaceholders";
import * as util from "../util";
import { addAllIfNew, capital, gameRelativePath, getFlagEmoji } from "../util";
import { Article } from "./Article";
import {
  AlienDeployment,
  Armor,
  type Attack,
  Commendation,
  Craft,
  CraftWeapon,
  DamageType,
  Entry,
  EventEntry,
  EventScript,
  ExtendedScript,
  Facility,
  InventorySection,
  Item,
  Manufacture,
  MissionScript,
  Music,
  type RawEntry,
  Region,
  Research,
  ScriptTag,
  SimpleEntry,
  SoldierBonus,
  Soldiers,
  SoldierTransformation,
  StartingConditions,
  stampUid,
  UfoTrajectory,
  Unit,
  VoiceSet,
} from "./Entry";
import { computeResearchBottlenecks } from "./researchBottlenecks";
import { computeResearchExclusive } from "./researchExclusive";
import {
  computeResearchInterest,
  INTEREST_THRESHOLDS,
  type ResearchInterest,
} from "./researchInterest";
import { Section } from "./Section";
import { Sprite } from "./Sprite";

export let rul!: Ruleset;
export type SortFirstLastOptions = {
  first?: string[];
  last?: string[];
  exclude?: string[];
  sortBy?: (value: unknown) => string | number;
};
/**
 * One value of a parsed YAML file.
 *
 * A `rul` file is arbitrary nested data (see `loadYaml`): a table is a list of
 * blocks or a map keyed by id, a block is a map of fields, and a field is a
 * scalar, a list or a nested node. The schemas in `vscode-ruleset/schemas`
 * describe each table's fields, but the pedia reads them field by field as it
 * goes, so this recursive shape — rather than one type per table — is what the
 * merged ruleset is stored as.
 */
export type YamlValue =
  | string
  | number
  | boolean
  | null
  | YamlValue[]
  | { [key: string]: YamlValue };

/** A YAML mapping: a ruleset file, a table, or one entry block */
export type YamlObject = { [key: string]: YamlValue };

/** One parsed `rul` file: its top-level keys are the tables it declares */
export type RulFile = YamlObject;

/**
 * OXCE merge tags (`Mod.cpp` `AddTag`/`RemoveTag`): a field written as
 * `getOneFree: !add` appends to the inherited list instead of replacing it,
 * and `!remove` deletes the listed items (or map keys). `loadYaml` keeps
 * them as a one-key marker object so `combineModRuls` can apply them;
 * without the marker a later mod's short list would silently overwrite an
 * earlier mod's long one (XPiratez `STR_DATA_DISK_B` lost hundreds of free
 * blueprints to a one-item `!add` list). `!info` only logs in the game, so
 * it is unwrapped at parse time and never becomes a marker.
 */
export const ADD_MARKER = "__pediaAdd";
export const REMOVE_MARKER = "__pediaRemove";

/** Whether a parsed value is an `!add`/`!remove` marker holding `value` */
export function taggedValue(value: YamlValue | undefined): {
  kind: "add" | "remove";
  value: YamlValue;
} | null {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1) return null;
  if (keys[0] === ADD_MARKER) return { kind: "add", value: (value as YamlObject)[ADD_MARKER] };
  if (keys[0] === REMOVE_MARKER)
    return { kind: "remove", value: (value as YamlObject)[REMOVE_MARKER] };
  return null;
}

function isPlainObject(value: YamlValue | undefined): value is YamlObject {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function deepEqual(a: YamlValue | undefined, b: YamlValue | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return aKeys.length === bKeys.length && aKeys.every((key) => deepEqual(a[key], b[key]));
  }
  return false;
}

/**
 * A tagged value with nothing inherited behind it: `!add` starts from the
 * value itself, `!remove` from empty. Nested markers are unwrapped the
 * same way, so no marker survives into the merged ruleset.
 */
function resolveNoOld(value: YamlValue | undefined): YamlValue | undefined {
  const tagged = taggedValue(value);
  if (tagged) {
    if (tagged.kind === "remove")
      return Array.isArray(tagged.value) ? [] : isPlainObject(tagged.value) ? {} : undefined;
    return resolveNoOld(tagged.value);
  }
  if (Array.isArray(value)) return value.map((item) => resolveNoOld(item)) as YamlValue;
  if (isPlainObject(value)) {
    const out: YamlObject = {};
    for (const key of Object.keys(value)) out[key] = resolveNoOld(value[key]) as YamlValue;
    return out;
  }
  return value;
}

const NOT_TAGGED = Symbol("not-tagged");

/** Applies an `!add`/`!remove` marker to the inherited value, if it is one */
function applyTagged(
  oldValue: YamlValue | undefined,
  newValue: YamlValue,
): YamlValue | typeof NOT_TAGGED {
  const tagged = taggedValue(newValue);
  if (!tagged) return NOT_TAGGED;
  const added = tagged.value;
  if (tagged.kind === "add") {
    if (Array.isArray(oldValue) && Array.isArray(added)) return [...oldValue, ...added];
    if (isPlainObject(oldValue) && isPlainObject(added)) {
      const merged: YamlObject = { ...oldValue };
      for (const key of Object.keys(added)) merged[key] = resolveNoOld(added[key]) as YamlValue;
      // A nested marker under an `!add` map merges against the old nested
      // value instead of starting from empty
      for (const key of Object.keys(added)) {
        const inner = taggedValue(added[key]);
        if (inner) merged[key] = mergeValue(oldValue[key], added[key]);
      }
      return merged;
    }
    return resolveNoOld(added);
  }
  // `!remove`: a list deletes its items, a map deletes its keys (the game
  // writes the keys as a list, see `Mod.cpp` `LoadFuncEditable`)
  if (Array.isArray(oldValue)) {
    if (!Array.isArray(added)) return oldValue;
    return oldValue.filter((item) => !added.some((doomed) => deepEqual(item, doomed)));
  }
  if (isPlainObject(oldValue)) {
    const out: YamlObject = { ...oldValue };
    const keys = Array.isArray(added) ? added : isPlainObject(added) ? Object.keys(added) : [];
    for (const key of keys) delete out[key as string];
    return out;
  }
  return Array.isArray(added) ? [] : isPlainObject(added) ? {} : undefined;
}

/**
 * One field's merge, following the game's `loadHelper` dispatch: an
 * untagged value replaces (a plain nested map clears the old one), while
 * `!add`/`!remove` combine with what the earlier mods stated. A plain map
 * still walks its keys so a marker nested inside it is honoured.
 */
function mergeValue(oldValue: YamlValue | undefined, newValue: YamlValue): YamlValue | undefined {
  const applied = applyTagged(oldValue, newValue);
  if (applied !== NOT_TAGGED) return applied;
  if (isPlainObject(oldValue) && isPlainObject(newValue)) {
    const out: YamlObject = {};
    for (const key of Object.keys(newValue))
      out[key] = mergeValue(oldValue[key], newValue[key]) as YamlValue;
    return out;
  }
  if (Array.isArray(newValue)) return resolveNoOld(newValue);
  return resolveNoOld(newValue);
}

/** Two blocks of one entry: unmentioned fields survive, mentioned ones merge */
function mergeBlock(oldBlock: YamlObject, newBlock: YamlObject): YamlObject {
  const merged: YamlObject = { ...oldBlock };
  for (const key of Object.keys(newBlock)) {
    const value = mergeValue(oldBlock[key], newBlock[key]);
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}

type StringValue = [string, unknown];
export const defaultLanguage = "en-US";

export const obsTables: { [pck: string]: string } = {
  "BIGOBS.PCK": "big",
  "FLOOROB.PCK": "floor",
  "HANDOB.PCK": "hand",
  "BASEBITS.PCK": "base",
  "INTICON.PCK": "icon",
};

/**
 * A language's strings: the id a string is looked up by, and the string itself.
 *
 * `addToLng` keeps whatever a language file states, so a value can in principle
 * also be a number or an OXCE plural object; every reader in the pedia expects a
 * string, and the two packs checked only use strings.
 */
export type LangMap = { [id: string]: string };

/** Every language of a pack, keyed by language name; `icon` is the emoji map */
export type Langs = { [langName: string]: LangMap };

/** A mod's `metadata.yml`, with the fields the pedia reads named */
export type ModMeta = {
  id?: string;
  master?: string;
  isMaster?: boolean;
  active?: boolean;
  name?: string;
  version?: string;
  author?: string;
  description?: string;
  [key: string]: unknown;
};

export type Mod = {
  lng: Langs;
  meta: ModMeta;
  dir: string;
  /** The parsed `rul` files of the mod, straight from YAML and not yet merged */
  rul: RulFile[];
  /** The shared `common` folder: languages and resources used by every mod */
  common?: boolean;
  /** Files that came from the builtin mods rather than from the uploaded pack */
  builtin?: boolean;
  /**
   * Not one of the pack's own mods, but a base master the game loads underneath
   * one that is.
   *
   * The player can switch `xcom1` off and still keep an active total conversion
   * that names it as its master — the shipped X-Piratez `options.cfg` does
   * exactly that — and the game loads such a master anyway, because the chain
   * expansion in `FileMap::setup` walks from every *enabled* mod up through its
   * masters. These mods are in the ruleset for that reason alone, so the pedia
   * must not present them as part of what the player chose.
   */
  dependency?: boolean;
};

/**
 * The processed ruleset a `Ruleset` is built from: the shape the database
 * stores and an exported page carries.
 */
export type ProcessedRuleset = {
  mods?: Mod[];
  langs?: Langs;
  /** Relative resource path (lowercased) -> full archive path */
  resources?: { [rel: string]: string };
  /**
   * Ids of the mods the player switched off, as the pack's `user/options.cfg`
   * says. Absent when everything is on, which is what a pack that was never
   * played looks like, so the payload keeps its usual shape.
   */
  disabled?: string[];
};

/**
 * The mod an uploaded pack is about: the deepest master, i.e. the one that
 * itself chains to a base master, not the base game it sits on. A pack that is
 * just one mod on its own (no master anywhere) still needs a name: use its own
 * metadata, skipping the builtin mods and `common`, which belong to XPedia
 * rather than to the uploaded pack. If several qualify, the one with the most
 * rules is the one the pack is about.
 *
 * Used for the navbar title and for the exported page's `<title>`, so both
 * agree on the pack's name.
 */
export function mainMod(mods: Mod[]): Mod | undefined {
  const masters = mods.filter((m) => m.meta?.isMaster);
  const chained = masters.filter(
    (m) => m.meta?.master && mods.some((o) => (o.meta?.id ?? o.dir) === m.meta?.master),
  );
  const master = (chained.length ? chained : masters).slice(-1)[0];
  if (master) return master;

  const own = mods
    .filter((m) => !m.common && !/^mods[/\\]/i.test(m.dir) && m.meta?.name)
    .sort((a, b) => (b.rul?.length ?? 0) - (a.rul?.length ?? 0));
  return own[0];
}

/** `[key, value]` pairs for the named fields, in the given order */
function orderedFilteredEntries(item: object, fields?: string[]): StringValue[] {
  if (item == null) return [];
  const record = item as { [key: string]: unknown };
  return fields
    ? fields
        .map((key) => (record[key] != null ? ([key, record[key]] as StringValue) : null))
        .filter((v) => v != null)
    : [];
}

/**
 * Sorts item's keys, putting "first" first, "last" last, excluding "exclude" and using "sortBy" function
 * returns lists of key-value pairs
 * "misc" in return is everything that is not "first" or "last"
 */
export function sortFirstLast(
  item: object,
  options: SortFirstLastOptions = {},
): {
  first: StringValue[];
  misc: StringValue[];
  last: StringValue[];
  exclude: StringValue[];
  all: StringValue[];
} {
  if (item == null) return { all: [], first: [], misc: [], last: [], exclude: [] };

  if (options.exclude) {
    if (options.first) options.first = util.exclude(options.first, options.exclude);
    if (options.last) options.last = util.exclude(options.last, options.exclude);
  }

  const first = orderedFilteredEntries(item, options.first);
  const last = orderedFilteredEntries(item, options.last);
  const exclude = orderedFilteredEntries(item, options.exclude);
  const special = new Set([
    ...(options.first || []),
    ...(options.last || []),
    ...(options.exclude || []),
    "id",
    "list",
    "name",
    "collection",
  ]);
  let misc: StringValue[] = Object.entries(item).filter(([k]) => !special.has(k));
  const sortBy = options.sortBy;
  if (sortBy) {
    misc = misc.sort((a, b) => (sortBy(a[1]) > sortBy(b[1]) ? 1 : -1));
  } else {
    misc = misc.sort((a, b) => comparator(a[0], b[0]));
  }
  const all: StringValue[] = [...first, ...misc, ...last];
  return { first, misc, last, exclude, all };
}

export class Search {
  /**
   * Two lowercase haystacks per article (id, type, title, text):
   *
   * - `exact`: runs of whitespace and `_` collapsed to one space, punctuation
   *   kept. A query matches when the *complete query line* appears in it as
   *   a substring, case-insensitive — so `ead or` finds "Read Or Die", but
   *   `read or` no longer matches "ready for the trip".
   * - `plain`: the same, with every run of non-letters/numbers also folded to
   *   one space. This is the broad view used when the line itself carries
   *   special symbols.
   *
   * Search is two passes. The broad pass looks for the plain phrase (symbols
   * ignored on both sides), so `superior?` behaves like `superior` and
   * `x-com` behaves like `x com`. The narrowing pass then keeps only those
   * candidates whose `exact` still contains the line as written, if any;
   * when none do (e.g. the wrong symbol was typed), the broad set stands, so
   * punctuation never turns a hit into a miss. That is exactly what
   * `js-worker-search` (ALL_SUBSTRINGS mode) approximated by requiring every
   * word, at 3k articles a linear scan over precomputed strings is
   * sub-millisecond, so no inverted index — and no CommonJS dependency
   * whose default export is not a constructor under some bundlers — is
   * needed.
   *
   * Folding `_` is what lets `read_or` find the id `READ_OR_DIE`: the id is
   * folded the same way, so no query form needs a second lookup.
   *
   * A research alias (a `lookup` entry such as the `?`-marked prereq topics)
   * displays its lookup topic's title, so the raw label is indexed too: a
   * query for `superior?` can only narrow to the alias when the `?` is in
   * the searchable text.
   */
  private haystacks: [id: string, exact: string, plain: string][] = [];

  private static foldText(value: string): string {
    return (
      value
        .toLowerCase()
        // `Article.text` carries `<br/>` for each `{NEWLINE}`, so a phrase
        // spanning a line break would otherwise contain the tag. A break
        // is whitespace to the reader, fold it to a space like the rest.
        .replace(/<br\s*\/?>/g, " ")
        .replace(/[\s_]+/g, " ")
        .trim()
    );
  }

  private static foldSymbols(value: string): string {
    return value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  constructor() {
    for (const a of Object.values(rul.articles)) {
      // The fields are looked up by name: `title` and `text` are getters, and a
      // pack may add others
      const fields = a as unknown as { [key: string]: unknown };
      // The label as translated, beside the display title: an alias article
      // (research `lookup`) shows its topic's title, but the raw string still
      // carries marks such as a prereq's `?` that a search line may quote.
      const values = ["id", "type", "title", "text"].map((key) => String(fields[key]));
      const exact = Search.foldText([...values, rul.tr(a.id) ?? ""].join(" "));
      this.haystacks.push([a.id, exact, Search.foldSymbols(exact)]);
    }
  }

  async findArticles(query: string) {
    const phrase = Search.foldText(query);
    const plain = Search.foldSymbols(phrase);
    if (plain.length === 0) {
      if (phrase.length === 0) return this.haystacks.map(([id]) => id);
      // A line of symbols only (e.g. `???`): there is nothing to ignore, so
      // the exact line is all there is to look for.
      return this.haystacks.filter(([, exact]) => exact.includes(phrase)).map(([id]) => id);
    }
    const broad = this.haystacks.filter(([, , text]) => text.includes(plain));
    if (phrase === plain) return broad.map(([id]) => id);
    const narrow = broad.filter(([, exact]) => exact.includes(phrase));
    return (narrow.length ? narrow : broad).map(([id]) => id);
  }
}

export class Service {
  /**
   * The service's lists, added by `Service.add`: `canBuy`, `allowsBuilding` and
   * so on hold the ids of what the service offers.
   */
  /** Service name -> ids of what it offers, see `Service.add`; `id` is the name */
  [list: string]: string[] | string;

  constructor(public id: string) {
    Article.create(id, "SERVICES");
  }

  static add(prop: string, id: string, entries?: string[]) {
    if (entries) {
      for (const s of entries) {
        if (!(s in rul.baseServices)) rul.baseServices[s] = new Service(s);
        if (!(prop in rul.baseServices[s])) rul.baseServices[s][prop] = [];
        (rul.baseServices[s][prop] as string[]).push(id);
      }
    }
  }
}

export default class Ruleset {
  articles: { [key: string]: Article } = {};
  articlesOrder: Article[] = [];
  sections: { [key: string]: Section } = {};
  sectionsOrder: Section[] = [];
  typeSectionsOrder: Section[] = [];
  sprites: { [key: string]: Sprite } = {};
  /** The merged ruleset blocks, keyed by table and then by entry id */
  raw: { [category: string]: YamlValue } = {};
  search: { [key: string]: Search } = {};
  ourArmors: string[] = [];
  items: { [key: string]: Item } = {};
  categories: { [key: string]: string[] } = {};
  manufactureCategories: { [key: string]: string[] } = {};
  armors: { [key: string]: Armor } = {};
  units: { [key: string]: Unit } = {};
  crafts: { [key: string]: Craft } = {};
  facilities: { [key: string]: Facility } = {};
  enviroEffects: { [key: string]: Entry } = {};
  craftWeapons: { [key: string]: CraftWeapon } = {};
  weaponTypes: { [key: string]: Entry } = {};
  itemTypes: { [key: string]: Entry } = {};
  stats: { [key: string]: Entry } = {};
  battleTypes: { [key: string]: Entry } = {};
  countries: { [key: string]: Entry } = {};
  damageTypes: { [key: string]: DamageType } = {};
  voiceSets: { [key: string]: VoiceSet } = {};
  research: { [key: string]: Research } = {};
  /**
   * Points of interest per research topic (see `researchInterest.ts`), kept
   * only for topics worth showing in the `RESEARCH` page's view switch: a
   * shortcut skipping `INTEREST_THRESHOLDS.shortcutValue` or more
   * prerequisites, a free-grant pool of that many topics, a prerequisite
   * chain that deep, a dependency cycle, or a dependency list that wide.
   * Separate from the entries on purpose — these are page views, not article
   * rows.
   */
  researchInterest: { [key: string]: ResearchInterest } = {};
  soldierBonuses: { [key: string]: Entry } = {};
  commendations: { [key: string]: Commendation } = {};
  soldierTransformation: { [key: string]: SoldierTransformation } = {};
  soldiers: { [key: string]: Soldiers } = {};
  alienDeployments: { [key: string]: AlienDeployment } = {};
  alienRaces: { [key: string]: Entry } = {};
  manufacture: { [key: string]: Manufacture } = {};
  startingConditions: { [key: string]: StartingConditions } = {};
  events: { [key: string]: EventEntry } = {};
  eventScripts: { [key: string]: EventScript } = {};
  missionScripts: { [key: string]: MissionScript } = {};
  /** Yankee/extended scripts (`extended.scripts`) by script name: the `new:`
   * blocks the pack's script logic lives in. The engine runs them from hooks
   * (`newTurnItem`, `hitUnit`, …), never from the entry they name. */
  extendedScripts: { [key: string]: ExtendedScript } = {};
  /** One article per script tag (`Tag.*` name), the union of the tags packs
   * declare, write in scripts and set on items/armors. Backlinks (`items`,
   * `armors`, `scriptsReads`, `scriptsWrites`) are filled by `crosslink`. */
  scriptTags: { [key: string]: ScriptTag } = {};
  /** Tag name -> ids of extended scripts that read or write it, so a tag on an
   * item/armor page can point at the script that gives it meaning. */
  extendedScriptsByTag: { [tag: string]: string[] } = {};
  alienMissions: { [key: string]: Entry } = {};
  /**
   * The tech level each spawn die value (`RNG::generate(0,9)`) rolls to, per
   * tech level: `alienItemLevels[techLevel][die] = itemLevel`, see
   * `BattlescapeGenerator`. Kept as numbers (a list of lists), not entries,
   * so `combineModRuls` cannot file it — see `parseRuls`.
   */
  alienItemLevels: number[][] = [];
  /**
   * The global per-difficulty tables: file-root arrays indexed by difficulty
   * (0 Beginner .. 4 Superhuman), plus the `difficultyCoefficientOverrides`
   * settings, also per difficulty. Like `alienItemLevels` they are read from
   * the mods rather than `this.raw`, where the merge drops bare arrays.
   * The last mod that states a key wins, the way the engine's `tryRead`
   * replaces the whole table.
   */
  difficultyData: {
    arrays: { [key: string]: number[] };
    overrides: { [key: string]: number[] };
    starting?: number;
    demigod?: boolean;
  } = { arrays: {}, overrides: {} };
  ufos: { [key: string]: Entry } = {};
  /**
   * Globe texture id -> the site deployments that texture can roll.
   *
   * A mission with no `siteType` fights whatever its area's texture rolls
   * (`AlienMission::spawnMissionSite`), which is how the climate variants of
   * a location (`STR_LOC_COMMS_TOWER_COLD` and friends) reach the deployment
   * table at all. Textures live in the `globe` node, so the merge files them
   * under `raw.globe.textures` and this is the parsed lookup over them.
   */
  textures: { [key: string]: { deployments?: { [deployment: string]: number } } } = {};
  regions: { [key: string]: Region } = {};
  ufoTrajectories: { [key: string]: UfoTrajectory } = {};
  /** Cache for `missionsIn`, built on first use: packs take thousands of lookups */
  private _missionReach?: Map<string, Set<string>>;
  terrains: { [key: string]: Entry } = {};
  mapScripts: { [key: string]: Entry } = {};
  obs = { big: [], floor: [], hand: [], base: [], icon: [] } as { [id: string]: Sprite[] };
  /** Relative resource path (lowercased) -> full archive path, see `getFilePath` */
  resourceMap: { [rel: string]: string } = {};
  /**
   * Sound slot -> game-root path, per CAT file.
   *
   * A slot number is only unique within its CAT file, so `55` in BATTLE.CAT and
   * `55` in GEO.CAT are different sounds. Only the slots a mod replaces are
   * known by path; every other sound is still inside the pack's CAT archive,
   * which the pedia does not unpack.
   */
  sounds: { [cat: string]: { [slot: string]: string } } = {};
  /** Music id -> track, see `Music`. A lookup, not a set of articles */
  musics: { [id: string]: Music } = {};
  config: unknown;
  baseServices: { [key: string]: Service } = {};
  redirect: { [key: string]: string } = {};
  attacks: Attack[] = [];

  itemFields = new Set<string>();
  unitFields = new Set<string>();

  /** Metadata of the mod the pack is about, see `mainMod` */
  meta: ModMeta = {};
  lang: LangMap = {};
  langs: Langs = {};
  /** The mods of the loaded pack, in merge order */
  mods: Mod[] = [];
  langName: string | null = null;
  langNames: string[] = [];
  /** Language names already run through `convertLang` */
  convertedLangs: { [langName: string]: boolean } = {};

  /**
   * Cache of the duplicate-translation index over the active language: the
   * exact string a key translates to, and every other key with the very same.
   * Rebuilt whenever the active language changes (`selectLang` replaces
   * `this.lang`, so a stale index would describe another language's lines).
   */
  sameTranslationIndex: { lang: LangMap; byValue: Map<string, string[]> } | null = null;

  constructor(processed?: ProcessedRuleset) {
    rul = this;
    if (processed) this.loadProcessedMods(processed);
  }

  tr(str?: string | null | undefined, props?: { capital?: boolean; icon?: string }) {
    const bigSnakeCase = /^[A-Z0-9_]+$/;
    if (str == null) return null;

    if (str in rul.lang) {
      str = rul.lang[str];
      str = stripPediaMarkup(str);
    } else if (typeof str === "string") {
      if (props?.icon && props?.icon !== "none") str = null;
      else {
        if (str.substr(0, 4) === "STR_") str = str.substr(4);

        if (str.match(bigSnakeCase)) str = str.replace(/_/g, " ");

        str = str.replace(/([a-z])([A-Z])/g, "$1 $2");
        // A derived label has no translation to preserve, so `capital` still
        // normalises it to lower case; a translated one keeps its own capitals
        // such as "TU" and "CQC"
        if (props?.capital) str = str.toLowerCase();
      }
    }

    if (props?.capital) str = capital(str);

    return str;
  }

  /**
   * Other keys that translate to exactly what `key` translates to, in file
   * order — the tooltip's "also translated as" list. `tip_` keys hold tooltip
   * texts, never a label a page could show, so they are not grouped; a key
   * with no twin, or absent from the language, returns `undefined`.
   */
  sameTranslation(key: string): string[] | undefined {
    if (key == null || !(key in this.lang)) return undefined;
    const value = this.lang[key];
    if (value == null || value === "" || value === key) return undefined;
    if (this.sameTranslationIndex?.lang !== this.lang) {
      const byValue = new Map<string, string[]>();
      for (const [other, text] of Object.entries(this.lang)) {
        if (other.startsWith("tip_")) continue;
        if (text == null || text === "" || text === other) continue;
        const list = byValue.get(text);
        if (list) list.push(other);
        else byValue.set(text, [other]);
      }
      this.sameTranslationIndex = { lang: this.lang, byValue };
    }
    const twins = this.sameTranslationIndex.byValue.get(value) ?? [];
    const others = twins.filter((other) => other !== key);
    return others.length > 0 ? others : undefined;
  }

  addCategory(catName: string, id: string, where?: { [cat: string]: string[] }) {
    if (where == null) where = rul.categories;
    const cat = where[catName] || [];
    if (!cat.includes(id)) cat.push(id);
    where[catName] = cat;
  }

  damageTypeName(type: number) {
    return this.lang[damageTypes[type]];
  }

  /**
   * The file a sound slot names, or `null` when the pack does not replace it.
   *
   * Sound slots live inside a `.CAT` archive that the pedia does not unpack, so
   * only a slot a mod replaces with `extraSounds` has a path at all. The CAT is
   * chosen by the field the slot came from: BATTLE.CAT for battlescape sounds,
   * GEO.CAT for the few geoscape ones.
   */
  sound(id: number, cat = "BATTLE.CAT") {
    return this.sounds[cat]?.[id] ?? null;
  }

  /**
   * The regions a UFO flight path can actually be drawn in.
   *
   * A waypoint's first number indexes the `missionZones` of one region, so the
   * path means nothing without a region to read it against. The engine decides
   * that region at runtime, at the moment `GeoscapeState` launches a mission:
   *
   * - a mission script that names regions (`regionWeights`) dictates one;
   * - otherwise the strategy picks from its own table, which in practice is
   *   every region that declares a `regionWeight`.
   *
   * That is the rule this mirrors, once per script that selects a mission flying
   * this path. Regions that do not have enough zones for the path are dropped,
   * because the game would never draw the path there either.
   */
  regionsFor(trajectory: string | UfoTrajectory) {
    const path = typeof trajectory === "string" ? this.ufoTrajectories?.[trajectory] : trajectory;
    if (!path) return [];

    const chosen = new Set<string>();
    for (const mission of this.missionsFlying(path.uid))
      for (const script of this.scriptsSelecting([mission])) {
        const weights = this.missionScripts?.[script]?.regionWeights;
        const names = regionNamesOf(weights);
        if (names.size) for (const name of names) chosen.add(name);
        // No script-level choice means the engine falls back to the table of
        // weighted regions, so every one of those is a possibility
        else for (const region of this.weightedRegions()) chosen.add(region);
      }

    // A path nothing selects any more is still a real path; fall back to the
    // zones alone rather than showing a page that cannot draw anything
    if (!chosen.size) for (const region of this.weightedRegions()) chosen.add(region);

    return [...chosen]
      .map((id) => this.regions?.[id])
      .filter((region) => path.fits(region))
      .sort((a, b) => a.uid.localeCompare(b.uid));
  }

  /** Regions the strategy may pick a mission in: the ones with a weight */
  weightedRegions() {
    return Object.values(this.regions ?? {})
      .filter((region) => region.regionWeight != null && region.regionWeight > 0)
      .map((region) => region.uid);
  }

  /** Ids of the alien missions whose waves fly this trajectory */
  missionsFlying(trajectory: string) {
    const out: string[] = [];
    for (const mission of Object.values(this.alienMissions ?? {}))
      for (const wave of (mission.waves as { trajectory?: string }[] | undefined) ?? [])
        if (wave?.trajectory === trajectory) {
          out.push(mission.uid);
          break;
        }
    return out;
  }

  /** Ids of the mission scripts that can launch one of these missions */
  scriptsSelecting(missions: string[]) {
    const wanted = new Set(missions),
      out: string[] = [];
    for (const script of Object.values(this.missionScripts ?? {}))
      for (const mission of regionNamesOf(script.missionWeights))
        if (wanted.has(mission)) {
          out.push(script.uid);
          break;
        }
    return out;
  }

  /**
   * The flight paths a region's own missions send, in the order the region's
   * missions are listed.
   *
   * The paths are the ones the region's missions actually fly, taken from their
   * waves. That is a different set from `UfoTrajectory.fits`'s: North America in
   * XFiles passes the structural test for forty-two paths and its missions fly
   * sixteen, so a picture drawn from `fits` alone showed lines belonging to no
   * flight there.
   *
   * One filter is still applied, and it is about drawing rather than about truth:
   * a path the region does not have the zones for cannot be placed on its map.
   * XFiles' one-zone event regions (`REGION_SILO_ATTACK` and friends) have their
   * missions name `P1` and `P7`, which visit zones that region does not have; the
   * flight is real, the picture of it is impossible.
   */
  flightsIn(region: string | Region) {
    const target = typeof region === "string" ? this.regions?.[region] : region;
    if (!target) return [];

    const seen = new Set<string>(),
      out: UfoTrajectory[] = [];
    for (const { mission } of this.missionsIn(target))
      for (const wave of (this.alienMissions?.[mission]?.waves as
        | { trajectory?: string; ufo?: string }[]
        | undefined) ?? []) {
        const id = wave?.trajectory;
        const path = id && this.ufoTrajectories?.[id];
        if (!path || seen.has(path.uid) || !path.fits(target)) continue;
        seen.add(path.uid);
        out.push(path);
      }
    return out;
  }

  /**
   * The mission scripts that can launch a mission in `region`.
   *
   * The engine chooses the region and the mission separately, and the region
   * choice has two routes that are worth spelling out:
   *
   * - a script names regions with `regionWeights`;
   * - a script that names none falls back to the strategy's weighted table, which
   *   in practice is every region declaring a `regionWeight`.
   *
   * The second route makes almost every script a candidate for every weighted
   * region — in XFiles a single unnamed script puts its mission in every weighted
   * region at once — so `missionsIn` counts how many regions can host each mission
   * rather than claiming a region has a long list of its own.
   */
  private missionScriptsFor(region: Region) {
    const weighted = region.regionWeight != null && region.regionWeight > 0;
    const out: MissionScript[] = [];
    for (const script of Object.values(this.missionScripts ?? {})) {
      const names = regionNamesOf(script.regionWeights);
      if (names.has(region.uid) || (weighted && !names.size)) out.push(script);
    }
    return out;
  }

  /**
   * The alien missions that can appear in `region`, with how many regions share
   * each one.
   *
   * `regionCount` counts the regions that can host a mission at all, which is what
   * makes the list useful: a mission one region alone can spawn is the reason to
   * read that region's page, while one that half the world can spawn is
   * background. The count is over the whole pack, so a page can say "only here".
   *
   * Every region's reachable missions are needed for the counts, so they are built
   * once per pack rather than per region: a page asks this on every visit, and a
   * pack with a hundred and seventy regions would otherwise walk every script a
   * hundred and seventy times.
   */
  missionsIn(region: string | Region) {
    const target = typeof region === "string" ? this.regions?.[region] : region;
    if (!target) return [];

    const reach = this.missionReach();
    const counts = new Map<string, number>();
    for (const missions of reach.values())
      for (const id of missions) counts.set(id, (counts.get(id) ?? 0) + 1);

    const out: { mission: string; regionCount: number }[] = [];
    for (const id of reach.get(target.uid) ?? [])
      out.push({ mission: id, regionCount: counts.get(id) ?? 1 });
    // Rarest first, so the missions that distinguish the region lead; ties keep
    // a stable, predictable order rather than the pack's own
    return out.sort((a, b) => a.regionCount - b.regionCount || a.mission.localeCompare(b.mission));
  }

  /** Each region's reachable missions, built once per pack, since `missionsIn` sweeps every script */
  private missionReach() {
    if (!this._missionReach) {
      const reach = new Map<string, Set<string>>();
      for (const region of Object.values(this.regions ?? {})) {
        const missions = new Set<string>();
        for (const script of this.missionScriptsFor(region))
          for (const mission of regionNamesOf(script.missionWeights)) missions.add(mission);
        reach.set(region.uid, missions);
      }
      this._missionReach = reach;
    }
    return this._missionReach;
  }

  /**
   * The regions an alien mission can start in.
   *
   * This inverts `missionsIn`: the engine picks the region and the mission in
   * the same two steps, so the missions one region can host and the regions
   * one mission can appear in are the same relation read from either end. The
   * region's own `missionWeights` are a second route the script walk does not
   * cover: `AlienStrategy` also offers every mission the region names there,
   * so a mission only its region's table names is hosted only there.
   *
   * A mission's site zone is an index into the region's `missionZones`, so
   * this list is what the mission page draws its site-zone map against: the
   * same number marks a different place in each region, and only the union
   * over every region that can host the mission shows where the site can be.
   */
  regionsForMission(mission: string | Entry) {
    const id = typeof mission === "string" ? mission : mission?.uid;
    if (!id) return [];

    const reach = this.missionReach();
    return Object.values(this.regions ?? {})
      .filter((region) => reach.get(region.uid)?.has(id) || regionMissionIds(region).has(id))
      .sort((a, b) => a.uid.localeCompare(b.uid));
  }

  /** Sprite from one of the obs tables (BIGOBS.PCK etc). Returns the asset path,
   * or the transparent placeholder when this ruleset has no such sprite.
   * The item fields name their table after the field itself (`floorSprite`,
   * `handSprite`), while `obs` is keyed by the short table name, so both
   * spellings are accepted here. */
  obsSprite(type: string, num: number) {
    const table = type === "floorSprite" || type === "handSprite" ? type.slice(0, -6) : type;
    const path = (this.obs[table] || [])[num]?.path;
    return path || emptyImg;
  }

  convertLang(langName: string) {
    if (this.convertedLangs[langName]) return false;

    let lang = this.langs[langName];

    if (lang == null || lang.ALREADYCONVERTED) return;
    lang.ALREADYCONVERTED = "true";

    if (langName === defaultLanguage)
      lang = {
        ...{
          dependencies: "STR_DEPENDS_ON",
          seeAlso: "STR_ITEM_REQUIRED",
          requiresBaseFunc: "STR_SERVICES_REQUIRED",
          getForFreeFrom: "STR_GET_FOR_FREE_FROM",
          requiredTogetherFor: "STR_LEADS_TO",
          unlocks: "STR_UNLOCKS",
          disables: "STR_DISABLES",
          getOneFree: "STR_GIVES_ONE_FOR_FREE",
          manufacture: "STR_REQUIRED_BY",
          randomProducedItems: "STR_RANDOM_PRODUCTION_DISCLAIMER",
          cost: "STR_COST",
        },
        ...lang,
      };

    this.convertedLangs[langName] = true;
    return true;
  }

  /** Calls the respective class constructor for the entry */
  parseType(type: string, klass?: new (raw: RawEntry, collection?: string) => Entry) {
    for (const data of Object.values(this.raw[type] ?? {}) as RawEntry[]) {
      // The constructor registers the entry on `rul`; the value itself is unused
      new (klass || SimpleEntry)(data, type);
    }
  }

  /**
   * Builds the `extendedScripts` collection from the mods' `extended.scripts`
   * blocks: one entry per script name (`new: YSCRIPT_…`), carrying the hooks
   * and offsets it attaches to, the `Tag.*` names its code reads or writes,
   * and the code itself. A name a later mod re-uses merges (hooks, offsets
   * and tags union; a second code is kept after the first, under its hook),
   * the way the engine appends attachments.
   */
  parseExtendedScripts(mods: Mod[]) {
    type Acc = {
      hooks: Map<string, number | undefined>;
      reads: Set<string>;
      writes: Set<string>;
      codes: { hook: string; code: string }[];
    };
    const acc = new Map<string, Acc>();
    const at = (name: string): Acc => {
      let a = acc.get(name);
      if (!a) {
        a = { hooks: new Map(), reads: new Set(), writes: new Set(), codes: [] };
        acc.set(name, a);
      }
      return a;
    };
    const tagIn = (text: string, into: Set<string>) => {
      for (const m of text.matchAll(/\bTag\.([A-Za-z0-9_]+)/g)) into.add(m[1]);
    };
    /** Tag name -> rule kinds it is declared for */
    const declaredTags = new Map<string, Set<string>>();
    for (const mod of mods) {
      for (const file of mod.rul) {
        const extended = file?.extended as YamlObject | undefined;
        if (extended == null || typeof extended !== "object") continue;
        const declared = extended.tags as YamlObject | undefined;
        if (declared != null && typeof declared === "object" && !Array.isArray(declared)) {
          for (const ruleKind of Object.keys(declared)) {
            const table = declared[ruleKind];
            if (table == null || typeof table !== "object" || Array.isArray(table)) continue;
            for (const tag of Object.keys(table)) {
              let kinds = declaredTags.get(tag);
              if (!kinds) {
                kinds = new Set();
                declaredTags.set(tag, kinds);
              }
              kinds.add(ruleKind);
            }
          }
        }
        const scripts = extended.scripts as YamlObject | undefined;
        if (scripts == null || typeof scripts !== "object" || Array.isArray(scripts)) continue;
        for (const hook of Object.keys(scripts)) {
          const blocks = scripts[hook];
          if (!Array.isArray(blocks)) continue;
          for (const block of blocks) {
            if (block == null || typeof block !== "object" || Array.isArray(block)) continue;
            const b = block as YamlObject;
            const name =
              (typeof b.new === "string" && b.new) || (typeof b.name === "string" && b.name) || "";
            if (!name) continue;
            const a = at(name);
            if (!a.hooks.has(hook)) a.hooks.set(hook, undefined);
            if (b.offset != null) a.hooks.set(hook, Number(b.offset));
            const code = typeof b.code === "string" ? b.code : "";
            if (code && !a.codes.some((c) => c.code === code)) a.codes.push({ hook, code });
            const named = new Set<string>();
            for (const line of code.split("\n")) {
              if (/\bgetTag\b/.test(line)) tagIn(line, a.reads);
              if (/\bsetTag\b/.test(line)) tagIn(line, a.writes);
              tagIn(line, named);
            }
            // A tag the script only names (a comparison, …) without a get/set
            // still belongs to the read set; a written one does not.
            for (const tag of named) if (!a.writes.has(tag)) a.reads.add(tag);
          }
        }
      }
    }
    for (const [tag, kinds] of declaredTags) {
      if (!this.scriptTags[tag]) new ScriptTag({ uid: tag, declaredAs: [...kinds].sort() });
      else {
        const kinds2 = new Set([...(this.scriptTags[tag].declaredAs ?? []), ...kinds]);
        this.scriptTags[tag].declaredAs = [...kinds2].sort();
      }
    }
    for (const [name, a] of acc) {
      const hooks = [...a.hooks.keys()].sort();
      new ExtendedScript({
        uid: name,
        hooks,
        offsets: hooks.map((h) => a.hooks.get(h)),
        readsTags: [...a.reads].sort(),
        writesTags: [...a.writes].sort(),
        code: a.codes
          .map((c) => (a.codes.length > 1 ? `# ${c.hook}\n${c.code}` : c.code))
          .join("\n\n"),
      });
      for (const tag of [...a.reads, ...a.writes]) {
        let list = this.extendedScriptsByTag[tag];
        if (!list) {
          list = [];
          this.extendedScriptsByTag[tag] = list;
        }
        if (!list.includes(name)) list.push(name);
      }
    }
    for (const list of Object.values(this.extendedScriptsByTag)) list.sort();
  }

  /**
   * Builds the `musics` lookup without giving each track an article.
   *
   * A track has no stats worth a page, and 71 of them would add a section of
   * near-empty articles. It is a lookup table, so it is filled directly.
   */
  parseMusics() {
    this.musics = {};
    for (const [id, raw] of Object.entries(this.raw.musics ?? {}) as [string, YamlValue][]) {
      if (raw == null || typeof raw !== "object" || Array.isArray(raw)) continue;
      this.musics[id] = new Music(
        id,
        raw as unknown as {
          name?: string;
          catPos?: number | string;
          normalization?: number | string;
        },
      );
    }
  }

  deleteModDirs() {
    for (const tableKind in this.raw)
      if (Array.isArray(this.raw[tableKind]))
        for (const table of this.raw[tableKind] as YamlValue[]) {
          if (table != null && typeof table === "object" && "modDir" in table)
            delete (table as YamlObject).modDir;
        }
  }

  /** Merges every mod's ruleset blocks, keyed by category and then by entry id */
  combineModRuls(mods: Mod[]) {
    const rul: { [category: string]: { [id: string]: YamlValue } } = {};
    for (const mod of mods) {
      for (const file of mod.rul) {
        for (const categoryName in file) {
          rul[categoryName] ||= {};
          const category = rul[categoryName];
          const rawCategory = file[categoryName];
          if (Array.isArray(rawCategory)) {
            for (const data of rawCategory) {
              if (data == null || typeof data !== "object" || Array.isArray(data)) continue;
              const block = data as YamlObject;
              // Stamped here, before the block is merged or filed, so the guess
              // is made once and the merge key, the entry id and the `uid` the
              // block carries are one value
              const id = stampUid(categoryName, block);
              // A block that names nothing cannot be merged into the table: it
              // would land under an empty key and the next such block would
              // overwrite it
              if (!id) continue;
              if (block.delete) {
                delete category[id];
                continue;
              }
              const old = category[id];
              if (!old) {
                category[id] = data;
              } else {
                // A repeat of the same id merges field by field, honouring
                // the game's own `!add`/`!remove` tags (`mergeValue`): a
                // later mod's `!add` list appends to the inherited one
                // instead of replacing it.
                if (Array.isArray(data)) {
                  category[id] = [...(old as YamlValue[]), ...data];
                } else {
                  category[id] = mergeBlock(old as YamlObject, block);
                }
              }
            }
          } else {
            // The object form is keyed by id already, so the key is the uid. Only
            // real entry tables are stamped: `ufopaedia`, `globe` and the other
            // object-form singletons are not table rows and have no addressable
            // identity to carry.
            if (
              categoryName in entryConstructors &&
              rawCategory != null &&
              typeof rawCategory === "object"
            )
              for (const id in rawCategory) {
                const block = (rawCategory as YamlObject)[id];
                if (
                  block != null &&
                  typeof block === "object" &&
                  !Array.isArray(block) &&
                  !(block as YamlObject).uid
                )
                  stampUid(categoryName, Object.assign(block as YamlObject, { uid: id }));
                // The object form repeats an id the same way the list form
                // does, so it merges instead of replacing — a later mod's
                // `!add` field appends to what the earlier mods stated.
                const old = category[id];
                if (old && isPlainObject(old) && isPlainObject(block as YamlValue)) {
                  (rawCategory as YamlObject)[id] = mergeBlock(old, block as YamlObject);
                }
              }
            Object.assign(category, rawCategory as object);
          }
        }
      }
    }
    return rul;
  }

  parseRuls(mods: Mod[]) {
    this.raw = this.combineModRuls(mods);

    // The world map used to be a generated page under a `WORLD_MAP` category,
    // declared here and in the builtin ruleset. It is now drawn at the bottom of
    // the Countries page, so neither exists any more, and nothing is registered
    // for it. A pack that declares its own `WORLD_MAP` article keeps it: that is
    // the pack's content, and the builtins do not override a modpack.

    // `alienItemLevels`, like `extraSounds`, is read from the mods rather
    // than from `this.raw`: the merge files only entry blocks (objects) and
    // object-form singletons, so a list of lists like this one is dropped
    // there. The last mod that declares it wins, the way the engine's
    // `tryRead` replaces the whole table.
    this.alienItemLevels = [];
    for (const mod of mods) {
      for (const file of mod.rul) {
        const declared = file?.alienItemLevels;
        if (!Array.isArray(declared)) continue;
        const rows: number[][] = [];
        for (const row of declared) {
          if (!Array.isArray(row) || row.length === 0) continue;
          const values = row.map(Number).filter((n) => Number.isFinite(n));
          if (values.length > 0) rows.push(values);
        }
        if (rows.length > 0) this.alienItemLevels = rows;
      }
    }

    // The global per-difficulty tables, read from the mods for the same
    // reason as `alienItemLevels`. `startingDifficulty` and
    // `difficultyDemigod` are scalars, so they ride along: they say which
    // difficulty a new game starts at and whether demigod rules apply.
    const difficultyArrays = [
      "difficultyCoefficient",
      "aimAndArmorMultipliers",
      "aimMultipliers",
      "armorMultipliers",
      "armorMultipliersAbs",
      "sellPriceCoefficient",
      "buyPriceCoefficient",
      "difficultyBasedRetaliationDelay",
    ];
    this.difficultyData = { arrays: {}, overrides: {} };
    for (const mod of mods) {
      for (const file of mod.rul) {
        const node = file as YamlObject | undefined;
        if (node == null || typeof node !== "object") continue;
        for (const key of difficultyArrays) {
          const declared = node[key];
          if (!Array.isArray(declared)) continue;
          const values = declared.map(Number).filter((n) => Number.isFinite(n));
          if (values.length > 0) this.difficultyData.arrays[key] = values;
        }
        const overrides = node.difficultyCoefficientOverrides;
        if (overrides != null && typeof overrides === "object" && !Array.isArray(overrides)) {
          for (const [key, declared] of Object.entries(overrides as YamlObject)) {
            if (!Array.isArray(declared)) continue;
            const values = declared.map(Number).filter((n) => Number.isFinite(n));
            if (values.length > 0) this.difficultyData.overrides[key] = values;
          }
        }
        const starting = node.startingDifficulty;
        if (starting != null && Number.isFinite(Number(starting)))
          this.difficultyData.starting = Number(starting);
        const demigod = node.difficultyDemigod;
        if (typeof demigod === "boolean") this.difficultyData.demigod = demigod;
      }
    }

    // `raceWeights` is merged per month and per race by the engine, not
    // replaced by the last mod that states it: `RuleAlienMission::load` folds
    // every layer's table into the distribution the earlier layers built, and
    // `WeightedOptions::set` replaces a race's weight (0 removing the race).
    // An empty `raceWeights: {}` is therefore the inherit-base spelling — it
    // keeps everything the base layers stated — while the merge above files
    // the last block's `{}` and loses it. Replaying the layers the engine saw
    // restores what `generateRace` would roll: Piratez `STR_SUPPLY_SHIP`
    // inherits `STR_ALIEN_SUPPLY`'s weights through its own empty table.
    const weightsByMission = new Map<string, Map<number, Map<string, number>>>();
    for (const mod of mods) {
      for (const file of mod.rul) {
        const category = (file as YamlObject | undefined)?.alienMissions;
        if (category == null || typeof category !== "object") continue;
        // The array form lists blocks; the object form keys them by id. A
        // block's `uid` was stamped while the rules were merged, so it is the
        // id this block was filed under.
        const blocks: YamlObject[] = Array.isArray(category)
          ? (category as YamlObject[])
          : Object.values(category as YamlObject).filter(
              (b): b is YamlObject => b != null && typeof b === "object" && !Array.isArray(b),
            );
        for (const block of blocks) {
          if (block == null || typeof block !== "object" || Array.isArray(block)) continue;
          const id = typeof block.uid === "string" && block.uid !== "" ? block.uid : undefined;
          if (!id) continue;
          // Deleting a mission deletes its distribution with it: the engine
          // drops the rule, and a later block of the same id starts afresh.
          if (block.delete) {
            weightsByMission.delete(id);
            continue;
          }
          const weights = block.raceWeights;
          if (weights == null || typeof weights !== "object" || Array.isArray(weights)) continue;
          const mission = (weightsByMission.get(id) ?? new Map()) as Map<
            number,
            Map<string, number>
          >;
          for (const [monthKey, bucket] of Object.entries(weights as YamlObject)) {
            const month = Number(monthKey);
            if (!Number.isInteger(month) || month < 0) continue;
            if (bucket == null || typeof bucket !== "object" || Array.isArray(bucket)) continue;
            for (const [race, rawWeight] of Object.entries(bucket as YamlObject)) {
              const weight = Number(rawWeight);
              if (!Number.isFinite(weight)) continue;
              if (weight <= 0) mission.get(month)?.delete(race);
              else {
                let monthWeights = mission.get(month);
                if (!monthWeights) {
                  monthWeights = new Map();
                  mission.set(month, monthWeights);
                }
                monthWeights.set(race, weight);
              }
            }
            // An empty bucket is dropped, like the engine does after a load.
            if (mission.get(month)?.size === 0) mission.delete(month);
          }
          if (mission.size > 0) weightsByMission.set(id, mission);
          else weightsByMission.delete(id);
        }
      }
    }
    const missionsTable = this.raw.alienMissions;
    if (
      missionsTable != null &&
      typeof missionsTable === "object" &&
      !Array.isArray(missionsTable)
    ) {
      for (const [id, mission] of weightsByMission) {
        const entry = (missionsTable as YamlObject)[id];
        if (entry == null || typeof entry !== "object" || Array.isArray(entry)) continue;
        const rebuilt: { [month: string]: { [race: string]: number } } = {};
        for (const month of [...mission.keys()].sort((a, b) => a - b)) {
          const races = mission.get(month);
          if (!races || races.size === 0) continue;
          rebuilt[String(month)] = Object.fromEntries(races);
        }
        if (Object.keys(rebuilt).length > 0) (entry as YamlObject).raceWeights = rebuilt;
      }
    }

    // The globe's textures are read from the merged `globe` node rather than
    // from entry tables: the `textures` list hangs off a singleton, not an
    // entry collection, and `Texture::load` reads its `deployments` straight
    // from it. An area with no texture element defaults to texture 0, which
    // keeps its entry here like any other.
    this.textures = {};
    const globe = this.raw.globe;
    const textureList =
      globe != null && typeof globe === "object" && !Array.isArray(globe)
        ? (globe as YamlObject).textures
        : undefined;
    if (Array.isArray(textureList)) {
      for (const entry of textureList as YamlObject[]) {
        if (entry == null || typeof entry !== "object" || Array.isArray(entry)) continue;
        const id = entry.id;
        if (id == null) continue;
        const deployments = entry.deployments;
        this.textures[String(id)] = {
          ...(deployments != null && typeof deployments === "object" && !Array.isArray(deployments)
            ? { deployments: deployments as { [deployment: string]: number } }
            : {}),
        };
      }
    }

    // Sounds are read from the mods rather than from `this.raw`: a slot's file
    // path is relative to the mod folder that declares it, and merging the
    // `extraSounds` blocks into one table loses which mod that was.
    //
    // `extraSounds` is an object keyed by CAT file in every pack checked, not
    // an array. This used to test `.length`, which an object does not have, so
    // the whole table was skipped and no sound had a path.
    this.sounds = {};
    for (const mod of mods) {
      for (const file of mod.rul) {
        const extra = file?.extraSounds;
        if (!extra) continue;
        const blocks: YamlObject[] = Array.isArray(extra)
          ? (extra as YamlObject[])
          : Object.entries(extra as YamlObject).map(([type, def]: [string, YamlValue]) => ({
              type,
              ...(def as YamlObject),
            }));
        for (const block of blocks) {
          const cat = typeof block?.type === "string" ? block.type : undefined;
          if (!cat || !block?.files || typeof block.files !== "object") continue;
          for (const [slot, path] of Object.entries(block.files as YamlObject) as [
            string,
            string,
          ][]) {
            if (path == null || path === "") continue;
            // Browsers read forward slashes; a mod folder may contain spaces.
            // The path is stored the way the page must ask for it: relative to
            // the game root, so the pack's own outer folder is not part of it.
            // That is the same rule images follow, see `gameRelativePath`.
            const full = gameRelativePath((mod.dir ? `${mod.dir}/` : "") + String(path));
            const category = cat.toUpperCase();
            if (!this.sounds[category]) this.sounds[category] = {};
            this.sounds[category][slot] = full;
          }
        }
      }
    }

    for (const mod of mods) {
      for (const rul of mod.rul) {
        const extra = rul?.extraSprites;
        if (!extra) continue;
        // Modern rulesets list packs in an array and use `delete` to drop a
        // whole pack; the old object form keyed by type is kept for
        // compatibility with hand-written data
        const entries: YamlObject[] = Array.isArray(extra)
          ? (extra as YamlObject[])
          : Object.entries(extra as YamlObject).map(([type, def]: [string, YamlValue]) => ({
              type,
              ...(def as YamlObject),
            }));

        for (const def of entries) {
          if (def == null || typeof def !== "object") continue;

          if (typeof def.delete === "string") {
            delete this.sprites[def.delete];
            const table = this.obs[obsTables[def.delete]];
            if (table) table.length = 0;
            continue;
          }

          if (typeof def.typeSingle === "string") {
            new Sprite({
              typeSingle: def.typeSingle,
              dir: mod.dir,
              fileSingle: typeof def.fileSingle === "string" ? def.fileSingle : undefined,
              files: def.files as unknown as { [key: string]: string } | string[] | undefined,
            });
            continue;
          }

          if (typeof def.type !== "string") continue;

          const obs = obsTables[def.type];
          if (obs && def.files != null && typeof def.files === "object") {
            // A known obs table (BIGOBS.PCK, BASEBITS.PCK...) is replaced frame
            // by frame; `files` is a sparse index -> image map
            for (const [ind, file] of Object.entries(def.files as YamlObject))
              new Sprite({ type: obs, ind, dir: mod.dir, fileSingle: file as string });
          }

          new Sprite({
            ...(def as unknown as ConstructorParameters<typeof Sprite>[0]),
            dir: mod.dir,
          });
        }
      }
    }

    this.deleteModDirs();

    this.parseArticles(this.raw.ufopaedia);

    for (const [typeName, typeConstructor] of Object.entries(entryConstructors) || []) {
      this.parseType(typeName, typeConstructor);
    }

    this.parseExtendedScripts(mods);

    // Music is a lookup table, not a set of pages: a track has no stats worth
    // its own article, and 71 of them would add a section of near-empty pages.
    // It is parsed here so `Val` can turn a bare id into a name and a path.
    this.parseMusics();

    /**
     * Item ids a set of alien-deployment blocks can drop: the `items` keys plus
     * whatever the `randomizedItems` groups offer.
     */
    function blockItems(blocks: unknown) {
      if (blocks == null) return [];
      const flat = Object.values(blocks as object).flat() as {
        randomizedItems?: { itemList?: string[] }[];
        items?: { [item: string]: number };
      }[];
      const x = flat.flatMap((b) => b.randomizedItems || []).flatMap((c) => c?.itemList || []);
      const y = flat.flatMap((b) => (b.items ? Object.keys(b.items) : []));
      return [...x, ...y];
    }

    crosslink(this.eventScripts, "_xcomBaseInCountryTrue", "countries", "events");
    crosslink(this.units, "race", "alienRaces", "hasThisRace");
    crosslink(this.units, "rank", "alienRanks", "hasThisRank");
    crosslink(this.alienRaces, "members", "units", "memberOf");
    crosslink(
      this.soldierTransformation,
      "forbiddenPreviousTransformations",
      this.soldierTransformation,
      "blocksTransformations",
    );
    crosslink(this.alienDeployments, "loot", this.items, "loot");
    crosslink(this.alienDeployments, "enviroEffects", this.enviroEffects, "deployments");
    crosslink(this.craftWeapons, "weaponType", this.weaponTypes, "weapons", "weaponTypes");
    crosslink(this.crafts, "allWeaponTypes", this.weaponTypes, "crafts", "weaponTypes");
    crosslink(this.alienDeployments, "startingCondition", this.startingConditions, "deployments");
    crosslink(this.missionScripts, "researchNeeded", this.research, "unlocksMissions");
    crosslink(this.missionScripts, "researchForbidden", this.research, "stopsMissions");
    crosslink(
      this.alienMissions,
      (t) =>
        // `raceWeights` is month -> weighted race ids, see `WeightedOptions`
        // in the game source and `RuleAlienMission.json` in the schemas
        Object.values(
          (t.raceWeights || {}) as { [month: string]: { [race: string]: number } },
        ).flatMap((w) => Object.keys(w)),
      "alienRaces",
      "missions",
    );
    crosslink(
      this.ufos,
      (t) =>
        blockItems((t.battlescapeTerrainData as { mapBlocks?: unknown } | undefined)?.mapBlocks),
      this.items,
      "ufos",
    );
    crosslink(this.terrains, (t) => blockItems(t.mapBlocks), this.items, "terrains");
    crosslink(this.terrains, "civilianTypes", this.units, "terrains");
    crosslink(this.items, "spawnUnit", this.units, "spawnedBy");
    // A unit with `spawnUnit` converts into the named unit when stunned, killed
    // or captured (`BattleUnit::knockOut` / death handling), so the target
    // names the units it turns from.
    crosslink(
      this.units,
      (t) => (typeof t.spawnUnit === "string" && t.spawnUnit !== "" ? [t.spawnUnit] : []),
      this.units,
      "convertedFrom",
    );
    // A kill by an item with `zombieUnit` (or a per-armor/per-type variant)
    // reanimates the victim as the named unit (`BattleUnit` death handling:
    // `getZombieUnit`), so each zombie unit names the items that raise it.
    crosslink(
      this.items,
      (t) => {
        const out = new Set<string>();
        const plain = t.zombieUnit;
        if (typeof plain === "string" && plain !== "") out.add(plain);
        for (const field of [
          "zombieUnitByArmorMale",
          "zombieUnitByArmorFemale",
          "zombieUnitByType",
        ]) {
          const map = (t as { [key: string]: unknown })[field];
          if (typeof map === "object" && map != null && !Array.isArray(map))
            for (const id of Object.values(map as object))
              if (typeof id === "string" && id !== "") out.add(id);
        }
        return [...out];
      },
      this.units,
      "zombifiedBy",
    );
    crosslink(this.items, "internalBattleType", "battleTypes", "items");
    crosslink(this.items, "supportedInventorySections", "inventorySections", "items");
    // Script tags: items/armors set them, extended scripts read and write
    // them. `crosslink` creates the tag entry for any name it meets, so a tag
    // a script names but no item carries — or vice versa — still gets its
    // page. The values live on the item/armor pages; the tag page lists them.
    crosslink(
      this.items,
      (t) => Object.keys((t.tags as Record<string, unknown> | undefined) ?? {}),
      "scriptTags",
      "items",
    );
    crosslink(
      this.armors,
      (t) => Object.keys((t.tags as Record<string, unknown> | undefined) ?? {}),
      "scriptTags",
      "armors",
    );
    crosslink(this.extendedScripts, "readsTags", "scriptTags", "scriptsReads");
    crosslink(this.extendedScripts, "writesTags", "scriptTags", "scriptsWrites");
    // Resistance gear: an item whose `ITEM_RESIST_TYPE_<n>` tag has a nonzero
    // minimum grants resistance to that damage type through the pack's script
    // (the same gate the Tags subtable interprets) — the damage type's page
    // lists it there, beside the weapons that deal the damage, with the
    // coefficient and minimum it grants. Built here, after every entry exists,
    // because a parsed damage type entry has to survive for the map to land on.
    for (const item of Object.values(this.items)) {
      const tags = item.tags ?? {};
      for (let n = 0; n < damageTypes.length; n++) {
        const coeff = tags[`ITEM_RESIST_TYPE_${n}`];
        const min = tags[`ITEM_MINIMUM_RESIST_TYPE_${n}`];
        if (typeof coeff !== "number" || typeof min !== "number" || min === 0) continue;
        const id = damageTypes[n];
        let target = this.damageTypes[id];
        if (!target) target = this.damageTypes[id] = new DamageType({ uid: id });
        target.resistItems = {
          ...(target.resistItems ?? {}),
          [item.uid]: `×${coeff}% above ${min}%`,
        };
      }
    }

    // Stun: `STR_DAMAGE_STUN` (DT 6) doubles as the stun summary page. Besides
    // the weapons that deal it (`dealingItems`) and the `ITEM_RESIST_TYPE_6`
    // gear (`resistItems`, built above), it carries every weapon whose
    // effective stun multiplier differs from the engine default 0.25 — the
    // stun/smoke types default to 1.0 and incendiary to 0, and a pack's
    // `damageTypes:` list or an item's `damageAlter`/`meleeAlter` `ToStun`
    // overrides the default — split above/below, plus the gear that removes or
    // prevents stun. Created when the pack has any of it, so the page always
    // exists for a stun-touched pack.
    const ENGINE_DEFAULT_STUN = 0.25;
    const stun = (): DamageType =>
      (this.damageTypes.STR_DAMAGE_STUN ??= new DamageType({ uid: "STR_DAMAGE_STUN" }));
    const engineStunDefault = (idx: number): number =>
      idx === 6 || idx === 9 ? 1.0 : idx === 2 ? 0.0 : ENGINE_DEFAULT_STUN;
    // Flattens a recovery formula the way `SpecialBonus` prints it, as one
    // readable string: flat terms as numbers, stat terms as `stat×weight`.
    const flattenBonus = (bonus: { [stat: string]: number | number[] }): string => {
      const terms: { text: string; negative: boolean }[] = [];
      for (const [stat, v] of Object.entries(bonus)) {
        for (const [power, n] of (Array.isArray(v) ? v : [v]).entries()) {
          if (n === 0) continue;
          const a = Math.abs(n);
          terms.push({
            text:
              stat === "flatHundred"
                ? `${a * 100}`
                : stat === "flatOne"
                  ? `${a}`
                  : `${stat}×${a}${power > 0 ? `^${power + 1}` : ""}`,
            negative: n < 0,
          });
        }
      }
      return terms
        .map((t, i) =>
          i === 0 ? (t.negative ? `−${t.text}` : t.text) : `${t.negative ? "−" : "+"} ${t.text}`,
        )
        .join(" ");
    };

    const boost: [string, number][] = [];
    const reduced: [string, number][] = [];
    for (const item of Object.values(this.items)) {
      const explicit = item.damageAlter?.ToStun ?? item.meleeAlter?.ToStun;
      const idx =
        damageTypeIndex(item.damageAlter?.ResistType ?? item.meleeAlter?.ResistType) ??
        damageTypeIndex(item.damageType ?? 3);
      if (idx == null) continue;
      // A pack's own `damageTypes:` list may restate a type's default
      const declared = (this.damageTypes[damageTypes[idx]] as DamageType | undefined)?.ToStun;
      const effective =
        typeof explicit === "number"
          ? explicit
          : typeof declared === "number"
            ? declared
            : engineStunDefault(idx);
      if (effective > ENGINE_DEFAULT_STUN) boost.push([item.uid, effective]);
      else if (effective < ENGINE_DEFAULT_STUN) reduced.push([item.uid, effective]);

      if (typeof item.stunRecovery === "number" && item.stunRecovery > 0) {
        const t = stun();
        t.stunRecoveryItems = {
          ...(t.stunRecoveryItems ?? {}),
          [item.uid]: `${item.stunRecovery}`,
        };
      }
    }
    const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
    if (boost.length) {
      boost.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      stun().stunBoostItems = Object.fromEntries(boost.map(([id, v]) => [id, pct(v)]));
    }
    if (reduced.length) {
      reduced.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
      stun().stunReducedItems = Object.fromEntries(reduced.map(([id, v]) => [id, pct(v)]));
    }

    for (const armor of Object.values(this.armors)) {
      if (armor.painImmune === true) {
        const t = stun();
        t.stunImmuneArmors = [...(t.stunImmuneArmors ?? []), armor.uid];
      }
      const regen = armor.recovery?.stun;
      if (regen != null) {
        const text = flattenBonus(regen as { [stat: string]: number | number[] });
        if (text) {
          const t = stun();
          t.stunRegenArmors = { ...(t.stunRegenArmors ?? {}), [armor.uid]: text };
        }
      }
    }

    // Morale: `stats.morale` is the morale summary page. It gathers
    // everything that gives or takes morale: armor and soldier-bonus
    // `recovery.morale` (restored each turn, with the panic roll that rides
    // along — see `BattleUnit::prepareMorale`), `fearImmune` armors,
    // painkiller items (`moraleRecovery`), weapons whose effective `ToMorale`
    // differs from the 0.0 engine default (the panic weapons), and the
    // per-turn / damage-returned-as script tags. Created unconditionally,
    // so the stat page always exists to link to.
    const morale = (): Entry => (this.stats.morale ??= new SimpleEntry({ id: "morale" }, "stats"));

    const mBoost: [string, number][] = [];
    const mReduced: [string, number][] = [];
    const mRecovery: { [id: string]: string } = {};
    const mPerTurn: { [id: string]: string } = {};
    const mReturned: { [id: string]: string } = {};
    for (const item of Object.values(this.items)) {
      // A pack's own `damageTypes:` list may state a type's `ToMorale`, and
      // an item's `damageAlter`/`meleeAlter` `ToMorale` overrides it; the
      // engine default for every type is 0.
      const explicit = item.damageAlter?.ToMorale ?? item.meleeAlter?.ToMorale;
      const idx =
        damageTypeIndex(item.damageAlter?.ResistType ?? item.meleeAlter?.ResistType) ??
        damageTypeIndex(item.damageType ?? 3);
      if (idx != null) {
        const declared = (this.damageTypes[damageTypes[idx]] as DamageType | undefined)?.ToMorale;
        const effective =
          typeof explicit === "number" ? explicit : typeof declared === "number" ? declared : 0;
        if (effective > 0) mBoost.push([item.uid, effective]);
        else if (effective < 0) mReduced.push([item.uid, effective]);
      }

      if (typeof item.moraleRecovery === "number" && item.moraleRecovery !== 0) {
        mRecovery[item.uid] = `${item.moraleRecovery}`;
      }
      const perTurn = item.tags?.ITEM_MORALE_PER_TURN;
      if (typeof perTurn === "number") {
        mPerTurn[item.uid] = `${perTurn > 0 ? "+" : ""}${perTurn}`;
      }
      const returned = item.tags?.YTAG_DAMAGE_RETURNED_AS_MORALE;
      if (typeof returned === "number") {
        mReturned[item.uid] = `${returned}%`;
      }
    }
    if (mBoost.length) {
      mBoost.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      morale().moraleDamageItems = Object.fromEntries(mBoost.map(([id, v]) => [id, pct(v)]));
    }
    if (mReduced.length) {
      mReduced.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
      morale().moraleReducedItems = Object.fromEntries(mReduced.map(([id, v]) => [id, pct(v)]));
    }
    if (Object.keys(mRecovery).length) morale().moraleRecoveryItems = mRecovery;
    if (Object.keys(mPerTurn).length) morale().moralePerTurnItems = mPerTurn;
    if (Object.keys(mReturned).length) morale().moraleReturnedItems = mReturned;

    const mRegenArmors: { [id: string]: string } = {};
    const mFearImmuneArmors: string[] = [];
    for (const armor of Object.values(this.armors)) {
      if (armor.fearImmune === true) mFearImmuneArmors.push(armor.uid);
      const regen = armor.recovery?.morale;
      if (regen != null) {
        const text = flattenBonus(regen as { [stat: string]: number | number[] });
        if (text) mRegenArmors[armor.uid] = text;
      }
    }
    if (Object.keys(mRegenArmors).length) morale().moraleRegenArmors = mRegenArmors;
    if (mFearImmuneArmors.length) morale().fearImmuneArmors = mFearImmuneArmors;

    const mBonuses: { [id: string]: string } = {};
    for (const bonus of Object.values(this.soldierBonuses)) {
      const regen = (bonus.recovery as { [stat: string]: unknown } | undefined)?.morale;
      if (regen != null) {
        const text = flattenBonus(regen as { [stat: string]: number | number[] });
        if (text) mBonuses[bonus.uid] = text;
      }
    }
    if (Object.keys(mBonuses).length) morale().moraleRecoveryBonuses = mBonuses;

    // Fold the engine's current-value scalings into the base-name page.
    // `*Current` reads the unit's present value (morale 0-100, energy spent,
    // stun level), `*Normalized` the same divided by its max, and the
    // `damageBonus`/`accuracyMultiplier` backlinks (`weaponDamage`,
    // `meleeAccuracy`) mint a thin stats page per spelling — Piratez ships
    // morale-scaling weapons as `damageBonus: { moraleCurrent: -1.0 }`, which
    // used to sit on their own `moraleCurrent` page beside the morale
    // summary. The pool is one resource under two names, so the backlinks
    // move to the base page, the folded id redirects there, and its article
    // leaves the section list so browsing shows one page. A pack-authored
    // article for the folded id is left alone.
    const absorbStatScalings = (target: Entry | DamageType, sources: string[]) => {
      for (const srcId of sources) {
        const src = this.stats[srcId];
        if (src == null || src === (target as unknown)) continue;
        const article = this.articles[srcId];
        if (article != null && this.articlesOrder.includes(article)) continue;
        for (const key of Object.keys(src)) {
          if (key === "id" || key === "uid" || key === "collection") continue;
          const value = (src as unknown as { [k: string]: unknown })[key];
          const current = (target as unknown as { [k: string]: unknown })[key];
          if (Array.isArray(value)) {
            (target as unknown as { [k: string]: unknown })[key] = [
              ...new Set([...(Array.isArray(current) ? current : []), ...value]),
            ];
          } else if (value != null && typeof value === "object") {
            (target as unknown as { [k: string]: unknown })[key] = {
              ...(current != null && typeof current === "object" ? current : {}),
              ...(value as object),
            };
          } else if (current == null) {
            (target as unknown as { [k: string]: unknown })[key] = value;
          }
        }
        this.redirect[srcId] = target.uid;
        if (article != null) {
          for (const s of article.sections) s._articles = s._articles.filter((a) => a !== article);
          article.sections = [];
          delete this.articles[srcId];
        }
        delete this.stats[srcId];
      }
    };

    absorbStatScalings(morale(), ["moraleCurrent", "moraleNormalized"]);
    // The remaining current-value families fold into their base stat the
    // same way: a pack may scale with a present value (`tuCurrent`,
    // `healthCurrent`, `manaCurrent`) without ever writing the base name.
    for (const targetId of ["tu", "health", "mana"]) {
      const sources = [`${targetId}Current`, `${targetId}Normalized`];
      if (this.stats[targetId] != null) {
        absorbStatScalings(this.stats[targetId], sources);
      } else if (sources.some((s) => this.stats[s] != null)) {
        const target = new SimpleEntry({ id: targetId }, "stats");
        this.stats[targetId] = target;
        absorbStatScalings(target, sources);
      }
    }
    if (this.stats.stamina != null) {
      absorbStatScalings(this.stats.stamina, ["energyCurrent", "energyNormalized"]);
    } else if (this.stats.energyCurrent != null || this.stats.energyNormalized != null) {
      // A pack can scale with current energy without ever naming `stamina`;
      // the page to fold into is then created so the weapons have a home.
      const stamina = new SimpleEntry({ id: "stamina" }, "stats");
      this.stats.stamina = stamina;
      absorbStatScalings(stamina, ["energyCurrent", "energyNormalized"]);
    }
    const stunEntry = this.damageTypes.STR_DAMAGE_STUN;
    if (stunEntry != null) {
      absorbStatScalings(stunEntry as unknown as Entry, ["stunCurrent", "stunNormalized"]);
    }

    // Stat-name links: `stun` lands on the stun damage page (`STR_DAMAGE_STUN`)
    // and `energy` on the stamina page (`stamina`, the same stat under its
    // ruleset name), so the armor/bonus recovery rows link somewhere useful
    // instead of nowhere. `rul.article` falls back to the plain id when the
    // target does not exist, so these are only set when it does.
    if (this.articles["STR_DAMAGE_STUN"]) {
      this.redirect["stun"] = "STR_DAMAGE_STUN";
      if (!this.articles["STR_STUN"]) this.redirect["STR_STUN"] = "STR_DAMAGE_STUN";
    }
    if (this.articles["stamina"]) {
      this.redirect["energy"] = "stamina";
      if (!this.articles["STR_ENERGY"]) this.redirect["STR_ENERGY"] = "stamina";
    }

    crosslink(this.commendations, "damageTypes", this.damageTypes, "commendations");

    // An enviro effect deals its conditions' damage through the weapon or ammo
    // item: the engine fires that item's own `damageType` at the unit
    // (`Battlescape/NextTurnState.cpp`), so the effect's damage types are
    // exactly what its `weaponOrAmmo` items declare. They are computed once
    // here so the effect carries the forward list and the damage type carries
    // the back list, the same way a commendation's `damageTypes` do.
    for (const t of Object.values(this.enviroEffects)) {
      const conditions = t.environmentalConditions as
        | { [faction: string]: { weaponOrAmmo?: unknown } }
        | undefined;
      if (conditions == null) continue;
      const ids = new Set<string>();
      for (const c of Object.values(conditions)) {
        const weaponId = c?.weaponOrAmmo;
        if (typeof weaponId !== "string") continue;
        const item = this.items[weaponId];
        if (item == null) continue;
        const idx = damageTypeIndex(
          // An item with no stated `damageType` deals high-explosive damage in
          // the engine (`RuleItem.cpp`), so the same default applies here.
          item.damageType ?? 3,
        );
        if (idx != null) ids.add(damageTypes[idx]);
      }
      if (ids.size) t.damageTypes = [...ids];
    }
    crosslink(this.enviroEffects, "damageTypes", this.damageTypes, "enviroEffects");
    crosslink(this.events, "researchList", this.research, "events");
    crosslink(this.armors, "builtInWeapons", this.items, "builtIn");
    crosslink(this.armors, "specialWeapon", this.items, "builtIn");
    crosslink(this.eventScripts, "_relatedEvents", this.events, "relatedScripts");
    crosslink(this.eventScripts, "_relatedResearch", this.research, "relatedScripts");
    crosslink(this.manufacture, "spawnedPersonType", this.soldiers, "manufacture");
    crosslink(this.events, "spawnedPersonType", this.soldiers, "events");
    crosslink(this.missionScripts, "_missions", this.alienMissions, "scripts");
    crosslink(this.alienDeployments, "terrains", this.terrains, "alienDeployments");
    crosslink(this.terrains, "enviroEffects", this.enviroEffects, "terrains");

    // Every commendation stage is a `soldierBonuses` entry, so a bonus page
    // otherwise shows nothing but its own stats
    crosslink(this.commendations, "soldierBonusTypes", this.soldierBonuses, "commendations");
    crosslink(
      this.soldierTransformation,
      "soldierBonusType",
      this.soldierBonuses,
      "transformations",
    );
    crosslink(this.soldierTransformation, "allowedSoldierTypes", this.soldiers, "transformations");

    // `craftWeapons` and `events` are the same article ids as `items`, so these
    // can stay separate from the existing `builtIn` and `loot` lists
    crosslink(this.craftWeapons, (t) => [t.clip, t.launcher].flat(), this.items, "craftWeapons");
    crosslink(this.armors, "corpseBattle", this.items, "corpseOf");
    // `corpseGeo` is the geoscape drop of the corpse, but a dismantled armor
    // (`_UC` in Piratez) lists the parts it yields here instead, so this is not
    // always a corpse and must not share `corpseOf`
    crosslink(this.armors, "corpseGeo", this.items, "salvagedFrom");
    // Capturing a unit alive yields its `liveAlien` item (`Unit::afterLoad`
    // defaults that to the item sharing the unit's type, and `""` disables
    // it; `DebriefingState::recoverAlien` adds it to stores). For the usual
    // same-type prisoner items the backlink therefore names its own unit.
    crosslink(
      this.units,
      (t) => {
        if (typeof t.liveAlien === "string") return t.liveAlien === "" ? [] : [t.liveAlien];
        const type = typeof t.type === "string" ? t.type : (t.uid as string);
        return type ? [type] : [];
      },
      this.items,
      "capturedFrom",
    );
    // Saving a knocked-out (or otherwise recovered) civilian yields its
    // `civilianRecoveryType` instead of the prisoner item — a recruit or a
    // scientist/engineer transfer if it names one (`Unit::afterLoad` tries
    // the soldier table first; `STR_ENGINEER`/`STR_SCIENTIST` are transfers),
    // otherwise the named item (`DebriefingState::recoverCivilian`).
    crosslink(
      this.units,
      (t) => {
        const name = t.civilianRecoveryType;
        if (typeof name !== "string" || name === "") return [];
        if (name === "STR_ENGINEER" || name === "STR_SCIENTIST") return [];
        return this.soldiers[name] ? [] : [name];
      },
      this.items,
      "savedFrom",
    );
    // A recovered item with `recoveryTransformations` turns into the named
    // items instead of itself (`addItemsToBaseStores` with transformations,
    // for battle loot, bounties, corpses and recovered prisoners alike), so
    // each target is procured by recovering its source.
    crosslink(
      this.items,
      (t) =>
        t.recoveryTransformations != null && typeof t.recoveryTransformations === "object"
          ? Object.keys(t.recoveryTransformations as object)
          : [],
      this.items,
      "transformedFrom",
    );
    // Events hand items over through five lists in the engine (`RuleEvent`):
    // two plain string lists plus three `{item: count/weight}` maps (and a
    // list of maps for `randomMultiItemList`). Counting only the plain lists
    // silently drops the bulk of X-Piratez's event grants (170
    // `everyMultiItemList` entries), so all five feed the backlink.
    crosslink(
      this.events,
      (t) => {
        const keysOf = (v: unknown): string[] => {
          if (v == null || typeof v !== "object") return [];
          if (Array.isArray(v))
            return v.flatMap((el) =>
              el != null && typeof el === "object" && !Array.isArray(el)
                ? Object.keys(el as object)
                : typeof el === "string"
                  ? [el]
                  : [],
            );
          return Object.keys(v as object);
        };
        return [
          ...[t.randomItemList, t.everyItemList].flat(),
          ...keysOf(t.everyMultiItemList),
          ...keysOf(t.randomMultiItemList),
          ...keysOf(t.weightedItemList),
        ];
      },
      this.items,
      "events",
    );

    // A wave's `ufo` may also name a deployment, and `dummy` exists in no table
    // at all; only the real UFOs get a link, the rest would become stub pages
    crosslink(
      this.alienMissions,
      (t) =>
        ((t.waves ?? []) as { ufo?: string }[])
          .map((w) => w?.ufo)
          .filter((id): id is string => !!id && !!this.ufos[id]),
      this.ufos,
      "missions",
    );
    // The other kind of wave target: a wave that builds a site names an
    // `alienDeployments` entry instead of a UFO, and from that deployment's
    // article the backlink to the mission that spawns it is the way back.
    crosslink(
      this.alienMissions,
      (t) =>
        ((t.waves ?? []) as { ufo?: string }[])
          .map((w) => w?.ufo)
          .filter((id): id is string => !!id && !!this.alienDeployments[id]),
      this.alienDeployments,
      "missions",
    );
    crosslink(this.alienMissions, "interruptResearch", this.research, "stopsMissions");

    crosslink(this.alienDeployments, "customUfo", this.ufos, "deployments");
    crosslink(this.alienDeployments, "unlockedResearch", this.research, "deployments");
    crosslink(this.alienDeployments, "unlockedResearchOnFailure", this.research, "deployments");
    crosslink(this.alienDeployments, "unlockedResearchOnDespawn", this.research, "deployments");
    crosslink(this.alienDeployments, "script", this.mapScripts, "deployments");
    crosslink(this.terrains, "script", this.mapScripts, "terrains");

    // The `requires` of a soldier type, craft or transformation is a research
    // entry whose id often equals the entry itself, so the name says what the
    // target is rather than reusing a label that already means something else.
    // A reference to one's own id is kept: the two entries are distinct, and
    // `Val` draws it as plain text rather than a link to the page being read.
    crosslink(this.soldiers, "requires", this.research, "soldierTypes");
    crosslink(this.crafts, "requires", this.research, "craftTypes");
    crosslink(this.facilities, "requires", this.research, "facilityTypes");
    crosslink(this.soldierTransformation, "requires", this.research, "transformations");

    if (rul.attacks?.length > 0) new Section("ATTACKS", true);

    // The difficulties page exists when the pack states any per-difficulty
    // table or gates any script by difficulty: a pack with neither has no
    // mechanical difference to show, and an empty category would be noise.
    const gatedByDifficulty = [
      ...Object.values(this.eventScripts ?? {}),
      ...Object.values(this.missionScripts ?? {}),
    ].some((s) => s.minDifficulty != null || s.maxDifficulty != null);
    if (
      Object.keys(this.difficultyData.arrays).length > 0 ||
      Object.keys(this.difficultyData.overrides).length > 0 ||
      gatedByDifficulty
    )
      new Section("DIFFICULTIES", true);

    const all: { [option: string]: string[] } = {
      Armors: Object.values(this.armors)
        .filter((a) => a.units)
        .map((a) => a.uid),
      SoldierTypes: Object.keys(rul.soldiers),
      Vehicles: Object.keys(rul.units).filter((k) => rul.items[k]?.battleType === 3),
      Craft: Object.keys(rul.crafts),
    };

    for (const sc of Object.values(this.startingConditions)) {
      if (sc.forbiddenSoldierTypes?.length) {
        const forbiddenSoldierTypes = new Set(sc.forbiddenSoldierTypes);
        sc.allowedSoldierTypes = Object.keys(rul.soldiers).filter(
          (st) => !forbiddenSoldierTypes.has(st),
        );
      }

      sc.allowedSoldierTypes ||= all.SoldierTypes;
      sc.allowedArmors ||= all.Armors;

      if (sc.forbiddenArmors?.length) {
        const forbiddenArmors = new Set(sc.forbiddenArmors);
        sc.allowedArmors = all.Armors.filter((a) => !forbiddenArmors.has(a));
      }

      const armorsAllowedForSoldiers = new Set();
      for (const st of sc.allowedSoldierTypes)
        for (const a of rul.soldiers[st].armors || [rul.soldiers[st].armor] || [])
          armorsAllowedForSoldiers.add(a);

      sc.allowedArmors = sc.allowedArmors.filter((a) => armorsAllowedForSoldiers.has(a));
    }

    for (const option of [
      ["Craft", this.crafts],
      ["SoldierTypes", this.soldiers],
      ["Vehicles", this.units],
      ["Armors", this.armors],
    ] as [string, { [key: string]: Craft | Soldiers | Unit | Armor }][]) {
      for (const sc of Object.values(this.startingConditions)) {
        if (sc[`allowed${option[0]}`])
          sc[`forbidden${option[0]}`] = all[option[0]].filter(
            (e: string) => !(sc[`allowed${option[0]}`] as string[]).includes(e),
          );
      }
      crosslink(this.startingConditions, `allowed${option[0]}`, option[1], "allowedIn");
      crosslink(this.startingConditions, `forbidden${option[0]}`, option[1], "forbiddenIn");
    }

    for (const c of Object.values(this.commendations)) {
      c.parseKillCriteria();
    }

    for (const facility of Object.values(this.facilities)) {
      if (facility.buildCostItems) {
        for (const itemName of Object.keys(facility.buildCostItems)) {
          const item = rul.items[itemName];
          if (!item) continue;
          if (!item.componentOf) item.componentOf = {};
          item.componentOf[facility.type] = facility.buildCostItems[itemName].build;
          if (!item.manufacture) item.manufacture = {};
          item.manufacture[facility.type] = facility.buildCostItems[itemName].refund;
        }
      }
    }

    for (const item of Object.values(this.items)) {
      for (const ammoId of item.compatibleAmmo || []) {
        const ammo = this.items[ammoId];
        if (ammo) {
          ammo.compatibleWeapons = ammo.compatibleWeapons || [];
          ammo.compatibleWeapons.push(item.type);
        }
      }
      for (const rb of item.requiresBuy || []) {
        const r = this.research[rb];
        if (r) {
          r.allowsBuying = [...(r.allowsBuying || []), item.type];
        }
      }
    }

    for (const research of [...Object.values(this.research)]) {
      backLink(research.name, research.dependencies ?? null, rul.research, "requiredTogetherFor");
      backLink(research.name, research.unlocks ?? null, rul.research, "unlockedByAnyOf");
      backLink(research.name, research.getOneFree ?? null, rul.research, "getForFreeFrom");
      backLink(research.name, research.disables ?? null, rul.research, "disabledBy");

      if (research.lookup && research.name !== research.lookup && this.research[research.lookup]) {
        const lookup = this.research[research.lookup];
        lookup.seeAlso = lookup.seeAlso || [];
        lookup.seeAlso.push(research.name);
        const lookUpArticle = this.article(research.lookup);
        const article = this.article(research.name);
        if (!rul.lang[article.id]) article._title = lookUpArticle._title;
        article._text = lookUpArticle._text;
        article.image_id = lookUpArticle.image_id;
      }
      if (research.spawnedItem || research.spawnedItemList?.length) {
        // `spawnedItemList` is the plural twin of `spawnedItem` (both add to
        // hideout stores on completion, `SavedGame.cpp`), so both backlink.
        const spawned = [
          ...(research.spawnedItem ? [research.spawnedItem] : []),
          ...(research.spawnedItemList ?? []),
        ];
        for (const itemName of spawned) {
          const item = rul.items[itemName];
          // A pack can be a submod of a master it does not ship, so a reference
          // can point at an item only the missing master defines. The recipe is
          // then simply out of scope for this pedia, the same way `crosslink`
          // skips links it cannot resolve.
          if (!item) continue;
          item.spawnedBy = item.spawnedBy || [];
          if (!item.spawnedBy.includes(research.name)) item.spawnedBy.push(research.name);
        }
      }
    }

    // A dependency list that shares a topic with its own shortcut list is
    // dead: completing all of the dependencies already completes that shared
    // topic, which unlocks the project on its own. (ALL of `dependencies`) OR
    // (ANY of `unlockedByAnyOf`) with a shared member collapses to the
    // shortcut, so pointing back at the dependency list would mislead the
    // player into farming requirements they do not need.
    for (const research of Object.values(this.research)) {
      if (!research.requiredTogetherFor?.length) continue;
      research.requiredTogetherFor = research.requiredTogetherFor.filter((id) => {
        const target = this.research[id];
        if (!target) return true;
        const shortcuts = new Set(target.unlockedByAnyOf ?? []);
        return !(target.dependencies ?? []).some((d) => shortcuts.has(d));
      });
    }

    // Topics granted outside the research tree: events' `researchList` and
    // mission deployments' `unlockedResearch*` (success, failure and despawn
    // alike) finish the topic when they fire, whatever its `dependencies`
    // say — X-Piratez's whole psi/magic cluster hangs off four topics only
    // an event grants. Both research passes seed these as reachable roots.
    const granted = new Set<string>();
    for (const event of Object.values(this.events)) {
      const list = event.researchList;
      if (!Array.isArray(list)) continue;
      for (const name of list) if (typeof name === "string") granted.add(name);
    }
    for (const deployment of Object.values(this.alienDeployments)) {
      for (const field of [
        "unlockedResearch",
        "unlockedResearchOnFailure",
        "unlockedResearchOnDespawn",
      ]) {
        const name = deployment[field];
        if (typeof name === "string" && name) granted.add(name);
      }
    }

    // Bottleneck points of interest (see `researchBottlenecks.ts`): a topic
    // whose strict dependency cone holds other topics gates them — topics
    // reachable without it (shortcut unlocks, free grants) are behind no
    // gate. Stamped only for majors — at least three topics behind them, and
    // a bottleneck score (`gatesScore`, the cone weight minus the heaviest
    // strict dependent's) of at least one per cent of the pack's heaviest —
    // so the article only raises the flag where a branch, not a single
    // dependent, is held.
    const bottlenecks = computeResearchBottlenecks(this.research, granted);
    let heaviest = 0;
    for (const stats of bottlenecks.values()) heaviest = Math.max(heaviest, stats.score);
    const gateFloor = heaviest * 0.01;
    for (const [name, stats] of bottlenecks) {
      if (stats.dominated < 3 || stats.score < gateFloor) continue;
      const topic = this.research[name];
      if (!topic) continue;
      topic.gatesTopics = stats.dominated;
      topic.gatesValue = stats.weight;
      topic.gatesScore = stats.score;
    }

    // Exclusive paths (see `researchExclusive.ts`): for every permanently
    // blockable topic — one another topic lists in `disables` — the topics
    // strictly behind it and the ones needing it only as one side of a
    // choice, backlinked both ways. Stamped only where the lists are
    // non-empty, so the rows appear exactly for the paths that matter.
    const exclusive = computeResearchExclusive(this.research, granted);
    for (const [name, list] of exclusive.strictDependents) {
      if (list.length) this.research[name].strictDependents = list;
    }
    for (const [name, list] of exclusive.alternativeDependents) {
      if (list.length) this.research[name].alternativeDependents = list;
    }
    for (const [name, list] of exclusive.strictlyRequires) {
      if (list.length) this.research[name].strictlyRequiresBlocked = list;
    }
    for (const [name, list] of exclusive.alternativelyRequires) {
      if (list.length) this.research[name].alternativelyRequiresBlocked = list;
    }

    // Interest points of interest (see `researchInterest.ts`): shortcut hubs,
    // free-grant pools, deep chains, cycles, wide lists, total grind, unlock
    // and production hubs, free prizes / free-only / unreachable, expensive
    // topics, roots, leaves, disablers and long `requires` lists. Kept only
    // for topics clearing a view's threshold, so the views list the
    // interesting few (roots and leaves are categories, kept whole).
    const interest = computeResearchInterest(this.research, granted);
    for (const [name, stats] of interest) {
      if (
        stats.shortcutValue < INTEREST_THRESHOLDS.shortcutValue &&
        stats.freePool < INTEREST_THRESHOLDS.freePool &&
        stats.depth < INTEREST_THRESHOLDS.depth &&
        stats.cycleSize < 2 &&
        stats.depsWidth < INTEREST_THRESHOLDS.depsWidth &&
        stats.coneSize < INTEREST_THRESHOLDS.coneSize &&
        stats.unlockCount < INTEREST_THRESHOLDS.unlockCount &&
        stats.missionCount < 1 &&
        stats.manufactureCount < INTEREST_THRESHOLDS.manufactureCount &&
        stats.buyingCount < INTEREST_THRESHOLDS.buyingCount &&
        stats.cost < INTEREST_THRESHOLDS.cost &&
        stats.points < INTEREST_THRESHOLDS.points &&
        stats.disablesCount < INTEREST_THRESHOLDS.disablesCount &&
        stats.requiresWidth < 1 &&
        stats.freeGranters < INTEREST_THRESHOLDS.freeGranters &&
        !stats.isRoot &&
        !stats.isLeaf &&
        !stats.freeOnly &&
        !stats.unreachable
      )
        continue;
      this.researchInterest[name] = stats;
    }

    this.ourArmors = Object.values(this.armors)
      .filter((a) => a.units)
      .map((a) => a.type);

    // A unit whose armor lives on a separate article shows that armor
    // inline, so the unit article borrows the armor article's sections;
    // that keeps the categories under the title (and the prev/next links
    // they produce) honest about what the page shows. One direction only:
    // adding the unit to each armor section may list it there too, which is
    // the point. A unit wearing an armor under its own id shares the
    // article already, so its sections match by construction.
    for (const unit of Object.values(this.units)) {
      if (!unit.armor) continue;
      const armorArticle = this.articles[unit.armor];
      if (!armorArticle) continue;
      const unitArticle = this.articles[unit.uid];
      if (!unitArticle || unit.armor === unit.uid) continue;
      for (const section of [...armorArticle.sections]) {
        unitArticle.addToSection(section.id);
      }
    }

    for (const cat of Object.keys(this.categories)) {
      if (this.categories[cat].length) Article.create(cat, "CATEGORIES");
    }

    for (const cat of Object.keys(this.manufactureCategories)) {
      if (this.manufactureCategories[cat].length) Article.create(cat, "MANUFACTURE_CATEGORIES");
    }
  }

  /**
   * Where marker `num` of the `GlobeMarkers` sheet lives, or `undefined` when
   * the pack has no such sheet or not that many markers.
   *
   * The sheet is an ordinary subdivided sprite (`subX`/`subY` cells, left to
   * right then top to bottom), so the cell is worked out by `frameSource` and
   * cropped by `Img`; no canvas or slicing is involved. Marker numbers count the
   * same way in the game, see `Globe::drawMarker`.
   */
  globeMarker(num: number) {
    return this.sprites.GlobeMarkers?.frameSource(num);
  }

  /** Sections that hold generated entries (items, units...) sorted by name */
  sortedTypeSections() {
    return this.sortStringsAndNumbers(this.typeSectionsOrder.map((s) => s.id)).map(
      (id) => this.sections[id],
    );
  }

  /**
   * The categories in the order the menus show them and `<`/`>` walks them.
   *
   * Categories are always alphabetical: they are generated entry tables, so
   * a stable A-Z order is what the reader expects everywhere. The `A-Z`
   * toggle governs only what is *inside* a section (`Section.articles`),
   * not which section comes next. The argument is kept for callers that
   * still pass it.
   */
  // biome-ignore lint/correctness/noUnusedFunctionParameters: `alphabetical` is retained for call-site compatibility
  typeSectionOrder(alphabetical = false) {
    return this.sortedTypeSections();
  }

  /**
   * Every section, in the order the menus show it and `<`/`>` walks it.
   *
   * Everything that lists or steps through sections goes through here, so the
   * navbar, the landing page and the arrows cannot disagree about what comes
   * next. The pedia's own sections keep the pack's order (it is authored);
   * the categories are always alphabetical, see `typeSectionOrder`. The
   * `alphabetical` argument is kept for call-site compatibility and no
   * longer changes the section order — it still governs the article order
   * inside each section through `Section.articles`.
   */
  // biome-ignore lint/correctness/noUnusedFunctionParameters: `alphabetical` is retained for call-site compatibility
  sectionOrder(alphabetical = false) {
    return [...this.sectionsOrder, ...this.typeSectionOrder()];
  }

  parseArticles(data: YamlValue) {
    if (data == null || typeof data !== "object") return;
    for (const articleData of Object.values(data)) {
      if (articleData != null && typeof articleData === "object" && !Array.isArray(articleData)) {
        const block = articleData as YamlObject;
        if (!block.id) continue;
        const article = new Article(block as unknown as ConstructorParameters<typeof Article>[0]);
        this.articlesOrder.push(article);
        this.articles[article.id] = article;
      }
    }
  }

  /**
   * The article `<`/`>` goes to from `current`, staying inside `currentSection`.
   *
   * The order is the one the sidebar shows, so stepping through a section reads
   * the same list top to bottom. Running off either end crosses into the
   * neighbouring section *that has articles*: the last article of a section is
   * followed by the next section's first, and its first is preceded by the
   * previous section's last. Both ends wrap, so the pedia is a ring.
   *
   * The section comes back with the article because the caller has to keep
   * browsing *there*: the article it lands on usually belongs to several
   * sections, and guessing from `article.sections[0]` would drop the reader into
   * whichever one happened to be declared first.
   *
   * A section's own page (`current.id == section.id`) is the header above the
   * list rather than a row in it, so it steps to the neighbouring section's page,
   * which is what the old pedia did.
   */
  nearbyArticle(
    current: Article | undefined,
    delta: number,
    currentSection: Section | undefined,
    alphabetical = false,
  ): { article: Article; section: Section } | undefined {
    if (!current) return undefined;
    const section = currentSection ?? current.sections[0];
    if (!section) return undefined;

    if (current.id === section.id) {
      const neighbour = section.adjacentSection(delta, alphabetical);
      // `this` only when no section has an article at all
      if (neighbour === section) return undefined;
      const page = this.article(neighbour.id);
      return page && { article: page, section: neighbour };
    }

    const list = section.articles(alphabetical);
    const index = list.findIndex((a) => a.id === current.id);
    // An article reached through a redirect can sit in a section that does not
    // list it, so there is no row to step from and the page has to stay put
    if (index === -1) return undefined;

    const nextIndex = index + delta;
    if (nextIndex >= 0 && nextIndex < list.length) return { article: list[nextIndex], section };

    // Off an end: step into the next section and take the article at the end of
    // its list that the walk is heading towards
    const neighbour = section.adjacentSection(delta, alphabetical);
    if (neighbour === section) return undefined;
    const neighbourList = neighbour.articles(alphabetical);
    return { article: delta < 0 ? util.last(neighbourList) : neighbourList[0], section: neighbour };
  }

  sortArticlesByName(list: Article[]) {
    return this.sortStringsAndNumbers(list.map((a) => a.id)).map((id) => this.articles[id]);
  }

  str(id: string) {
    return this.lang[id] || id;
  }

  icon(name?: string) {
    if (name == null) return null;
    return this.langs?.icon ? this.langs.icon[name] : null;
  }

  hasSprite(id: string) {
    return this.sprites[id];
  }

  async sprite(id: string | Promise<string>, onlyIfExists = false) {
    if (id instanceof Promise) return id;
    if (id in this.sprites) return this.sprites[id].data();

    return onlyIfExists ? null : id;
  }

  /**Orders mods and merges languages*/
  static preprocessMods(mods: { [modName: string]: Mod }, disabled?: Set<string>) {
    const modOrder = Ruleset.activeMods(Object.values(mods), disabled);

    const langs: { [langName: string]: { [id: string]: string } } = {};

    for (const mod of modOrder) {
      for (const lname in mod.lng) {
        langs[lname] ||= {};
        // A blank (whitespace-only) string is a gap, not a label: packs blank
        // section names in every language but one (XPiratez' `STR_BACK_PACK`
        // is a space outside `ru.yml`), and the builtin exists to fill those
        // gaps. Letting the blank through would erase the builtin translation
        // and leave the pedia showing nothing.
        for (const [key, value] of Object.entries(mod.lng[lname] ?? {})) {
          if (typeof value === "string" && value.trim() === "") continue;
          langs[lname][key] = value;
        }
      }
      // The language table has been merged into `langs`, so the per-mod copy is
      // dropped to keep a large pack from holding it twice
      delete (mod as { lng?: Mod["lng"] }).lng;
    }
    for (const lname in langs) {
      // `icon` is not a spoken language: it maps field names to emoji. Folding
      // the English strings into it would make every icon look like an English
      // label, so `Tr` would draw that label next to the translated one.
      if (lname === "icon") continue;
      langs[lname] = { ...langs[defaultLanguage], ...langs[lname] };
    }

    return { mods: modOrder, langs };
  }

  /**
   * Picks the mods OpenXcom would actually load, in the order it loads them.
   *
   * OpenXcom activates exactly one master mod and then the mods that depend on
   * that master. A master may chain to a "super" master (`master: xcom1`), which
   * is loaded underneath it. Other masters — most importantly `xcom2` next to
   * `xcom1` — stay off, which keeps the TFTD half of a modpack out of the ruleset.
   *
   * XPedia's own builtin mods are exempt from that filter and always load, so a
   * helper does not have to name the pack's master to be included.
   *
   * `active` is read from the pack's `user/options.cfg` by the caller and passed
   * in as `disabled`; it is not a `metadata.yml` field. Only the dynamics of it
   * belong here: a mod the player switched off is dropped, while a base master
   * one of the enabled mods still depends on is kept — see `dependency`.
   *
   * Order is the merge order: later mods override earlier ones.
   */
  static activeMods(all: Mod[], disabled?: Set<string>): Mod[] {
    /** Metadata id, falling back to the folder name like `ModInfo` does */
    const idOf = (mod: Mod) => mod.meta?.id ?? mod.dir.split(/[/\\]/).pop();

    const byId: { [id: string]: Mod } = {};
    for (const mod of all) {
      const id = idOf(mod);
      if (id && !(id in byId)) byId[id] = mod;
    }

    /**
     * True for the mods the player themselves left on.
     *
     * The builtins and `common` count as on: they are not something a pack
     * installs or enables, so a player's list cannot speak about them.
     */
    const chosen = (mod: Mod) => {
      const id = idOf(mod);
      return id === undefined || !disabled?.has(id);
    };

    // The chain of the deepest master the player kept. A pack can ship several
    // masters (`xcom1` next to `xcom2`), and only the one that is switched on
    // decides what the rest of the list belongs to.
    const masters = all.filter((mod) => mod.meta?.isMaster);
    const keptMasters = masters.filter(chosen);
    const activeMaster = keptMasters.length ? deepest(keptMasters) : deepest(masters);

    function depth(mod: Mod, seen = new Set<string>()): number {
      const id = idOf(mod);
      if (!id || seen.has(id)) return 0;
      seen.add(id);
      const parent = mod.meta?.master ? byId[mod.meta.master] : undefined;
      return parent ? depth(parent, seen) + 1 : 0;
    }

    /** Deepest first: a mod chaining to `xcom1` beats `xcom1` */
    function deepest(list: Mod[]) {
      // A total conversion lives in `user/mods`, while `standard` holds the base
      // game masters and optional tweaks; prefer the former
      const userMasters = list.filter((mod) => !/[/\\]standard[/\\]/i.test(mod.dir));
      return (userMasters.length ? userMasters : list).sort((a, b) => depth(b) - depth(a))[0];
    }

    /**
     * The chain from a master down to the base game, in load order.
     *
     * An inactive master in the middle is still loaded, which is what the game
     * does: `FileMap::setup` walks up from every enabled mod through its
     * `master` links without consulting the flag. Those mods are marked as a
     * dependency so the pedia can tell them apart from the player's own choice.
     */
    const chain: Mod[] = [];
    const chainSeen = new Set<string>();
    for (let mod: Mod | undefined = activeMaster; mod; ) {
      const key = idOf(mod) ?? "";
      if (chainSeen.has(key)) break;
      chainSeen.add(key);
      chain.unshift(mod);
      mod = mod.meta?.master ? byId[mod.meta.master] : undefined;
    }
    for (const mod of chain) if (!chosen(mod)) mod.dependency = true;

    const masterId = activeMaster ? idOf(activeMaster) : undefined;

    /** Whether a builtin mod is the per-pack helper rather than XPedia's base */
    const isHelper = (mod: Mod) => /^xhelper-/i.test(mod.dir.split(/[/\\]/).pop() ?? "");

    /** Sorting key: `[group, position within the group]` */
    const order = (mod: Mod): [number, number] => {
      if (mod.common) return [0, 0];
      // Builtin mods belong to XPedia, not to the pack, and exist to fill the
      // gaps in the pack's own text. They therefore go underneath every mod the
      // pack brought, so a string the pack translates always wins. XPedia's
      // shared base goes before the per-pack helper, which then overrides it.
      if (mod.builtin) return [1, isHelper(mod) ? 1 : 0];
      // A pack mod naming a master the pack does not contain cannot be placed by
      // the chain. It is the one the pack is about, or a dependency of it, so it
      // goes after the builtins but still underneath the chain's own order.
      if (mod.meta?.master && !byId[mod.meta.master]) return [2, 0];
      const i = chain.indexOf(mod);
      if (i >= 0) return [3, i];
      return [4, 0];
    };

    const active = all.filter((mod) => {
      if (mod.common || chain.includes(mod)) return true;
      // Builtin mods ship inside XPedia, so they are always loaded: they are not
      // something a pack installs or enables, and their metadata must not have to
      // name the pack's master to survive the filter below. This is also what
      // lets the per-pack helper be declared against XPedia's own base.
      if (mod.builtin) return true;
      if (!mod.meta || Object.keys(mod.meta).length === 0) return true;
      // What the player switched off in the game's own mod list. Only the mods
      // that nothing enabled depends on get this far, so a disabled master is
      // still loaded above through the chain.
      if (!chosen(mod)) return false;
      // A pack can be a single mod packed on its own rather than a whole
      // OpenXcom install: `Final Mod Pack/metadata.yml` declares `master: xcom1`
      // and is not a master itself, because xcom1 ships with the game. With no
      // master inside the pack there is nothing to filter against, and the mod
      // the user uploaded is the one they want to read, so load everything.
      if (!masterId) return true;
      // Dependants of the active master only; this drops xcom2's TFTD mods
      return mod.meta.master === masterId;
    });

    return active.sort((a, b) => {
      const [ga, pa] = order(a),
        [gb, pb] = order(b);
      return ga - gb || pa - pb;
    });
  }

  loadProcessedMods(data: ProcessedRuleset) {
    this.meta = mainMod(data.mods ?? [])?.meta ?? {};
    this.mods = data.mods ?? [];
    this.resourceMap = data.resources ?? {};
    this.langs = data.langs ?? {};
    this.langNames = Object.keys(this.langs)
      // `icon` is an emoji map, and a language whose file produced no strings
      // at all would be a dead, blank entry in the dropdown
      .filter(
        (name) =>
          name !== "icon" && this.langs[name] != null && typeof this.langs[name] === "object",
      )
      .sort((a, b) => langWeight(b) - langWeight(a));

    function langWeight(name: string) {
      // The default language always leads the list, whatever its size
      if (name === defaultLanguage) return Infinity;
      return Object.keys(data.langs?.[name] ?? {}).length;
    }

    // Language buttons are labelled with a country flag
    for (const name of this.langNames) {
      if (!this.langs[defaultLanguage][name]) {
        const country = name.match(/([a-z]+)/i);
        const flag = country?.length ? getFlagEmoji(country[1]) : undefined;
        if (flag) this.langs[defaultLanguage][name] = flag;
      }
    }

    this.parseRuls(data.mods ?? []);
    this.selectLang(defaultLanguage);
  }

  selectLang(name: string) {
    if (!this.langs[name]) {
      console.warn(`No ${name} in this pack, staying on ${this.langName ?? defaultLanguage}`);
      return false;
    }

    this.langName = name;

    if (name === defaultLanguage) {
      this.lang = this.langs[defaultLanguage];
    } else {
      this.convertLang(name);
      this.lang = { ...this.langs[defaultLanguage], ...this.langs[name] };
    }

    if (!this.search[name]) this.search[name] = new Search();

    return true;
  }

  /** Full text search over the current language's article index */
  findArticles(query: string) {
    if (this.langName == null) return undefined;
    const search = this.search[this.langName];
    return search?.findArticles(query);
  }

  bodiesCompare(strs: string[]) {
    for (const i in strs) {
      if (strs[i].length === 2)
        strs[i] = `${strs[i].charAt(0) === "M" ? "A" : "B"}0${strs[i].substr(1)}`;
    }
    return strs[0] > strs[1] ? 1 : -1;
  }

  article(id: string) {
    const redirect = this.redirect[id];
    const a = (redirect && this.articles[redirect]) || this.articles[id];
    return a;
  }

  /** Sort strings by their translated values */
  sortStringsAndNumbers(s: string[]) {
    let tl: [string, string][] = s.map((s) => [s, this.tr(s) ?? s]);
    tl = tl.sort((a, b) => comparator(a[1], b[1]));
    return tl.map((a) => a[0]);
  }
  /*sortIds(s: {id:string}[]) {
    return this.sortStrings(s.map(v=>v.id)).map(v=?);
  }*/
}

/**
 * Collator for every name sort in the pedia, per selected language.
 *
 * `localeCompare` with an options object constructs a collator on each call, and
 * a section sort makes thousands of them: the 2904-article `RESEARCH` section
 * cost ~90 ms, almost all of it in collator setup rather than comparison. One
 * cached collator per language gives an order that is identical to the
 * `localeCompare` call it replaces and costs a fraction of that.
 *
 * The collator must follow the pack's language, not the browser's: the
 * browser's default locale decides whether Latin letters sort before or after
 * Cyrillic (and where `«` falls), so two viewers with different browser
 * languages got different alphabetical orders for the same Russian list.
 * `Section._sorted` already caches the order per language, so the collator
 * belongs per language too.
 *
 * `numeric` keeps "Clip 2" before "Clip 10"; `sensitivity: "base"` makes case
 * and accents not decide the order, so a pack's own capitalisation does not
 * scatter its entries.
 */
const nameCollators = new Map<string, Intl.Collator>();

function nameCollatorFor(langName: string | null | undefined): Intl.Collator {
  const key = langName ?? "";
  let collator = nameCollators.get(key);
  if (!collator) {
    let locales: string | undefined;
    if (langName) {
      try {
        // Validate (and normalize) the tag: a pack language name that is not
        // a valid BCP 47 tag must not take the whole pedia down with it.
        locales = new Intl.Collator(langName).resolvedOptions().locale;
      } catch {
        locales = undefined;
      }
    }
    collator = new Intl.Collator(locales, { numeric: true, sensitivity: "base" });
    nameCollators.set(key, collator);
  }
  return collator;
}

export function comparator(a: unknown, b: unknown) {
  return nameCollatorFor(rul?.langName).compare(String(a ?? ""), String(b ?? ""));
}

/** Main class to figure what to do with data in Ruls */
export const entryConstructors: {
  [collection: string]: new (raw: RawEntry, collection: string) => Entry;
} = {
  items: Item,
  // Before `armors`: an `Armor` pushes itself into `rul.soldiers[unit].armors`
  // for every crew type it lists, so those crew types have to exist by then.
  // This is also the order the old ruleset parsed them in.
  soldiers: Soldiers,
  armors: Armor,
  units: Unit,
  crafts: Craft,
  craftWeapons: CraftWeapon,
  facilities: Facility,
  events: EventEntry,
  eventScripts: EventScript,
  soldierTransformation: SoldierTransformation,
  startingConditions: StartingConditions,
  missionScripts: MissionScript,
  alienDeployments: AlienDeployment,
  research: Research,
  manufacture: Manufacture,
  damageTypes: DamageType,
  voiceSets: VoiceSet,
  // Before `commendations`: a `Commendation` looks up its stages in
  // `rul.soldierBonuses` while it is being constructed, so the bonuses have to
  // exist by then
  soldierBonuses: SoldierBonus,
  commendations: Commendation,

  ufos: SimpleEntry,
  battleTypes: SimpleEntry,
  alienRaces: SimpleEntry,
  countries: SimpleEntry,
  weaponTypes: SimpleEntry,
  enviroEffects: SimpleEntry,
  terrains: SimpleEntry,
  mapScripts: SimpleEntry,
  stats: SimpleEntry,
  alienMissions: SimpleEntry,
  // Regions and trajectories are real pages: a region is what a mission targets
  // and a trajectory is the path its UFOs fly, and both are referenced from
  // fields that render as plain text today
  regions: Region,
  ufoTrajectories: UfoTrajectory,
  // The raw table is called `invs`, so the constructor is registered under that
  // name; the entry itself files into `inventorySections`, which is what items
  // crosslink their `supportedInventorySections` to
  invs: InventorySection,
};

/**
 * Extensions the engine will look for next to a music track, from the order it
 * tries them in (`Mod.cpp`, `exts[]`). The player's `preferredMusic` decides
 * which one is used, and it is not in the ruleset, so playback has to try them
 * in turn rather than name a single file.
 */
export const audioExtensions = [".ogg", ".flac", ".mp3", ".mod", ".wav", ".mid"];

/** The CAT file a sound field's slot indexes into, from the ruleset reference */
export const soundCatOf: { [field: string]: string } = {
  hitSound: "BATTLE.CAT",
  fireSound: "BATTLE.CAT",
  placeSound: "GEO.CAT",
  alertSound: "GEO.CAT",
  selectBaseSound: "GEO.CAT",
  selectSound: "GEO.CAT",
  startDogfightSound: "GEO.CAT",
  takeoffSound: "GEO.CAT",
};

/**
 * The CAT a sound field reads from, given the collection the entry is in.
 *
 * `hitSound` and `fireSound` are the awkward ones: the same name means a
 * battlescape sound on an item and a geoscape sound on a facility or a UFO.
 */
export function soundCat(field: string, collection?: string) {
  if (
    (field === "hitSound" || field === "fireSound") &&
    (collection === "facilities" || collection === "ufos")
  )
    return "GEO.CAT";
  return soundCatOf[field] ?? "BATTLE.CAT";
}

/**
 * The ids inside a weighted table.
 *
 * The engine's weighted lists are sparse maps from a month (or difficulty) to a
 * set of ids, written as `{ 0: {...}, 3: {...} }`; the modern array form is also
 * accepted. Only the ids matter here, since the pedia shows who can be chosen
 * rather than how the odds evolve over time.
 */
export function regionNamesOf(weights: unknown) {
  const out = new Set<string>();
  if (weights == null || typeof weights !== "object") return out;
  for (const block of Array.isArray(weights) ? weights : Object.values(weights))
    if (block && typeof block === "object" && !Array.isArray(block))
      for (const id of Object.keys(block)) out.add(id);
  return out;
}

/**
 * The mission ids a region's own `missionWeights` names.
 *
 * A region's table is flat (`STR_ALIEN_RESEARCH: 14`), where `regionNamesOf`
 * reads only the month-bucketed form, so the keys with a numeric weight are
 * ids here, and a month-bucketed table falls through to `regionNamesOf`.
 */
function regionMissionIds(region: Region) {
  const out = regionNamesOf(region.missionWeights);
  const weights = region.missionWeights;
  if (weights != null && typeof weights === "object" && !Array.isArray(weights))
    for (const [id, weight] of Object.entries(weights))
      if (typeof weight === "number" || typeof weight === "string") out.add(id);
  return out;
}

export const statsList = [
  "tu",
  "stamina",
  "health",
  "bravery",
  "reactions",
  "firing",
  "throwing",
  "strength",
  "psiStrength",
  "psiSkill",
  "melee",
];

export const damageTypes = [
  "STR_DAMAGE_NONE",
  "STR_DAMAGE_ARMOR_PIERCING",
  "STR_DAMAGE_INCENDIARY",
  "STR_DAMAGE_HIGH_EXPLOSIVE",
  "STR_DAMAGE_LASER_BEAM",
  "STR_DAMAGE_PLASMA_BEAM",
  "STR_DAMAGE_STUN",
  "STR_DAMAGE_MELEE",
  "STR_DAMAGE_ACID",
  "STR_DAMAGE_SMOKE",
  "STR_DAMAGE_10",
  "STR_DAMAGE_11",
  "STR_DAMAGE_12",
  "STR_DAMAGE_13",
  "STR_DAMAGE_14",
  "STR_DAMAGE_15",
  "STR_DAMAGE_16",
  "STR_DAMAGE_17",
  "STR_DAMAGE_18",
  "STR_DAMAGE_19",
  "STR_DAMAGE_20",
  "STR_DAMAGE_21",
  "STR_DAMAGE_22",
  "STR_MANA",
];

export const internalDamageTypes = [
  "DT_NONE",
  "DT_AP",
  "DT_IN",
  "DT_HE",
  "DT_LASER",
  "DT_PLASMA",
  "DT_STUN",
  "DT_MELEE",
  "DT_ACID",
  "DT_SMOKE",
  "DT_10",
  "DT_11",
  "DT_12",
  "DT_13",
  "DT_14",
  "DT_15",
  "DT_16",
  "DT_17",
  "DT_18",
  "DT_19",
];

/**
 * Resolves a damage type to its index in `damageTypes`.
 *
 * Mods write it either as an index (`3`) or as a name (`STR_DAMAGE_ARMOR_PIERCING`,
 * `DT_AP`). Returns null for anything that does not name a known damage type, so
 * callers do not create a bogus entry with an `undefined` id.
 */
export function damageTypeIndex(value: unknown): number | null {
  if (value == null) return null;

  if (typeof value === "string") {
    let idx = damageTypes.indexOf(value);
    if (idx !== -1) return idx;
    idx = internalDamageTypes.indexOf(value);
    if (idx !== -1 && idx < damageTypes.length) return idx;
    // A numeric string is still an index
    if (!/^\d+$/.test(value.trim())) return null;
  }

  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n >= damageTypes.length) return null;
  return n;
}

export const killStatuses = [
  "STATUS_DEAD",
  "STATUS_UNCONSCIOUS",
  "STATUS_PANICKED",
  "STATUS_TURNING",
];
export const killFactions = ["FACTION_HOSTILE", "FACTION_NEUTRAL", "FACTION_PLAYER"];

export const battleTypes = [
  "ammo",
  "melee",
  "snap",
  "aimed",
  "auto",
  "throw",
  "psi",
  "panic",
  "mindControl",
  "use",
];

export const internalBattleTypes = [
  "BT_NONE",
  "BT_FIREARM",
  "BT_AMMO",
  "BT_MELEE",
  "BT_GRENADE",
  "BT_PROXIMITYGRENADE",
  "BT_MEDIKIT",
  "BT_SCANNER",
  "BT_MINDPROBE",
  "BT_PSIAMP",
  "BT_FLARE",
  "BT_CORPSE",
];

export const battleStats = ["time", "energy", "morale", "health", "stun", "mana"];

export { entryKey, rawId, stampUid, unknownIdFields } from "./Entry";

export function backLink2(
  entry: Entry,
  list: string[] | { [key: string]: unknown },
  to: { [id: string]: Entry } | string,
  field: string,
  field2: string,
) {
  backLink(entry.uid, list, to, field);
  addAllIfNew<unknown>(entry[field2] as unknown[], list);
}

export function backLink(
  id: string,
  list: unknown,
  to: { [id: string]: Entry } | string,
  field: string,
  collection?: string,
) {
  if (typeof to === "string") {
    collection = to;
    // Tables are registered on `rul` under their collection name, so the lookup
    // and the fallback both have to use it rather than the overwritten `to`
    const tables = rul as unknown as { [collection: string]: { [id: string]: Entry } };
    to = tables[collection];
    if (!to) to = tables[collection] = {};
  }
  if (list == null) return;
  if (typeof list === "object" && !Array.isArray(list)) {
    for (const key of Object.keys(list)) {
      let back = to[key];
      if (back == null && collection != null) {
        back = to[key] = new (entryConstructors[collection] || SimpleEntry)(
          { id: key },
          collection,
        );
      }
      if (back == null) continue;
      addFields(back, field, { [key]: (list as { [key: string]: unknown })[key] });
    }
  } else {
    if (!Array.isArray(list)) list = [list];

    for (const key of list as string[]) {
      // A missing key used to create an entry with an `undefined` id, which
      // then showed up as a blank article in a section
      if (key == null || key === "") continue;
      let back = to[key];
      if (back == null && collection != null)
        back = to[key] = new Entry(collection).from({ id: key });
      if (back == null) continue;
      addFields(back, field, [id]);
    }
  }
}

function addFields(entry: Entry, field: string, list: string[] | { [key: string]: unknown }) {
  if (entry == null || field == null || list == null) return;
  if (Array.isArray(list)) {
    entry[field] = entry[field] || [];
    for (const id of list) {
      const values = entry[field] as string[];
      if (values.indexOf(id) === -1) values.push(id);
    }
  } else {
    entry[field] = { ...(entry[field] || {}), ...list };
  }
}

/** Adds back links */
function crosslink(
  collection1: { [id: string]: Entry },
  prop1: string | ((v: Entry) => unknown),
  // A collection is either the table itself or the name of one on `rul`, which
  // `backLink` looks up; the named form is how the base-game tables are reached
  collection2: { [id: string]: Entry } | string,
  prop2: string,
  prefix?: string,
) {
  const f = typeof prop1 === "function" ? prop1 : (t: Entry) => t[prop1];
  for (const t of [...Object.values(collection1)] as Entry[]) {
    backLink(t.uid, f(t), collection2, prop2, prefix);
  }
}

export function stripPediaMarkup(t: string) {
  if (t != null && t.indexOf("{") !== -1) {
    t = t.replace(/\{NEWLINE\}/g, "\n");
    t = t.replace(/^\s+/g, "");
    t = t.replace(/\{[^}]+\}/g, " ");
  }
  return t;
}
