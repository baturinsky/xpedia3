/**
 * What a search result groups by.
 *
 * Each found article is filed under every section it belongs to (an
 * article in two sections is written in both), and groups whose lists
 * come out exactly the same are shown together under one heading, so a
 * category the pack lists twice does not print the same links twice.
 * Groups and the sections inside a merged heading follow the same
 * alphabetical order the categories use (`sortStringsAndNumbers`); the
 * order of the links inside a group is decided by the caller, which
 * honours the `A-Z` toggle.
 */

export interface SearchGroup {
  sections: string[];
  links: string[];
}

const MAX_PER_SECTION = 200;

/**
 * Group `found` ids by the sections their articles belong to.
 *
 * `sectionsOf` returns an article's section ids (empty for an article
 * with no section, filed under "Other"); `sortIds` is
 * `Ruleset.sortStringsAndNumbers`, handed in so this module stays free of
 * the ruleset. Groups are ordered by their first section, and two groups
 * with the same set of links are merged into one group whose heading
 * lists both sections.
 */
export function groupSearchResults(
  found: string[],
  sectionsOf: (id: string) => string[],
  sortIds: (ids: string[]) => string[],
): SearchGroup[] {
  const bySection = new Map<string, string[]>();
  for (const id of found) {
    const sections = sectionsOf(id);
    const buckets = sections.length ? sections : ["Other"];
    for (const section of buckets) {
      const list = bySection.get(section) ?? [];
      if (!list.includes(id)) list.push(id);
      bySection.set(section, list);
    }
  }

  // Merge groups with an identical set of links: the same articles in a
  // different found order are the same list, so the comparison key is
  // the alphabetically sorted ids.
  const merged = new Map<string, SearchGroup>();
  for (const [section, links] of bySection) {
    const capped = links.slice(0, MAX_PER_SECTION);
    const key = sortIds([...capped]).join("\0");
    const existing = merged.get(key);
    if (existing) {
      if (!existing.sections.includes(section)) existing.sections.push(section);
    } else {
      merged.set(key, { sections: [section], links: capped });
    }
  }

  const groups = [...merged.values()];
  for (const group of groups) group.sections = sortIds(group.sections);
  groups.sort((a, b) => {
    const order = sortIds([a.sections[0], b.sections[0]]);
    return order[0] === a.sections[0] ? -1 : 1;
  });
  return groups;
}
