import { useCallback, useEffect, useRef, useState } from "react";
import { announceClipboardIntent, CLIPBOARD_INTENT } from "../../lib/clipboard";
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
      announceClipboardIntent();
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

/** Copy loaded text in the click. A paged result requires a fresh clipboard gesture. */
export function useHistoryCopy() {
  const toast = useToast();
  const copy = useClipboard();
  const pending = useRef<AbortController | null>(null);
  const ready = useRef<{ text: string; what: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState(false);

  const cancelCopy = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    ready.current = null;
    setBusy(false);
    setPrepared(false);
  }, []);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) cancelCopy(); };
    window.addEventListener(CLIPBOARD_INTENT, cancelCopy);
    window.addEventListener("copy", cancelCopy, true);
    window.addEventListener("cut", cancelCopy, true);
    window.addEventListener("blur", cancelCopy);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelCopy();
      window.removeEventListener(CLIPBOARD_INTENT, cancelCopy);
      window.removeEventListener("copy", cancelCopy, true);
      window.removeEventListener("cut", cancelCopy, true);
      window.removeEventListener("blur", cancelCopy);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [cancelCopy]);

  const copyHistory = async (read: (signal: AbortSignal) => string | Promise<string>, what: string, request?: AbortSignal) => {
    announceClipboardIntent();
    if (request?.aborted) return false;
    const controller = new AbortController();
    const { signal } = controller;
    const cancelRequest = () => { if (pending.current === controller) cancelCopy(); };
    let stopWaiting: (() => void) | undefined;
    request?.addEventListener("abort", cancelRequest, { once: true });
    try {
      const result = read(signal);
      if (typeof result === "string") return copy(result, what);
      pending.current = controller;
      setBusy(true);
      // Leaving the IPC call in flight must not keep the dialog's submission pending.
      const cancelled = new Promise<never>((_, reject) => {
        stopWaiting = () => reject(signal.reason);
        signal.addEventListener("abort", stopWaiting, { once: true });
      });
      const value = await Promise.race([result, cancelled]);
      signal.throwIfAborted();
      if (!value) return copy(value, what);
      ready.current = { text: value, what };
      setPrepared(true);
      return true;
    } catch {
      if (!signal.aborted) toast.show({ level: "error", message: "Couldn't read the transcript history. Try copying again.", key: "copy" });
      return false;
    } finally {
      if (stopWaiting) signal.removeEventListener("abort", stopWaiting);
      request?.removeEventListener("abort", cancelRequest);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  };

  const copyPrepared = () => {
    const result = ready.current;
    if (result) void copy(result.text, result.what);
  };
  return { busy, prepared, copyPrepared, copyHistory, cancelCopy };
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
