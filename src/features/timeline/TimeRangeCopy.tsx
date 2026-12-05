import { CalendarRange, Copy } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { clock, dayKey, MINUTE } from "../../lib/time";
import type { TimeWindow } from "./copyHistory";

const RECENT = 30 * MINUTE;
const fieldClass = "h-9 w-full min-w-0 rounded-md border border-line bg-sunken px-2.5 text-base text-text";

function localMinute(at: number) {
  return `${dayKey(at)}T${clock(at)}`;
}

export function TimeRangeCopy({ busy, copyWindow, children }: {
  busy: boolean;
  copyWindow: (window: TimeWindow, what: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const startInput = useRef<HTMLInputElement>(null);

  function showRange() {
    const end = Math.ceil(Date.now() / MINUTE) * MINUTE;
    setFrom(localMinute(end - RECENT));
    setTo(localMinute(end));
    setError("");
    setOpen(true);
  }

  async function submit() {
    const start = new Date(from).getTime();
    const end = new Date(to).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || localMinute(start) !== from || localMinute(end) !== to) {
      setError("Enter a valid start and end in your local time.");
      return;
    }
    if (end <= start) {
      setError("Choose an end time after the start time.");
      return;
    }
    setError("");
    if (await copyWindow({ from: start, to: end }, "Time range")) setOpen(false);
  }

  return (
    <div role="group" aria-label="Copy transcripts" className="flex flex-wrap items-center gap-1.5">
      {children}
      <Button size="sm" variant="ghost" icon={<Copy size={14} aria-hidden />} title="Copy transcripts recorded in the last 30 minutes, ending now" disabled={busy} onClick={() => {
        const now = Date.now();
        void copyWindow({ from: now - RECENT, to: now }, "Last 30 minutes");
      }}>
        Copy last 30 min
      </Button>
      <Button ref={trigger} size="sm" variant="ghost" icon={<CalendarRange size={14} aria-hidden />} disabled={busy} onClick={showRange}>
        Copy time range…
      </Button>
      {busy && <span role="status" className="ml-1 text-xs text-muted">Preparing transcript…</span>}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Copy a time range"
        description="Uses local time and includes recordings that started at or after Start and before End."
        initialFocus={() => startInput.current}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
      >
        <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
            <label className="block space-y-1 text-sm font-medium text-muted">
              <span>Start</span>
              <input ref={startInput} type="datetime-local" required className={fieldClass} value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="block space-y-1 text-sm font-medium text-muted">
              <span>End</span>
              <input type="datetime-local" required className={fieldClass} value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? "Preparing…" : "Copy transcript"}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
