import { clock, dayKey, MINUTE } from "../../lib/time";

export function localMinute(at: number) {
  return `${dayKey(at)}T${clock(at)}`;
}

/** Resolve a wall-clock minute to every matching instant around a timezone transition. */
export function localMinuteChoices(value: string): number[] {
  const first = new Date(value);
  const at = first.getTime();
  if (!Number.isFinite(at) || localMinute(at) !== value) return [];
  const offset = first.getTimezoneOffset();
  const adjacent = 36 * 60 * MINUTE;
  const choices = new Set([at]);
  for (const near of [at - adjacent, at + adjacent]) {
    const candidate = at + (new Date(near).getTimezoneOffset() - offset) * MINUTE;
    if (localMinute(candidate) === value) choices.add(candidate);
  }
  return [...choices].sort((a, b) => a - b);
}

export function utcOffset(at: number) {
  const minutes = -new Date(at).getTimezoneOffset();
  const absolute = Math.abs(minutes);
  const h = String(Math.floor(absolute / 60)).padStart(2, "0");
  const m = String(absolute % 60).padStart(2, "0");
  return `UTC${minutes < 0 ? "−" : "+"}${h}:${m}`;
}
