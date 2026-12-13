import { describe, expect, it, vi } from "vite-plus/test";

import { fakeTimers } from "../../test/render";
import { announce } from "./announce";

function regionText() {
  return Array.from(document.querySelectorAll('[aria-live="polite"]'), (region) =>
    region.textContent?.trim(),
  ).filter(Boolean);
}

function withAriaNotify(notify: ((message: string) => void) | undefined) {
  Object.defineProperty(document, "ariaNotify", { value: notify, configurable: true });
  return {
    [Symbol.dispose]: () => {
      delete (document as Document & { ariaNotify?: unknown }).ariaNotify;
    },
  };
}

describe("announce", () => {
  it("waits for focus to settle, then speaks waiting messages together", () => {
    using _timers = fakeTimers();
    const notify = vi.fn<(message: string) => void>();
    using _notify = withAriaNotify(notify);
    const composer = document.createElement("textarea");
    document.body.append(composer);
    using _composer = { [Symbol.dispose]: () => composer.remove() };

    announce("Settled 1 thread, Ctrl+Z to undo");
    announce("Model: Claude Sonnet 5.5");
    vi.advanceTimersByTime(200);
    composer.focus();
    vi.advanceTimersByTime(200);
    expect(notify).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);
    expect(notify.mock.calls).toEqual([
      ["Settled 1 thread, Ctrl+Z to undo. Model: Claude Sonnet 5.5"],
    ]);
    // A platform announcement replaces the live region, so nothing is read twice.
    expect(regionText()).toEqual([]);
  });

  it("falls back to a live region without ariaNotify", () => {
    using _timers = fakeTimers();
    using _notify = withAriaNotify(undefined);
    announce("Thread pinned");
    vi.advanceTimersByTime(250);
    expect(regionText()).toEqual(["Thread pinned"]);
  });
});
