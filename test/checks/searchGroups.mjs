/**
 * Search results are grouped by the section the found article belongs
 * to. An article in two sections is listed in both, and two sections
 * whose groups come out with exactly the same links share one heading
 * (`Items: ...` / `Commendations/condemnations: a, b, c`) instead of
 * printing the same list twice. An article with no section is filed
 * under "Other", and a section shows at most 200 results.
 */
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";

await ensureBuilt();
const { groupSearchResults } = await import("../.gen/searchgroups.mjs");

const sortIds = (ids) => [...ids].sort();
const sectionsOf = (map) => (id) => map[id] ?? [];

eq(
  groupSearchResults(
    ["x", "y", "z"],
    sectionsOf({ x: ["Items"], y: ["Items"], z: ["Items"] }),
    sortIds,
  ),
  [{ sections: ["Items"], links: ["x", "y", "z"] }],
  "one section, one group, found order kept inside it",
);

eq(
  groupSearchResults(
    ["a", "b"],
    sectionsOf({ a: ["Items", "Commendations"], b: ["Items", "Commendations"] }),
    sortIds,
  ),
  [{ sections: ["Commendations", "Items"], links: ["a", "b"] }],
  "an article in two sections is listed in both, and identical lists merge",
);

eq(
  groupSearchResults(
    ["a", "b", "c"],
    sectionsOf({ a: ["Items"], b: ["Items", "Commendations"], c: ["Commendations"] }),
    sortIds,
  ),
  [
    { sections: ["Commendations"], links: ["b", "c"] },
    { sections: ["Items"], links: ["a", "b"] },
  ],
  "different lists stay separate, groups ordered by first section",
);

eq(
  groupSearchResults(["a", "b"], sectionsOf({ a: ["Items"], b: ["Units"] }), sortIds),
  [
    { sections: ["Items"], links: ["a"] },
    { sections: ["Units"], links: ["b"] },
  ],
  "single-article sections group by their own section",
);

eq(
  groupSearchResults(["a", "b"], sectionsOf({ a: [], b: ["Items"] }), sortIds),
  [
    { sections: ["Items"], links: ["b"] },
    { sections: ["Other"], links: ["a"] },
  ],
  "an article with no section is filed under Other",
);

eq(
  groupSearchResults(["b", "a"], sectionsOf({ a: ["Items"], b: ["Items", "Items"] }), sortIds),
  [{ sections: ["Items"], links: ["b", "a"] }],
  "a repeated section for one article does not duplicate the link",
);

eq(
  groupSearchResults(
    ["a", "b"],
    sectionsOf({ a: ["Zeta", "Alpha"], b: ["Zeta", "Alpha"] }),
    sortIds,
  ),
  [{ sections: ["Alpha", "Zeta"], links: ["a", "b"] }],
  "merged headings list their sections alphabetically",
);

eq(
  groupSearchResults(["b", "a"], sectionsOf({ a: ["Alpha"], b: ["Zeta"] }), sortIds),
  [
    { sections: ["Alpha"], links: ["a"] },
    { sections: ["Zeta"], links: ["b"] },
  ],
  "group order follows the alphabetical section order, not found order",
);

const many = Array.from({ length: 250 }, (_, i) => `id${i}`);
const big = groupSearchResults(
  many,
  sectionsOf(Object.fromEntries(many.map((id) => [id, ["Items"]]))),
  sortIds,
);
eq(big.length, 1, "one big section is one group");
eq(big[0].links.length, 200, "a section shows at most 200 results");
eq(big[0].links[0], "id0", "the cap keeps the first 200 in found order");
eq(big[0].links.at(-1), "id199", "the cap drops the rest");

eq(groupSearchResults([], sectionsOf({}), sortIds), [], "no results, no groups");

report();
