// @vitest-environment jsdom
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { compareEvents } from "../../lib/ipc/backend";
import { DEFAULT_SETTINGS } from "../../lib/ipc/types";
import type { SpeechEvent } from "../../lib/ipc/types";
import { MINUTE, stamp, startOfDay } from "../../lib/time";
import { localMinuteChoices } from "./localTime";

vi.mock("../../components/viz/RecordingIndicator", () => ({ RecordingIndicator: () => null }));
vi.mock("../../components/viz/LiveMeter", () => ({ LiveMeter: () => null }));

const now = new Date(2026, 11, 5, 12).getTime();
const settings = {
  ...DEFAULT_SETTINGS,
  onboardingComplete: true,
  remoteTranscription: { authentication: "authentik", endpoint: "https://fixture.invalid", model: "base.en", issuer: "https://fixture.invalid", clientId: "fixture" },
};
const idFor = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
function recording(index: number, startedAt: number): SpeechEvent {
  const id = idFor(index);
  const source = index % 2 === 0 ? "system" : "mic";
  return {
    id, startedAt, endedAt: startedAt + 1_000, source, sessionId: idFor(0),
    speaker: null, status: "done", audio: null, audioExpired: false, language: null, modelId: null, error: null,
    segments: [{
      id: `segment-${index}`, eventId: id, startMs: 0, endMs: 1_000, confidence: null,
      speaker: source === "system" ? { id: idFor(900), label: "Dana", kind: "person" } : null,
      text: `Synthetic line ${index}.`,
    }],
  };
}

type CursorArgs = { before?: number; beforeId?: string; limit?: number; query?: string };
function clipboardFixture() {
  const writeText = vi.fn(async (_: string) => {});
  const write = vi.fn();
  return { write, writeText };
}
let clipboard: ReturnType<typeof clipboardFixture>;
function nativeFixture(events: SpeechEvent[], opts: {
  failHistory?: boolean;
  historyGate?: Promise<void>;
  pauseBefore?: number;
} = {}) {
  const shared = events.map((ev) => ({
    id: ev.id, started: ev.startedAt, device: "Fixture laptop", source: ev.source, transcript: ev.segments[0].text,
  }));
  const commands = vi.fn((cmd, raw) => {
    const args = raw as CursorArgs;
    if (cmd === "get_settings") return settings;
    if (cmd === "get_status") return null;
    if (cmd === "list_models") return [];
    if (cmd === "list_events" || cmd === "library_clips") {
      if (args.beforeId === "") throw new Error("Invalid UUID");
      if (opts.failHistory && args.beforeId) throw new Error("History unavailable");
      const matches = (ev: { startedAt: number; id: string }) =>
        args.before === undefined || compareEvents(ev, { startedAt: args.before, id: args.beforeId ?? "" }) < 0;
      const page = () => {
        if (cmd === "list_events") return events.filter(matches).sort((a, b) => compareEvents(b, a)).slice(0, args.limit);
        const clips = shared.filter((clip) => matches({ startedAt: clip.started, id: clip.id }) &&
          (!args.query || clip.transcript.toLowerCase().includes(args.query.toLowerCase()))).reverse();
        return { clips: clips.slice(0, 50), more: clips.length > 50 };
      };
      const paused = args.before !== undefined && (opts.pauseBefore === undefined || args.before === opts.pauseBefore);
      return paused && opts.historyGate ? opts.historyGate.then(page) : page();
    }
    throw new Error(`Unexpected command: ${cmd}`);
  });
  mockIPC(commands, { shouldMockEvents: true });
  return commands;
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  HTMLElement.prototype.scrollTo = () => {};
  HTMLElement.prototype.scrollIntoView = () => {};
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  clipboard = clipboardFixture();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
  window.location.hash = "#/timeline";
});
afterEach(async () => {
  cleanup();
  await Promise.resolve();
  clearMocks();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function commitPreparedCopy() {
  const copy = await screen.findByText("Copy prepared transcript", { selector: "button" }, { timeout: 5_000 });
  fireEvent.click(copy);
}

function pausedPage() {
  let resume!: () => void;
  const historyGate = new Promise<void>((resolve) => { resume = resolve; });
  return { historyGate, resume };
}

describe("transcript copy from the desktop routes", () => {
  const conversation = Array.from({ length: 210 }, (_, i) => recording(i + 1, now - 28 * MINUTE + Math.floor(i / 3) * 24_000));

  it("copies a whole conversation beyond the visible page, preserving equal timestamp rows", { timeout: 15_000 }, async () => {
    const nextDay = new Date(startOfDay(now));
    nextDay.setDate(nextDay.getDate() + 1);
    const invoke = nativeFixture([recording(998, now - 40 * MINUTE), ...conversation, recording(999, nextDay.getTime())]);
    render(<App />);
    const row = (await screen.findByText("Synthetic line 210.")).closest("section")!;
    expect(screen.queryByText("Synthetic line 1.")).toBeNull();
    fireEvent.click(within(row).getByText("Copy conversation", { selector: "button" }));
    expect(clipboard.write).not.toHaveBeenCalled();
    expect(clipboard.writeText).not.toHaveBeenCalled();
    await commitPreparedCopy();
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    const copied = clipboard.writeText.mock.calls[0][0].split("\n");
    expect(copied).toHaveLength(210);
    expect(copied[0]).toBe(`[${stamp(conversation[0].startedAt)}] Me: Synthetic line 1.`);
    expect(copied.at(-1)).toContain("Dana: Synthetic line 210.");
    expect(invoke).toHaveBeenCalledWith("list_events", { before: nextDay.getTime(), beforeId: undefined, limit: 200 });
    expect(invoke.mock.calls.some(([cmd, args]) => cmd === "list_events" && args.beforeId === idFor(11))).toBe(true);
  });

  it("copies a recent window and a custom historical interval without scrolling", { timeout: 15_000 }, async () => {
    nativeFixture([recording(998, now - 90 * MINUTE), recording(999, now - 30 * MINUTE), ...conversation, recording(1000, now)]);
    render(<App />);
    fireEvent.click(await screen.findByText("Copy last 30 min", { selector: "button" }));
    await commitPreparedCopy();
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    const copied = clipboard.writeText.mock.calls[0][0].split("\n");
    expect(copied).toHaveLength(211);
    expect(copied[0]).toContain("Synthetic line 999.");
    expect(copied.at(-1)).toContain("Synthetic line 210.");

    const trigger = screen.getByText("Copy time range…", { selector: "button" });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Copy a time range" });
    fireEvent.change(within(dialog).getByLabelText("Start"), { target: { value: "2026-12-05T10:29" } });
    fireEvent.change(within(dialog).getByLabelText("End"), { target: { value: "2026-12-05T10:28" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy transcript" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("after the start time");
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    fireEvent.change(within(dialog).getByLabelText("End"), { target: { value: "2026-12-05T10:31" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy transcript" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await commitPreparedCopy();
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledTimes(2), { timeout: 5_000 });
    expect(clipboard.writeText.mock.calls[1][0]).toContain("Synthetic line 998.");
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("copies a complete loaded conversation in one click", async () => {
    nativeFixture([recording(1, now - 20 * MINUTE), recording(2, now - 10 * MINUTE)]);
    render(<App />);
    fireEvent.click(await screen.findByText("Synthetic line 1."));
    fireEvent.click(screen.getByText("Copy selected conversation", { selector: "button" }));
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(clipboard.write).not.toHaveBeenCalled();
    expect(clipboard.writeText.mock.calls[0][0]).toContain("Synthetic line 1.");
    expect(clipboard.writeText.mock.calls[0][0]).not.toContain("Synthetic line 2.");
  });

  it("extends the row selection with Shift+K and leaves snippet and input copying alone", async () => {
    nativeFixture(conversation.slice(0, 3));
    render(<App />);
    const last = await screen.findByText("Synthetic line 3.");
    fireEvent.click(last);
    fireEvent.keyDown(document.body, { key: "K", shiftKey: true });
    await screen.findByText("2 events selected");

    const selection = window.getSelection()!;
    selection.selectAllChildren(last);
    expect(fireEvent.keyDown(document.body, { key: "c", metaKey: true })).toBe(true);
    fireEvent.click(last, { shiftKey: true });
    expect(selection.toString()).toBe("Synthetic line 3.");
    expect(clipboard.writeText).not.toHaveBeenCalled();
    selection.removeAllRanges();
    expect(fireEvent.keyDown(document.body, { key: "c", metaKey: true })).toBe(false);
    await waitFor(() => expect(clipboard.writeText.mock.calls[0][0]).toContain("Synthetic line 2."));
    expect(clipboard.writeText.mock.calls[0][0]).toContain("Synthetic line 3.");
    expect(clipboard.writeText.mock.calls[0][0]).not.toContain("Synthetic line 1.");

    fireEvent.click(screen.getByText("Copy time range…", { selector: "button" }));
    expect(fireEvent.keyDown(screen.getByLabelText("Start"), { key: "c", metaKey: true })).toBe(true);
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
  });

  it("reads all matching server pages and includes device and audio source", async () => {
    window.location.hash = "#/library";
    const invoke = nativeFixture(conversation.slice(0, 120));
    render(<App />);
    await screen.findByText("Synthetic line 120.");
    expect(screen.queryByText("Synthetic line 1.")).toBeNull();
    fireEvent.click(screen.getByText("Copy last 30 min", { selector: "button" }));
    await commitPreparedCopy();
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    const copied = clipboard.writeText.mock.calls[0][0].split("\n");
    expect(copied).toHaveLength(120);
    expect(copied[0]).toContain("Fixture laptop · Microphone: Synthetic line 1.");
    expect(copied.at(-1)).toContain("Fixture laptop · System audio: Synthetic line 120.");
    expect(invoke).toHaveBeenCalledWith("library_clips", { query: "", before: now, beforeId: "00000000-0000-0000-0000-000000000000" });
  });

  it("preserves the clipboard when a later history page fails", { timeout: 15_000 }, async () => {
    nativeFixture(conversation, { failHistory: true });
    render(<App />);
    fireEvent.click(await screen.findByText("Copy latest conversation", { selector: "button" }));
    await screen.findByText("Couldn't read the transcript history. Try copying again.");
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it.each(["Cancel", "Escape", "Close"])("retires a custom range read when dismissed via %s", async (method) => {
    window.location.hash = "#/library";
    const gate = pausedPage();
    nativeFixture([recording(1, now - 15 * MINUTE)], gate);
    render(<App />);
    await screen.findByText("Synthetic line 1.");
    const trigger = screen.getByText("Copy time range…", { selector: "button" });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Copy a time range" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy transcript" }));
    await within(dialog).findByText("Preparing…");
    if (method === "Escape") fireEvent.keyDown(within(dialog).getByLabelText("Start"), { key: "Escape" });
    else fireEvent.click(within(dialog).getByRole("button", { name: method }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await act(async () => gate.resume());
    expect(screen.queryByText("Transcript ready to copy.")).toBeNull();
    expect(clipboard.write).not.toHaveBeenCalled();
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it.each(["copy", "cut", "blur", "tuldmi:clipboard-intent"])("retires a late history reply after a newer %s", async (kind) => {
    window.location.hash = "#/library";
    const gate = pausedPage();
    const invoke = nativeFixture([recording(1, now - 15 * MINUTE)], gate);
    render(<App />);
    const text = await screen.findByText("Synthetic line 1.");
    fireEvent.click(screen.getByText("Copy last 30 min", { selector: "button" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("library_clips",
      { query: "", before: now, beforeId: "00000000-0000-0000-0000-000000000000" }));
    fireEvent(kind === "copy" || kind === "cut" ? text : window, new Event(kind, { bubbles: true }));
    await act(async () => gate.resume());
    expect(screen.queryByText("Transcript ready to copy.")).toBeNull();
    expect(clipboard.write).not.toHaveBeenCalled();
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it("lets an open custom range retry before the canceled IPC returns", async () => {
    window.location.hash = "#/library";
    const gate = pausedPage();
    const invoke = nativeFixture([recording(1, now - 15 * MINUTE), recording(2, now - MINUTE)], { ...gate, pauseBefore: now });
    render(<App />);
    await screen.findByText("Synthetic line 1.");
    fireEvent.click(screen.getByText("Copy time range…", { selector: "button" }));
    const dialog = screen.getByRole("dialog", { name: "Copy a time range" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy transcript" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("library_clips",
      { query: "", before: now, beforeId: "00000000-0000-0000-0000-000000000000" }));

    await act(async () => { fireEvent(window, new Event("blur")); });
    fireEvent.change(within(dialog).getByLabelText("End"), { target: { value: "2026-12-05T11:55" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy transcript" }));
    const prepared = await screen.findByText("Copy prepared transcript", { selector: "button" });
    await act(async () => gate.resume());
    fireEvent.click(prepared);
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(clipboard.writeText.mock.calls[0][0]).toContain("Synthetic line 1.");
    expect(clipboard.writeText.mock.calls[0][0]).not.toContain("Synthetic line 2.");
  });

  it("disables copy during the filter debounce and only copies the newly applied shared search", async () => {
    window.location.hash = "#/library";
    const gate = pausedPage();
    const invoke = nativeFixture([recording(1, now - 15 * MINUTE), recording(2, now - 10 * MINUTE)], gate);
    render(<App />);
    await screen.findByText("Synthetic line 1.");
    const copy = screen.getByText("Copy last 30 min", { selector: "button" }) as HTMLButtonElement;
    fireEvent.click(copy);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("library_clips",
      { query: "", before: now, beforeId: "00000000-0000-0000-0000-000000000000" }));
    fireEvent.change(screen.getByLabelText("Search shared transcripts"), { target: { value: "Line 2." } });
    expect(copy.disabled).toBe(true);
    await act(async () => gate.resume());
    expect(screen.queryByText("Transcript ready to copy.")).toBeNull();
    await waitFor(() => expect(screen.queryByText("Synthetic line 1.")).toBeNull());
    fireEvent.click(screen.getByText("Copy last 30 min", { selector: "button" }));
    await commitPreparedCopy();
    const result = clipboard.writeText.mock.calls[0][0];
    expect(result).toContain("Synthetic line 2.");
    expect(result).not.toContain("Synthetic line 1.");
  });

  const fallback = localMinuteChoices("2026-11-01T01:15");
  it.skipIf(fallback.length !== 2)("keeps the second default occurrence through a fall-back and requires an edited choice", async () => {
    const end = fallback[1];
    const start = end - 30 * MINUTE;
    vi.spyOn(Date, "now").mockReturnValue(end);
    nativeFixture([recording(1, start), recording(2, end - MINUTE), recording(3, end)]);
    render(<App />);
    const trigger = await screen.findByText("Copy time range…", { selector: "button" });
    fireEvent.click(trigger);
    expect((screen.getByLabelText("Start offset") as HTMLSelectElement).value).toBe(String(start));
    expect((screen.getByLabelText("End offset") as HTMLSelectElement).value).toBe(String(end));

    const startInput = screen.getByLabelText("Start");
    fireEvent.change(startInput, { target: { value: "2026-11-01T01:44" } });
    const offset = screen.getByLabelText("Start offset") as HTMLSelectElement;
    expect(offset.value).toBe("");
    expect(offset.validity.valueMissing).toBe(true);
    fireEvent.change(startInput, { target: { value: "2026-11-01T01:45" } });
    fireEvent.change(offset, { target: { value: String(start) } });
    fireEvent.click(screen.getByText("Copy transcript", { selector: "button" }));
    expect(clipboard.writeText.mock.calls[0][0]).toContain("Synthetic line 1.");
    expect(clipboard.writeText.mock.calls[0][0]).toContain("Synthetic line 2.");
    expect(clipboard.writeText.mock.calls[0][0]).not.toContain("Synthetic line 3.");
  });
});
