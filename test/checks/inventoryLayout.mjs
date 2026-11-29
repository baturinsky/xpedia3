/**
 * The inventory layout: sections at their screen positions, hands as their
 * fixed 2x3 grid, the ground excluded, and stock positions inherited from
 * the builtin `standard` inventories for packs that state only part of a
 * section (XCom Files' hands state nothing but costs).
 */

import { armorBlockedBy, layoutInventory } from "../.gen/inventorylayout.mjs";
import { ensureBuilt } from "../build.mjs";
import { eq, report } from "../helpers/check.mjs";
import { loadBuiltinPack } from "../helpers/packs.mjs";

await ensureBuilt();

// A hand is the engine's fixed 2x3, not its absent `slots`.
{
  const layout = layoutInventory([{ uid: "STR_RIGHT_HAND", x: 0, y: 63, invType: 1 }]);
  eq(layout.placed.length, 1, "the hand is placed");
  eq([layout.placed[0].width, layout.placed[0].height], [2, 3], "a hand is 2x3 cells");
  eq(layout.placed[0].cells.size, 6, "all six hand cells are offered");
  eq([layout.width, layout.height], [320, 200], "the canvas is at least the 320x200 screen");
}

// Slot grids keep their shape, holes and all; the ground never draws.
{
  const layout = layoutInventory([
    {
      uid: "STR_BELT",
      x: 192,
      y: 104,
      invType: 0,
      slots: [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
        [0, 1],
        [3, 1],
      ],
    },
    { uid: "STR_GROUND", x: 0, y: 152, invType: 2 },
  ]);
  eq(
    layout.placed.map((p) => p.uid),
    ["STR_BELT"],
    "the ground is not worn, so not drawn",
  );
  eq([layout.placed[0].width, layout.placed[0].height], [4, 2], "the belt's bounding grid");
  eq(layout.placed[0].cells.has("1,1"), false, "the belt's hole is not a cell");
  eq(layout.placed[0].cells.has("3,1"), true, "the belt's last cell is");
}

// A section with no position is named, not stacked at the engine's 0,0.
{
  const layout = layoutInventory([{ uid: "STR_NEW_SLOT", invType: 0, slots: [[0, 0]] }]);
  eq(layout.placed, [], "nothing placed without a position");
  eq(layout.unplaced, ["STR_NEW_SLOT"], "the section is listed as unplaced");
}

// Fixed built-ins block the cells they sit in; hands block whole.
{
  const layout = layoutInventory([
    { uid: "STR_RIGHT_HAND", x: 0, y: 63, invType: 1 },
    {
      uid: "STR_BELT",
      x: 192,
      y: 104,
      invType: 0,
      slots: [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
        [0, 1],
        [3, 1],
      ],
    },
  ]);
  const items = {
    INV_NULL_2X1_B: {
      uid: "INV_NULL_2X1_B",
      fixedWeapon: true,
      defaultInventorySlot: "STR_BELT",
      invWidth: 2,
      invHeight: 1,
    },
    INV_NULL_HAND_L: {
      uid: "INV_NULL_HAND_L",
      fixedWeapon: true,
      defaultInventorySlot: "STR_RIGHT_HAND",
      invWidth: 2,
      invHeight: 3,
    },
    STR_KNIFE: { uid: "STR_KNIFE", defaultInventorySlot: "STR_BELT" },
  };
  const blocked = armorBlockedBy(layout, ["INV_NULL_2X1_B", "INV_NULL_HAND_L", "STR_KNIFE"], items);
  eq(
    Object.keys(blocked.STR_BELT ?? {}).sort(),
    ["0,0", "1,0"],
    "a 2x1 blocker covers its two belt cells",
  );
  eq(Object.keys(blocked.STR_RIGHT_HAND ?? {}).length, 6, "a hand blocker covers the whole hand");
  eq(armorBlockedBy(layout, undefined, items), {}, "no built-ins blocks nothing");
  eq(armorBlockedBy(layout, ["STR_KNIFE"], items), {}, "a non-fixed built-in blocks nothing");
  eq(armorBlockedBy(layout, ["STR_MISSING"], items), {}, "an unknown item blocks nothing");
}

// The builtins alone carry the stock layout every pack inherits from.
{
  const rul = await loadBuiltinPack();
  eq(
    Object.keys(rul.inventorySections ?? {}).sort(),
    [
      "STR_BACK_PACK",
      "STR_BELT",
      "STR_GROUND",
      "STR_LEFT_HAND",
      "STR_LEFT_LEG",
      "STR_LEFT_SHOULDER",
      "STR_RIGHT_HAND",
      "STR_RIGHT_LEG",
      "STR_RIGHT_SHOULDER",
    ],
    "the stock sections are all present",
  );
  const hand = rul.inventorySections.STR_RIGHT_HAND;
  eq([hand?.x, hand?.y, hand?.invType], [0, 63, 1], "the stock right hand's position and kind");
  const belt = rul.inventorySections.STR_BELT;
  eq([belt?.x, belt?.y, belt?.slots?.length], [192, 104, 6], "the stock belt");
  const layout = layoutInventory(Object.values(rul.inventorySections ?? {}));
  eq(layout.placed.length, 8, "every worn stock section draws");
  eq(layout.unplaced, [], "no stock section lacks a position");
}

report();
