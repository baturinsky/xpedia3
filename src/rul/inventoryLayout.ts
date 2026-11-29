/**
 * The geometry of the inventory screen, as data.
 *
 * Inventory sections belong to the pack, not to an armor: every armor that
 * allows an inventory (`allowInv`, default true) is drawn with the same
 * sections at the same screen positions, the way `Inventory.cpp` draws them
 * from the global `invs` table. So the layout is computed once from
 * `rul.inventorySections` and shared by the armor pages and the section
 * pages, instead of each renderer re-deriving where a hand ends.
 *
 * The constants are the engine's (`RuleInventory.h`): a cell is 16×16 in the
 * 320×200 screen space, and a hand is 2×3 cells with no `slots` list of its
 * own. The ground section is left out — it is not worn, and in the game it
 * covers the rest of the screen, which would bury the sections that matter.
 * A section with no position at all cannot be placed: packs inherit missing
 * fields from the stock ruleset (now merged in under every pack as a builtin),
 * so the only ones left unplaced are sections a pack declares from scratch
 * without a position, which the engine itself would draw at 0,0 over the
 * right hand — the pedia leaves them out of the diagram.
 */

/** Engine cell size in the 320×200 screen space (`RuleInventory::SLOT_W/H`). */
export const inventoryCell = 16;
/** A hand's grid, in cells (`RuleInventory::HAND_W/H`). */
export const handWidth = 2;
export const handHeight = 3;

export interface InventorySectionLike {
  uid: string;
  x?: number;
  y?: number;
  /** `InventoryType`: 0 slot grid, 1 hand, 2 ground */
  invType?: number;
  slots?: [number, number][];
  listOrder?: number;
}

export interface PlacedSection {
  uid: string;
  /** Top-left, in screen pixels */
  x: number;
  y: number;
  /** Grid size in cells */
  width: number;
  height: number;
  /** The cells the section offers, as `x,y` keys */
  cells: Set<string>;
  hand: boolean;
}

/** The item fields the blocked-cell computation reads */
export interface FixedBuiltInLike {
  uid: string;
  fixedWeapon?: boolean;
  defaultInventorySlot?: string;
  defaultInvSlotX?: number;
  defaultInvSlotY?: number;
  invWidth?: number;
  invHeight?: number;
}

/**
 * The cells an armor's built-in items block, keyed by section id.
 *
 * The engine places `Armor::builtInWeapons` into the real inventory at unit
 * creation (`SavedBattleGame::initUnit` → `BattleUnit::addItem`), and a
 * `fixedWeapon` cannot be picked up (`Inventory::getSelectedItem`), so it
 * sits in its `defaultInventorySlot` for good. Packs use exactly this to
 * disable sections per armor: XPiratez' `INV_NULL_*` items are 0-weight fixed
 * blockers sized to a section (`INV_NULL_4X2` on the belt, `INV_NULL_HAND_L`
 * on the left hand). A blocker in a hand blocks the whole hand, because a
 * hand is one logical slot (`BattleItem::occupiesSlot`). The armor's
 * `specialWeapon` is the opposite — it lives outside the inventory
 * (`createItemForUnitSpecialBuiltin` sets no slot), so it is never passed
 * here and blocks nothing. Non-fixed built-ins are auto-equipped weapons
 * whose resting place depends on the unit, so their position is not stated
 * and they are left out too.
 */
/**
 * The blocking item id per cell: section → cell → item, for SVG tooltips
 * and for marking the cells unavailable.
 */
export function armorBlockedBy(
  layout: InventoryLayout,
  builtInWeapons: string[] | undefined,
  items: { [uid: string]: FixedBuiltInLike | undefined },
): { [sectionUid: string]: { [cell: string]: string } } {
  const by: { [sectionUid: string]: { [cell: string]: string } } = {};
  for (const weaponId of builtInWeapons ?? []) {
    const item = items[weaponId];
    if (!item?.fixedWeapon || !item.defaultInventorySlot) continue;
    const section = layout.placed.find((p) => p.uid === item.defaultInventorySlot);
    if (!section) continue;
    if (!by[section.uid]) by[section.uid] = {};
    const keys = section.hand
      ? [...section.cells]
      : Array.from({ length: (item.invWidth ?? 1) * (item.invHeight ?? 1) }, (_, i) => {
          const gx = (item.defaultInvSlotX ?? 0) + (i % (item.invWidth ?? 1));
          const gy = (item.defaultInvSlotY ?? 0) + Math.floor(i / (item.invWidth ?? 1));
          return `${gx},${gy}`;
        });
    for (const key of keys) if (!(key in by[section.uid])) by[section.uid][key] = weaponId;
  }
  return by;
}

export interface InventoryLayout {
  placed: PlacedSection[];
  /** Sections with no position to draw them at, by name */
  unplaced: string[];
  /** Canvas size in screen pixels, grown to fit the placed sections */
  width: number;
  height: number;
}

export function layoutInventory(sections: InventorySectionLike[]): InventoryLayout {
  const placed: PlacedSection[] = [];
  const unplaced: string[] = [];

  const ordered = [...sections].sort(
    (a, b) =>
      (a.listOrder ?? 0) - (b.listOrder ?? 0) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0),
  );

  for (const section of ordered) {
    if (section.invType === 2) continue; // the ground is not worn
    if (section.x == null || section.y == null) {
      unplaced.push(section.uid);
      continue;
    }
    const hand = section.invType === 1;
    const cells = new Set<string>();
    let width = hand ? handWidth : 0;
    let height = hand ? handHeight : 0;
    if (hand) {
      for (let gx = 0; gx < width; gx++)
        for (let gy = 0; gy < height; gy++) cells.add(`${gx},${gy}`);
    } else {
      for (const [gx, gy] of section.slots ?? []) {
        cells.add(`${gx},${gy}`);
        width = Math.max(width, gx + 1);
        height = Math.max(height, gy + 1);
      }
    }
    if (cells.size === 0) {
      unplaced.push(section.uid);
      continue;
    }
    placed.push({ uid: section.uid, x: section.x, y: section.y, width, height, cells, hand });
  }

  const width = Math.max(320, ...placed.map((p) => p.x + p.width * inventoryCell));
  const height = Math.max(200, ...placed.map((p) => p.y + p.height * inventoryCell));
  return { placed, unplaced, width, height };
}
