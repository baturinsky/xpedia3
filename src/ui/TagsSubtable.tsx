import { damageTypes, rul } from "../rul/Ruleset";
import type { TagRow } from "../rul/tagInterpretation";
import { interpretTags, resistSlotPeers } from "../rul/tagInterpretation";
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

/** One tag row's name, verbatim, linking to the tag's own page so the
 *  declaration, the scripts using it and the gear carrying it are one click
 *  away. Plain text `Val` would prettify it, hence the plain anchor. */
const TagName = ({ name }: { name: string }) => (
  <a className="nobr" href={`##${name}`}>
    {name}
  </a>
);
/** Links to the extended scripts that read or write a tag, so the tag's meaning
 *  (`TagsSubtable`'s interpreter knows the big mods' families, but a pack's
 *  private flag is only explained by its script) is one click away. */
const ScriptLinks = ({ tag }: { tag: string }) => {
  const scripts = rul.extendedScriptsByTag?.[tag] ?? [];
  if (!scripts.length) return null;
  return (
    <>
      {scripts.map((id) => (
        <span key={id}>
          {" · "}
          <Val of={id} />
        </span>
      ))}
    </>
  );
};
/**
 * The interpreted "Tags" subtable: known tag families in plain language,
 * followed by whatever the interpreter does not know, verbatim. Nothing when
 * the entry states no tags. A `rows` renderer, so it lands after the normal
 * rows like every other subtable.
 */
export const TagsRows = ({
  tags,
  currentId,
}: {
  tags?: Record<string, number | string>;
  currentId?: string;
}) => {
  const { rows, raw } = interpretTags(tags);
  const slot =
    typeof tags?.ITEM_RESIST_SLOT_INDEX === "number" ? tags.ITEM_RESIST_SLOT_INDEX : null;
  const peers =
    slot != null && currentId != null ? resistSlotPeers(rul.items ?? {}, slot, currentId) : [];
  if (rows.length === 0 && raw.length === 0) return null;
  return (
    <>
      <Subheader text="tags" />
      {rows.map((row) => (
        <tr key={row.key}>
          <td className="row-name">
            <TagLabel row={row} />
          </td>
          <td>
            {row.valueKey != null ? <Val of={row.valueKey} /> : row.valueText}
            {row.detailsHref != null && (
              <>
                {" "}
                (
                <a href={row.detailsHref}>
                  <Val of="xpediaTagsDetails" />
                </a>
                )
              </>
            )}
            {" · "}
            <TagName name={row.key} />
            <ScriptLinks tag={row.key} />
          </td>
        </tr>
      ))}
      {slot != null && currentId != null && (
        <tr>
          <td className="row-name tags-peer-name">
            <Val of="xpediaTagsOtherSlotItems" capital={true} />
          </td>
          <td>
            {peers.length > 0 ? <Val of={peers} sorted /> : <Val of="xpediaTagsNoOtherSlotItems" />}
          </td>
        </tr>
      )}
      {raw.map((tag) => (
        <tr key={tag.name}>
          <td className="row-name">
            <TagName name={tag.name} />
          </td>
          <td>
            {String(tag.value)}
            <ScriptLinks tag={tag.name} />
          </td>
        </tr>
      ))}
    </>
  );
};
