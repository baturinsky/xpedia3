/**
 * React keys for a section table's rows, in the rows' order.
 *
 * A row is named by its `sortField("id", true)` value, but that is not unique:
 * attacks are rows of their item's table and every attack of one item answers
 * with the item's uid. With duplicate keys React cannot tell the rows apart
 * and a re-sort leaves the old order on screen — the arrow moves, the rows do
 * not. Later copies of a repeated id get a `#n` suffix, so every row has the
 * key React needs to actually move it.
 */
export function uniqueRowKeys(ids: string[]): string[] {
  const seen = new Set<string>();
  const count = new Map<string, number>();
  return ids.map((id) => {
    let n = count.get(id) ?? 0;
    let key = n === 0 ? id : `${id}#${n}`;
    // A literal "#n" inside another id can land on a generated key, so the
    // suffix climbs until the key is actually free.
    while (seen.has(key)) {
      n++;
      key = `${id}#${n}`;
    }
    count.set(id, n + 1);
    seen.add(key);
    return key;
  });
}
