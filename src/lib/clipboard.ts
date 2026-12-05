/** Retire a prepared transcript when the app receives a newer clipboard request. */
export const CLIPBOARD_INTENT = "tuldmi:clipboard-intent";

export function announceClipboardIntent() {
  window.dispatchEvent(new Event(CLIPBOARD_INTENT));
}
