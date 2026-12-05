import { CalendarRange, Copy } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { MINUTE } from "../../lib/time";
import type { TimeWindow } from "./copyHistory";
import { localMinute, localMinuteChoices, utcOffset } from "./localTime";

const RECENT = 30 * MINUTE;
const fieldClass = "h-9 w-full min-w-0 rounded-md border border-line bg-sunken px-2.5 text-base text-text";

interface Bound {
  value: string;
  instant: number | null;
}

function BoundInput({ label, bound, setBound, disabled, inputRef }: {
  label: string;
  bound: Bound;
  setBound: (bound: Bound) => void;
  disabled: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const choices = localMinuteChoices(bound.value);
  return <div className="min-w-0 space-y-1">
    <label className="block space-y-1 text-sm font-medium text-muted">
      <span>{label}</span>
      <input ref={inputRef} type="datetime-local" required disabled={disabled} className={fieldClass} value={bound.value}
        onChange={(event) => setBound({ value: event.target.value, instant: null })} />
    </label>
    {choices.length > 1 && <label className="block space-y-1 text-sm font-medium text-muted">
      <span>{label} offset</span>
      <select required disabled={disabled} className={fieldClass} value={bound.instant ?? ""} onChange={(event) =>
        setBound({ ...bound, instant: event.target.value ? Number(event.target.value) : null })}>
        <option value="" disabled>Choose occurrence</option>
        {choices.map((at, index) => <option key={at} value={at}>
          {index === 0 ? "First" : "Second"} · {utcOffset(at)}
        </option>)}
      </select>
    </label>}
  </div>;
}

export function TimeRangeCopy({ busy, disabled = false, copyWindow, copyPrepared, children }: {
  busy: boolean;
  disabled?: boolean;
  copyWindow: (window: TimeWindow, what: string, request?: AbortSignal) => Promise<boolean>;
  copyPrepared?: () => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<Bound>({ value: "", instant: null });
  const [to, setTo] = useState<Bound>({ value: "", instant: null });
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const startInput = useRef<HTMLInputElement>(null);
  const submission = useRef<AbortController | null>(null);

  function showRange() {
    const end = Math.ceil(Date.now() / MINUTE) * MINUTE;
    const start = end - RECENT;
    setFrom({ value: localMinute(start), instant: start });
    setTo({ value: localMinute(end), instant: end });
    setError("");
    setOpen(true);
  }

  function closeRange() {
    submission.current?.abort();
    submission.current = null;
    setOpen(false);
  }

  async function submit() {
    if (disabled || busy || submission.current) return;
    const starts = localMinuteChoices(from.value);
    const ends = localMinuteChoices(to.value);
    if (!starts.length || !ends.length) {
      setError("Enter a valid start and end in your local time.");
      return;
    }
    const start = starts.length === 1 ? starts[0] : from.instant;
    const end = ends.length === 1 ? ends[0] : to.instant;
    if (start === null || end === null) return;
    if (end <= start) {
      setError("Choose an end time after the start time.");
      return;
    }
    setError("");
    const request = new AbortController();
    submission.current = request;
    const done = await copyWindow({ from: start, to: end }, "Time range", request.signal);
    if (submission.current !== request) return;
    submission.current = null;
    if (done) setOpen(false);
  }

  return (
    <div role="group" aria-label="Copy transcripts" className="flex flex-wrap items-center gap-1.5">
      {children}
      <Button size="sm" variant="ghost" icon={<Copy size={14} aria-hidden />} title="Copy transcripts recorded in the last 30 minutes, ending now" disabled={busy || disabled} onClick={() => {
        const now = Date.now();
        void copyWindow({ from: now - RECENT, to: now }, "Last 30 minutes");
      }}>
        Copy last 30 min
      </Button>
      <Button ref={trigger} size="sm" variant="ghost" icon={<CalendarRange size={14} aria-hidden />} disabled={busy || disabled} onClick={showRange}>
        Copy time range…
      </Button>
      {busy && <span role="status" className="ml-1 text-xs text-muted">Preparing transcript…</span>}
      {copyPrepared && <Button size="sm" variant="primary" disabled={disabled} onClick={copyPrepared}>
        Copy prepared transcript
      </Button>}
      <span role="status" className="sr-only">{copyPrepared ? "Transcript ready to copy." : ""}</span>
      <Dialog
        open={open}
        onOpenChange={(next) => { if (!next) closeRange(); }}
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
            <BoundInput label="Start" inputRef={startInput} bound={from} setBound={setFrom} disabled={busy || disabled} />
            <BoundInput label="End" bound={to} setBound={setTo} disabled={busy || disabled} />
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeRange}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy || disabled}>{busy ? "Preparing…" : "Copy transcript"}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
