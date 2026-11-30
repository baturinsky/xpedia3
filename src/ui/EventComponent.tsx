import type { EventEntry } from "../rul/Entry";
import MainTable from "./MainTable";
import { eventDelay, formatDelay, formatMinutes } from "./timing";
import { Tr } from "./Val";

/**
 * A geoscape event: when it fires after being generated.
 *
 * The raw table prints `timer` and `timerRandom` as two magic numbers, but the
 * engine rolls one countdown from them — `timer` plus a random extra up to
 * `timerRandom`, floored to half-hours and at least an hour (`SavedGame::
 * spawnEvent`) — so one combined "Event delay" row carries the whole answer
 * and the raw fields stay out of the table.
 */
function DelayRow({ entry }: { entry: EventEntry }) {
  const delay = eventDelay(entry?.timer, entry?.timerRandom);
  if (!delay) return null;
  const duration = formatDelay(delay) ?? formatMinutes(delay.min);
  return (
    <tr>
      <td className="row-name">
        <Tr text="xpediaEventDelay" capital={true} />
      </td>
      <td>
        <span className="mission-delay">{duration}</span>
      </td>
    </tr>
  );
}

/** Event table: the combined delay, then the event's own fields, background last */
export default function EventComponent({ entry }: { entry: EventEntry }) {
  return (
    <MainTable
      of={entry}
      title="Event"
      sort={{ exclude: ["timer", "timerRandom"], last: ["background"] }}
      before={<DelayRow entry={entry} />}
    />
  );
}
