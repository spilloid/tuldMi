// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TauriBackend } from "../../lib/ipc/tauri";
import { DEFAULT_SETTINGS } from "../../lib/ipc/types";
import { StoreProvider } from "../../state/hooks";
import { AppStore } from "../../state/store";
import { ServerTranscription } from "./ServerTranscription";

function renderSettings(platform: string) {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const hasKey = vi.fn(async () => false);
  const setKey = vi.fn(async (_key: string) => {});
  const backend = Object.assign(new TauriBackend(), { hasTranscriptionApiKey: hasKey, setTranscriptionApiKey: setKey });
  render(<StoreProvider store={new AppStore(backend)}>
    <ServerTranscription settings={DEFAULT_SETTINGS} save={vi.fn()} />
  </StoreProvider>);
  return { hasKey, setKey };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("preserves Windows key saving and enables uploads only after a key is saved", async () => {
  const { setKey } = renderSettings("Win32");
  const enable = screen.getByRole("button", { name: "Enable OpenAI uploads" }) as HTMLButtonElement;
  expect(enable.disabled).toBe(true);
  fireEvent.change(screen.getByPlaceholderText("Paste your API key"), { target: { value: "sk-public-test-placeholder" } });
  fireEvent.click(screen.getByRole("button", { name: "Save API key" }));
  await waitFor(() => expect(setKey).toHaveBeenCalledWith("sk-public-test-placeholder"));
  await waitFor(() => expect(enable.disabled).toBe(false));
});

it("keeps Mac server/local choices available and prevents unsupported OpenAI key actions", async () => {
  const { hasKey, setKey } = renderSettings("MacIntel");
  expect((screen.getByRole("button", { name: "Enable server uploads" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.keyDown(screen.getByRole("button", { name: /^Transcription service/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "OpenAI · API key" }));
  expect((screen.getByPlaceholderText("API-key storage requires Windows") as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Save API key" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Enable OpenAI uploads" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/On a Mac, use local Metal processing/)).toBeTruthy();
  expect(hasKey).not.toHaveBeenCalled();
  expect(setKey).not.toHaveBeenCalled();
});
