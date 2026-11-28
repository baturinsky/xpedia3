import { damageTypes, rul } from "../rul/Ruleset";
import type { TagRow } from "../rul/tagInterpretation";
import { interpretTags } from "../rul/tagInterpretation";
import { Subheader } from "./components";
import { Val } from "./Val";

/** The label of one interpreted row: head, optional damage type, optional stat
 *  noun, and for vampirism an optional "(vs …)" damage type. The damage-type
 *  index goes through the ordinary lookup, as on `Item`'s damageType field. */
const TagLabel = ({ row }: { row: TagRow }) => (
  <>
    <Val of={row.labelKey} capital={true} />
    {row.dt != null && (
      <>
        {" "}
        <Val of={damageTypes[row.dt] ?? rul.damageTypeName(row.dt)} />
      </>
    )}
    {row.statKey != null && (
      <>
        {" "}
        <Val of={row.statKey} />
      </>
    )}
    {row.vsDt != null && (
      <>
        {" "}
        <Val of="xpediaTagsVs" /> <Val of={damageTypes[row.vsDt] ?? rul.damageTypeName(row.vsDt)} />
      </>
    )}
  </>
);

/**
 * The interpreted "Tags" subtable: known tag families in plain language,
 * followed by whatever the interpreter does not know, verbatim. Nothing when
 * the entry states no tags. A `rows` renderer, so it lands after the normal
 * rows like every other subtable.
 */
export const TagsRows = ({ tags }: { tags?: Record<string, number | string> }) => {
  const { rows, raw } = interpretTags(tags);
  if (rows.length === 0 && raw.length === 0) return null;
  return (
    <>
      <Subheader text="tags" />
      {rows.map((row) => (
        <tr key={row.key}>
          <td className="row-name">
            <TagLabel row={row} />
          </td>
          <td>{row.valueText}</td>
        </tr>
      ))}
      {raw.map((tag) => (
        <tr key={tag.name}>
          <td className="row-name">
            {/* Plain text, not `Val`: the name is not a language key, and `Val`
                would prettify (or blank) it — the point is to show it verbatim. */}
            <span className="nobr">{tag.name}</span>
          </td>
          <td>{String(tag.value)}</td>
        </tr>
      ))}
    </>
  );
};
