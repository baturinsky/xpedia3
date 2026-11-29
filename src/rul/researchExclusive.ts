/**
 * Exclusive (permanently blockable) research paths.
 *
 * A topic is *blocked* when another topic lists it in `disables`: completing
 * the other makes it unavailable for the rest of the campaign. For each
 * blocked topic the pedia shows what researching (or missing) it costs the
 * player — which topics strictly need it, and which need it only as one side
 * of a choice.
 *
 * Two different kinds of need are computed, both as a conjunction of
 * "one of these" clauses (CNF) over the blocked topics:
 *
 * - Strict: the blockable is the sole member of a clause, so every
 *   satisfying route needs it. A dependent is unreachable without it, using
 *   the same reachability as the bottleneck pass — `dependencies` and
 *   `requires` are AND, `unlocks` (seen backlinked as `unlockedByAnyOf`) and
 *   free grants are OR branches, and topics granted outside the tree are
 *   roots.
 * - Alternative (one of N): the blockable sits in a clause of size two or
 *   more, so the dependent needs it *or* one of the clause's other members.
 *   X-Piratez's Codex pairs are the canonical case: a pair topic lists both
 *   codexes in `dependencies` but is unlocked by either one alone, so
 *   finishing the pair needs GOLD or GREEN — and anything depending on the
 *   pair inherits that group.
 *
 * Singletons are the strict clauses; dropping clauses already satisfied by a
 * strict member leaves the pure alternative groups.
 *
 * Cycles break on the back edge (contribute nothing), the same stance as the
 * depth pass: members of a hard cycle cannot be finished the normal way.
 */

export type ExclusiveTopic = {
  name?: string;
  dependencies?: string[];
  requires?: string[];
  unlockedByAnyOf?: string[];
  getForFreeFrom?: string[];
  getOneFreeProtected?: { [guard: string]: string[] };
  disables?: string[];
};

export type AlternativeDependent = { topic: string; with: string[] };

export type ExclusiveResult = {
  blocked: Set<string>;
  strictDependents: Map<string, string[]>;
  alternativeDependents: Map<string, AlternativeDependent[]>;
  strictlyRequires: Map<string, string[]>;
  alternativelyRequires: Map<string, string[][]>;
};

const sortNames = (names: Iterable<string>): string[] => [...names].sort();
const clauseKey = (clause: string[]): string => clause.join("\u0001");
const isSubset = (a: string[], b: string[]): boolean => a.every((x) => b.includes(x));

/** Bound on clauses kept per topic: the smallest (strongest) ones survive. */
const MAX_CLAUSES = 64;

/**
 * Largest one-of group shown. A CNF clause is a choice — any one member
 * satisfies it — so a group is only a readable "needs one of" row while it
 * stays small. Larger clauses are cross-product artifacts of distributing
 * OR over AND: a topic reachable through several ceremonies, each needing
 * both variants of a path, is DNF-simple yet its CNF is dozens of size-5
 * clauses picking one variant per ceremony. X-Piratez's Codex has exactly
 * four sides, so 4 keeps every genuine Codex choice ("one of GOLD or
 * GREEN", "one of all four") while dropping those artifacts. Strict
 * singletons are unaffected — they are derived before this bound.
 */
const MAX_ALTERNATIVE_SIZE = 4;

function dedupeClauses(clauses: string[][]): string[][] {
  const byKey = new Map<string, string[]>();
  for (const raw of clauses) {
    const clause = sortNames(new Set(raw));
    if (clause.length === 0) continue;
    byKey.set(clauseKey(clause), clause);
  }
  // Subsumption: (A∨B) implies (A∨B∨C), so a clause that strictly contains
  // another is redundant. Keeping only the minimal antichain collapses the
  // cross-product duplicates — e.g. [GOLD,GRAY], [GOLD,GRAY,GREEN] and
  // [GOLD,GRAY,RED] all reduce to the first — and a clause beside a
  // singleton it contains is redundant for the same reason. Sorted by
  // length, each candidate only needs checking against the kept (smaller)
  // clauses.
  const sorted = [...byKey.values()].sort(
    (a, b) => a.length - b.length || clauseKey(a).localeCompare(clauseKey(b)),
  );
  const kept: string[][] = [];
  for (const clause of sorted) {
    if (kept.some((k) => isSubset(k, clause))) continue;
    kept.push(clause);
    if (kept.length >= MAX_CLAUSES) break;
  }
  kept.sort((a, b) => clauseKey(a).localeCompare(clauseKey(b)));
  return kept;
}

/** Clauses of an OR from the clauses of its AND-terms: (a∧b)∨(c∧d) = (a∨c)(a∨d)(b∨c)(b∨d). */
function orClauses(terms: string[][][]): string[][] {
  let result = terms[0];
  for (let i = 1; i < terms.length; i++) {
    const next = terms[i];
    if (result.length === 0 || next.length === 0) return [];
    const combined: string[][] = [];
    for (const a of result) {
      for (const b of next) {
        combined.push([...new Set([...a, ...b])]);
      }
    }
    result = dedupeClauses(combined);
  }
  return result;
}

export function computeResearchExclusive(
  research: { [name: string]: ExclusiveTopic },
  granted: Iterable<string> = [],
): ExclusiveResult {
  const names = Object.keys(research);
  const index = new Map(names.map((name, i) => [name, i]));
  const known = (list: unknown): string[] =>
    Array.isArray(list)
      ? list.filter((x): x is string => typeof x === "string" && index.has(x))
      : [];

  // Blocked: anything any topic disables.
  const blocked = new Set<string>();
  for (const topic of Object.values(research)) {
    for (const name of known(topic?.disables)) blocked.add(name);
  }

  const grantedIdx = new Set<string>();
  for (const name of granted) {
    if (index.has(name)) grantedIdx.add(name);
  }

  // Protected free grants per candidate: topic -> [granter, guard] pairs.
  const protPairs = new Map<string, [string, string][]>();
  for (const [name, topic] of Object.entries(research)) {
    const prot = topic?.getOneFreeProtected;
    if (prot == null || typeof prot !== "object") continue;
    for (const [guard, list] of Object.entries(prot)) {
      if (!index.has(guard) || !index.has(name)) continue;
      for (const cand of known(list)) {
        if (!protPairs.has(cand)) protPairs.set(cand, []);
        protPairs.get(cand)?.push([name, guard]);
      }
    }
  }

  const memo = new Map<string, string[][]>();
  const visiting = new Set<string>();

  const clausesOf = (name: string): string[][] => {
    const hit = memo.get(name);
    if (hit) return hit;
    if (visiting.has(name)) return [];
    visiting.add(name);
    const topic = research[name];
    const result = compute(name, topic);
    visiting.delete(name);
    memo.set(name, result);
    return result;
  };

  const andClauses = (deps: string[]): string[][] => {
    const out: string[][] = [];
    for (const dep of deps) {
      out.push(...clausesOf(dep));
      if (blocked.has(dep)) out.push([dep]);
    }
    return dedupeClauses(out);
  };

  const branchClauses = (sources: string[]): string[][] => {
    const out: string[][] = [];
    for (const src of sources) {
      out.push(...clausesOf(src));
      if (blocked.has(src)) out.push([src]);
    }
    return dedupeClauses(out);
  };

  // One OR alternative on its own: either this shortcut/grant source is
  // reached or it is not. All sources of one kind are separate alternatives,
  // not one conjunction — a pair topic is unlocked by GOLD *or* GREEN, not
  // by both.
  const singleBranch = (src: string): string[][] => branchClauses([src]);

  const compute = (name: string, topic: ExclusiveTopic | undefined): string[][] => {
    if (grantedIdx.has(name)) return [];
    // `requires` is never bypassed: a separate conjunction outside the OR.
    const requires = known(topic?.requires).filter((d) => d !== name);
    const requiresClauses = andClauses(requires);
    const deps = known(topic?.dependencies).filter((d) => d !== name);
    const depsClauses = andClauses(deps);

    const shortcuts = known(topic?.unlockedByAnyOf).filter((d) => d !== name);
    const granters = known(topic?.getForFreeFrom).filter((d) => d !== name);
    const protectedBranches = (protPairs.get(name) ?? []).map(([g, guard]) =>
      branchClauses([g, guard]),
    );

    const terms: string[][][] = [];
    if (shortcuts.length || granters.length || protectedBranches.length) {
      terms.push(depsClauses);
      terms.push(...shortcuts.map(singleBranch));
      terms.push(...granters.map(singleBranch));
      terms.push(...protectedBranches);
      // One route needing no blocked topic makes the topic need none at all.
      if (terms.some((t) => t.length === 0)) return requiresClauses;
      return dedupeClauses([...requiresClauses, ...orClauses(terms)]);
    }
    return dedupeClauses([...requiresClauses, ...depsClauses]);
  };

  const strictDependents = new Map<string, string[]>();
  const alternativeDependents = new Map<string, AlternativeDependent[]>();
  const strictlyRequires = new Map<string, string[]>();
  const alternativelyRequires = new Map<string, string[][]>();

  const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key) ?? [];
    list.push(value);
    map.set(key, list);
  };

  for (const name of names) {
    const clauses = clausesOf(name);
    if (!clauses.length) continue;
    // Strict blockables are the singleton clauses: a clause of size one can
    // only be satisfied by its sole member. A larger clause's members are
    // alternatives for each other — setting any one of them false leaves the
    // clause satisfiable by another, so none of them is entailed alone.
    const strictList = sortNames(new Set(clauses.filter((c) => c.length === 1).map((c) => c[0])));
    if (strictList.length) {
      strictlyRequires.set(name, strictList);
      for (const p of strictList) {
        if (p === name || !blocked.has(p)) continue;
        push(strictDependents, p, name);
      }
    }
    const strictSet = new Set(strictList);
    const alternativeGroups = dedupeClauses(
      clauses.filter(
        (c) => c.length > 1 && c.length <= MAX_ALTERNATIVE_SIZE && !c.some((b) => strictSet.has(b)),
      ),
    );
    if (alternativeGroups.length) {
      alternativelyRequires.set(name, alternativeGroups);
      for (const group of alternativeGroups) {
        for (const p of group) {
          if (p === name || !blocked.has(p)) continue;
          push(alternativeDependents, p, { topic: name, with: group });
        }
      }
    }
  }

  // Deterministic order: sort each list by topic. Alternatives dedupe per
  // topic, keeping the smallest (strongest) group: a topic needing
  // (GOLD∨GRAY) and (GOLD∨RED) contains GOLD in two clauses, but one row
  // per topic is what the blocked topic's page can show.
  for (const [key, list] of strictDependents) {
    strictDependents.set(key, [...new Set(list)].sort());
  }
  for (const [key, list] of alternativeDependents) {
    const best = new Map<string, AlternativeDependent>();
    for (const e of list) {
      const cur = best.get(e.topic);
      if (
        cur == null ||
        e.with.length < cur.with.length ||
        (e.with.length === cur.with.length && clauseKey(e.with) < clauseKey(cur.with))
      ) {
        best.set(e.topic, e);
      }
    }
    const deduped = [...best.values()];
    deduped.sort(
      (a, b) =>
        a.topic.localeCompare(b.topic) || clauseKey(a.with).localeCompare(clauseKey(b.with)),
    );
    alternativeDependents.set(key, deduped);
  }

  return {
    blocked,
    strictDependents,
    alternativeDependents,
    strictlyRequires,
    alternativelyRequires,
  };
}
