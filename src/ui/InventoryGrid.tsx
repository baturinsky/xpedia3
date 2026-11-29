import { armorBlockedBy, inventoryCell, layoutInventory } from "../rul/inventoryLayout";
import { rul } from "../rul/Ruleset";
import { state } from "../state";
import { Val } from "./Val";

/**
 * One colour per section, so the legend line and the diagram agree. The hue
 * steps by the golden angle, which keeps neighbouring sections distinct for
 * any section count a pack declares (XPiratez has twelve).
 */
const sectionColor = (index: number) => `hsl(${(index * 137.5) % 360} 65% 45%)`;

/**
 * The soldier's inventory as the game draws it: a small SVG of the worn
 * sections at their screen positions (cropped to the sections, so no empty
 * margins), their cells filled in each section's colour, with the legend
 * beside it.
 *
 * Sections are the pack's, not the armor's — the engine draws the same
 * `invs` table for every armor that allows an inventory (`Armor::hasInventory`,
 * `Inventory::drawGrid`), and `Armor` has no per-section enablement of its
 * own, only `allowInv`. What does differ per armor is which cells its fixed
 * built-in items sit in — packs block sections with `INV_NULL_*` items — so
 * armor pages also pass their `builtInWeapons` and those cells draw as an X
 * on an empty background. The section pages reuse the same diagram with
 * their own section highlighted.
 */
export const InventoryGrid = ({
  highlight,
  builtIn,
  heading,
}: {
  highlight?: string;
  builtIn?: string[];
  heading?: boolean;
}) => {
  const layout = layoutInventory(Object.values(rul.inventorySections ?? {}));
  if (layout.placed.length === 0) return null;
  const blockedBy = armorBlockedBy(layout, builtIn, rul.items ?? {});

  // Crop the 320x200 screen canvas to the placed sections, with a small
  // margin so edge strokes are not clipped.
  const pad = 2;
  const minX = Math.min(...layout.placed.map((p) => p.x)) - pad;
  const minY = Math.min(...layout.placed.map((p) => p.y)) - pad;
  const maxX = Math.max(...layout.placed.map((p) => p.x + p.width * inventoryCell)) + pad;
  const maxY = Math.max(...layout.placed.map((p) => p.y + p.height * inventoryCell)) + pad;
  const viewW = maxX - minX;
  const viewH = maxY - minY;

  return (
    <div className="inventory-grid">
      <div className="inventory-grid-body">
        <svg
          className="inventory-svg"
          viewBox={`${minX} ${minY} ${viewW} ${viewH}`}
          width={viewW}
          height={viewH}
          role="img"
          aria-label="Inventory slot layout"
        >
          {layout.placed.map((section, index) => {
            const fill = sectionColor(index);
            const isHighlight = section.uid === highlight;
            const sectionBlocked = blockedBy[section.uid] ?? {};
            return (
              <g key={section.uid} className="inventory-svg-section">
                <title>{section.uid}</title>
                {[...section.cells].map((key) => {
                  const [gx, gy] = key.split(",").map(Number);
                  const x = section.x + gx * inventoryCell;
                  const y = section.y + gy * inventoryCell;
                  const opacity = isHighlight || highlight == null ? 1 : 0.35;
                  const blocker = sectionBlocked[key];
                  if (blocker) {
                    const inset = 3;
                    return (
                      <g key={key} opacity={opacity}>
                        <title>{blocker}</title>
                        <line
                          x1={x + inset}
                          y1={y + inset}
                          x2={x + inventoryCell - inset}
                          y2={y + inventoryCell - inset}
                          stroke="var(--text)"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                        />
                        <line
                          x1={x + inventoryCell - inset}
                          y1={y + inset}
                          x2={x + inset}
                          y2={y + inventoryCell - inset}
                          stroke="var(--text)"
                          strokeWidth={1}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    );
                  }
                  return (
                    <rect
                      key={key}
                      className="inventory-svg-cell"
                      x={x}
                      y={y}
                      width={inventoryCell}
                      height={inventoryCell}
                      fill={fill}
                      opacity={opacity}
                      stroke={isHighlight ? "var(--text)" : "rgba(0,0,0,0.5)"}
                      strokeWidth={isHighlight ? 2 : 1}
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        <div className="inventory-side">
          {heading ? (
            <div className="inventory-heading">
              <Val of="xpediaInventoryLayout" />
            </div>
          ) : null}
          <div className="inventory-legend">
            {layout.placed.map((section, index) => {
              const label = state.revealed ? section.uid : rul.tr(section.uid);
              // Packs blank some labels on purpose in every language but one
              // (XPiratez' `STR_BACK_PACK` is a space outside `ru.yml`), so the
              // pedia falls back to the internal name rather than showing
              // nothing but the tooltip marker.
              const display = label?.trim() ? label : section.uid;
              return (
                <a
                  key={section.uid}
                  className="inventory-legend-item"
                  href={`##${section.uid}`}
                  title={section.uid}
                  style={{ color: sectionColor(index) }}
                >
                  <span className="nobr">{display}</span>
                </a>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
