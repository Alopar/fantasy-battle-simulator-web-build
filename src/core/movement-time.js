import { EVENT_STRIDE, EVENT_MOVE, EVENT_SPAWN, EVENT_MOUNT, EVENT_DISMOUNT, EVENT_DEATH } from './battle-record.js';
import { FULL_SLOT, slotOffset } from './grid.js';

const ease = q => { q = Math.max(0, Math.min(1, q)); return q * q * (3 - 2 * q); };

/** Bake interruptible one-tick steps. A new step starts at the visible previous position. */
export function movementTimeline(record, timeline, sizes) {
  const marchMoves=new Set(record.marchMoves??[]);
  const tracks = Array.from(sizes, () => []), slots = record.keyframes[0].slot.slice();
  const point = (cell, slot, unit) => {
    const off = slotOffset(cell, slot, sizes[unit]);
    return [cell % record.width + 0.5 + off[0], Math.floor(cell / record.width) + 0.5 + off[1]];
  };
  const initial = Array.from(sizes, (_, unit) => point(record.keyframes[0].cell[unit], slots[unit], unit));
  const sample = (unit, time, frame, shown = unit) => {
    const track = tracks[unit];
    let lo = 0, hi = track.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (track[mid].time <= time) lo = mid + 1; else hi = mid; }
    if (!lo) {
      frame.x[shown] = initial[unit][0]; frame.z[shown] = initial[unit][1];
      return;
    }
    const move = track[lo - 1];
    if (move.mount >= 0) { sample(move.mount, time, frame, shown); return; }
    const q = ease(time - move.time);
    frame.x[shown] = move.x + (move.toX - move.x) * q;
    frame.z[shown] = move.z + (move.toZ - move.z) * q;
  };
  // A rider can already be mounted in the initial keyframe, without an EVENT_MOUNT.
  for (const [horse, rider] of record.keyframes[0].rider.entries()) {
    if (rider >= 0) tracks[rider].push({ time: 0, mount: horse });
  }
  const scratch = { x: new Float64Array(1), z: new Float64Array(1) };
  for (let tick = 0; tick < record.tickCount; tick++) {
    for (let e = record.tickEventStart[tick]; e < record.tickEventStart[tick + 1]; e++) {
      const at = e * EVENT_STRIDE, type = record.events[at], unit = record.events[at + 1];
      if (![EVENT_MOVE, EVENT_SPAWN, EVENT_MOUNT, EVENT_DISMOUNT, EVENT_DEATH].includes(type)) continue;
      const time = tick + timeline.eventPhase[e], track = tracks[unit];
      if (type === EVENT_MOUNT) {
        track.push({ time, mount: record.events[at + 2] }); slots[unit] = FULL_SLOT;
        continue;
      }
      // Death in the saddle has slot=-1: freeze at the mount, never at an old walking endpoint.
      if (type === EVENT_DEATH || (type === EVENT_DISMOUNT && record.events[at + 4] < 0)) {
        sample(unit, time, scratch, 0);
        track.push({ time, x: scratch.x[0], z: scratch.z[0], toX: scratch.x[0], toZ: scratch.z[0] });
        continue;
      }
      const slot = type === EVENT_SPAWN ? record.events[at + 3] : record.events[at + 4];
      // DISMOUNT carries [horse ID, cell, slot], unlike MOVE/SPAWN whose first argument is a cell.
      const fromCell = record.events[at + (type === EVENT_DISMOUNT ? 3 : 2)];
      let [x, z] = point(fromCell, type === EVENT_DISMOUNT ? FULL_SLOT : slots[unit], unit);
      const previous = track.at(-1);
      if (previous && (type === EVENT_MOVE || type === EVENT_DISMOUNT)) {
        sample(unit, time, scratch, 0);
        x = scratch.x[0]; z = scratch.z[0];
      }
      let [toX, toZ] = point(type === EVENT_MOVE ? record.events[at + 3] : fromCell, slot, unit);
      if(type===EVENT_MOVE&&marchMoves.has(e)) {
        // Carry the previous standing point through the march, independent of the
        // destination cell's randomized standing pattern and occupancy slot.
        const [oldX,oldZ]=previous&&previous.mount===undefined?[previous.toX,previous.toZ]:point(fromCell,slots[unit],unit);
        const toCell=record.events[at+3];
        toX=oldX+(toCell%record.width-fromCell%record.width);
        toZ=oldZ+Math.floor(toCell/record.width)-Math.floor(fromCell/record.width);
      }
      track.push({ time, x: type === EVENT_SPAWN ? toX : x, z: type === EVENT_SPAWN ? toZ : z, toX, toZ });
      slots[unit] = slot;
    }
  }
  return sample;
}
