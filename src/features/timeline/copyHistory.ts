import type { Backend, EventCursor } from "../../lib/ipc/backend";
import { compareEvents } from "../../lib/ipc/backend";
import { buildTimeline, startOfDay } from "../../lib/time";
import type { Conversation } from "../../lib/time";

export interface TimeWindow {
  from: number;
  to: number;
}

interface HistoryPage<T> {
  items: T[];
  more: boolean;
}

/** Load by capture time, independently of what's visible in the scrollback. */
export async function loadHistoryWindow<T>(
  { from, to }: TimeWindow,
  load: (cursor: EventCursor) => Promise<HistoryPage<T>>,
  key: (item: T) => { startedAt: number; id: string },
  signal: AbortSignal,
): Promise<T[]> {
  const collected = new Map<string, T>();
  let cursor: EventCursor = { before: to };
  for (;;) {
    signal.throwIfAborted();
    const { items, more } = await load(cursor);
    signal.throwIfAborted();
    for (const item of items) {
      const { startedAt, id } = key(item);
      if (startedAt >= from && startedAt < to) collected.set(id, item);
    }
    const last = items.at(-1);
    if (!more) break;
    if (last === undefined) throw new Error("History page was empty");
    const oldest = key(last);
    if (oldest.startedAt < from) break;
    if (compareEvents(oldest, { startedAt: cursor.before, id: cursor.beforeId ?? "" }) >= 0) {
      throw new Error("History cursor did not advance");
    }
    cursor = { before: oldest.startedAt, beforeId: oldest.id };
  }
  return [...collected.values()].sort((a, b) => compareEvents(key(a), key(b)));
}

export function loadLocalWindow(backend: Pick<Backend, "listEvents">, window: TimeWindow, signal: AbortSignal) {
  const pageSize = 200;
  return loadHistoryWindow(window, async (cursor) => {
    const items = await backend.listEvents(cursor, pageSize);
    return { items, more: items.length === pageSize };
  }, (event) => event, signal);
}

/** An unloaded event can bridge displayed groups, so rebuild the complete local day. */
export async function loadConversation(backend: Pick<Backend, "listEvents">, conversation: Conversation, signal: AbortSignal) {
  const from = startOfDay(conversation.startedAt);
  const nextDay = new Date(from);
  nextDay.setDate(nextDay.getDate() + 1);
  const events = await loadLocalWindow(backend, { from, to: nextDay.getTime() }, signal);
  const visibleIds = new Set(conversation.events.map((event) => event.id));
  for (const row of buildTimeline(events)) {
    if (row.kind === "conversation" && row.conversation.events.some((event) => visibleIds.has(event.id))) {
      return row.conversation.events;
    }
  }
  return [];
}
