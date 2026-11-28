/**
 * `obsSprite` resolves a frame by table name, but the item fields that ask for
 * it name the table after themselves (`floorSprite`, `handSprite`). Both
 * spellings have to reach the same frame: with only the short name, every
 * floor/hand sprite on an item page silently fell back to the transparent
 * placeholder even when the pack had the image.
 */
import { eq, ok, report } from "../helpers/check.mjs";
import { loadBuiltinPack } from "../helpers/packs.mjs";

const rul = await loadBuiltinPack();

rul.obs.floor[3] = { path: "floor-three" };
rul.obs.hand[5] = { path: "hand-five" };

eq(rul.obsSprite("floor", 3), "floor-three", "the short table name resolves");
eq(
  rul.obsSprite("floorSprite", 3),
  "floor-three",
  "the item field name resolves to the same frame",
);
eq(rul.obsSprite("hand", 5), "hand-five", "the short hand table resolves");
eq(rul.obsSprite("handSprite", 5), "hand-five", "the hand field name resolves to the same frame");

const missing = rul.obsSprite("floorSprite", 9999);
ok(
  typeof missing === "string" && missing.startsWith("data:"),
  "a missing frame still falls back to the placeholder",
  String(missing).slice(0, 40),
);

report();
