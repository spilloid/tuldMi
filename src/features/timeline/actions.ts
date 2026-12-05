import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../../lib/ipc/backend";
import type { SpeechEvent } from "../../lib/ipc/types";
import { eventText, transcriptText } from "../../lib/time";
import { useBackend, useStore } from "../../state/hooks";
import { useConfirm } from "../../components/ui/Confirm";
import { useToast } from "../../components/ui/Toast";

/** One event as "[time] Speaker: text" lines (one per speaker run). */
export function textWithTimestamp(ev: SpeechEvent): string {
  return transcriptText([ev]);
}

function useClipboard() {
  const toast = useToast();
  return useCallback(
    async (text: string, what: string) => {
      if (!text) {
        toast.show({ level: "info", message: "No transcribed speech in this selection.", key: "copy" });
        return false;
      }
      try {
        await navigator.clipboard.writeText(text);
        toast.show({ level: "success", message: `${what} copied`, duration: 2200, key: "copy" });
        return true;
      } catch {
        toast.show({ level: "error", message: "Couldn't access the clipboard." });
        return false;
      }
    },
    [toast],
  );
}

/** A paged copy starts the clipboard write during the click so WebKit keeps user activation. */
export function useHistoryCopy() {
  const toast = useToast();
  const copy = useClipboard();
  const pending = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
    };
  }, []);

  const copyHistory = async (read: (signal: AbortSignal) => Promise<string>, what: string) => {
    if (pending.current) return false;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setBusy(true);
    try {
      const text = Promise.resolve().then(() => read(signal));
      let write = Promise.resolve(false);
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const blob = text.then((value) => {
          signal.throwIfAborted();
          if (!value) throw new Error("Empty transcript");
          return new Blob([value], { type: "text/plain" });
        });
        // Observe both failures even if ClipboardItem construction or validation fails first.
        void blob.catch(() => {});
        try {
          write = navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]).then(() => true, () => false);
        } catch {
          // The clipboard owner can retry with the prepared string below.
        }
      }
      const value = await text;
      signal.throwIfAborted();
      if (!value) return copy(value, what);
      const copied = await write;
      signal.throwIfAborted();
      if (!copied) {
        toast.show({
          level: "info",
          message: "Transcript ready to copy.",
          key: "copy",
          action: { label: "Copy transcript", onClick: () => { if (mounted.current) void copy(value, what); } },
        });
        return true;
      }
      toast.show({ level: "success", message: `${what} copied`, duration: 2200, key: "copy" });
      return true;
    } catch {
      if (!signal.aborted) toast.show({ level: "error", message: "Couldn't read the transcript history. Try copying again.", key: "copy" });
      return false;
    } finally {
      pending.current = null;
      if (mounted.current) setBusy(false);
    }
  };

  return { busy, copyHistory };
}

export function useEventActions() {
  const backend = useBackend();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const copy = useClipboard();

  return {
    copyText: (ev: SpeechEvent) => copy(eventText(ev), "Text"),
    copyWithTimestamp: (ev: SpeechEvent) => copy(textWithTimestamp(ev), "Text with timestamp"),
    /** Several events (a range or a whole conversation) as timestamped transcript lines. */
    copyTranscript: (events: SpeechEvent[], what: string) => copy(transcriptText(events), what),
    transcribeAnyway: async (ev: SpeechEvent) => {
      try {
        const ok = await backend.transcribeAnyway(ev.id);
        if (!ok) toast.show({ level: "warning", message: "This recording's audio is gone, so it can't be transcribed." });
      } catch (e) {
        toast.show({ level: "error", title: "Couldn't transcribe", message: errorMessage(e) });
      }
    },
    retry: async (ev: SpeechEvent) => {
      try {
        const ok = await backend.retryEvent(ev.id);
        if (ok && ev.status === "queued") toast.show({ level: "info", message: "Queued to transcribe next. The current clip will finish first." });
        if (!ok) toast.show({ level: "warning", message: "This event can't be retried right now." });
      } catch (e) {
        toast.show({ level: "error", title: "Retry failed", message: errorMessage(e) });
      }
    },
    deleteAudio: async (ev: SpeechEvent) => {
      const ok = await confirm({
        title: "Delete this recording?",
        message: "The audio file is removed permanently. The transcript stays in your timeline and search.",
        confirmLabel: "Delete audio",
        danger: true,
      });
      if (!ok) return;
      try {
        await backend.deleteEventAudio(ev.id);
      } catch (e) {
        toast.show({ level: "error", title: "Couldn't delete audio", message: errorMessage(e) });
      }
    },
    remove: async (ev: SpeechEvent) => {
      const ok = await confirm({
        title: "Delete this event?",
        message: "Its transcript and any retained audio are removed permanently. This can't be undone.",
        confirmLabel: "Delete event",
        danger: true,
      });
      if (!ok) return;
      try {
        await backend.deleteEvent(ev.id);
        store.removeLocal(ev.id);
      } catch (e) {
        toast.show({ level: "error", title: "Couldn't delete event", message: errorMessage(e) });
      }
    },
  };
}
