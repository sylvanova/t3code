import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import type { ChatMessage } from "../../types";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Textarea } from "../ui/textarea";
import type { ComposerPromptHistory } from "./composerPromptHistory";

export function useMessageReviewEnabled() {
  return useLocalStorage("t3code:message-review", true, Schema.Boolean);
}

type Selection = { id: string; author: string; text: string };

export function useMessageReview(
  thread: string,
  readHistory: (includeReplies: boolean) => ComposerPromptHistory,
  empty: () => boolean,
) {
  const gt = useGT();
  const [enabled] = useMessageReviewEnabled();
  const [detail, setDetail] = useState<Selection | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const origin = useRef<HTMLElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<Selection | null>(null);
  const last = useRef<{ key: string; id: string; time: number } | null>(null);
  const generation = useRef(0);
  const [owner, setOwner] = useState(thread);
  if (owner !== thread) {
    setOwner(thread);
    setCurrent(null);
    setDetail(null);
  }

  function reset() {
    generation.current++;
    setCurrent(null);
    last.current = null;
    if (live.current) live.current.textContent = "";
  }

  function announce(text: string) {
    const node = live.current;
    if (!node) return;
    const turn = generation.current;
    node.textContent = "";
    requestAnimationFrame(() => {
      if (turn === generation.current && node.isConnected) node.textContent = text;
    });
  }

  function describe(message: ChatMessage): Selection {
    const display = resolveUserMessagePresentation(message);
    const author =
      message.role === "assistant"
        ? gt`Assistant`
        : display.attribution === null
          ? gt`You`
          : display.attribution;
    return { id: message.id, author, text: display.text.trim() || gt`Attachment` };
  }

  function handle(event: KeyboardEvent<HTMLFormElement>) {
    if (
      !enabled ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(event.target instanceof HTMLElement) ||
      !event.target.closest('[data-testid="composer-editor"]')
    )
      return;
    const { key, altKey, shiftKey, ctrlKey, metaKey } = event;
    if (key === "Alt") return;
    const plain = !altKey && !shiftKey && !ctrlKey && !metaKey;
    const digit = altKey && !shiftKey && !ctrlKey && !metaKey && /^[0-9]$/.test(key);
    const selected = current;
    const step = plain && (key === "ArrowUp" || key === "ArrowDown");
    const open = selected && plain && key === "Enter";
    const exit = selected && plain && key === "Escape";
    const edge = selected && plain && (key === "Home" || key === "End");
    if (
      !digit &&
      (!(step || open || exit || edge) || !empty() || (!selected && key === "ArrowDown"))
    ) {
      reset();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (digit && event.repeat) return;
    const editor = event.target;
    const turn = ++generation.current;
    const region = live.current;
    function inspect(item: Selection) {
      reset();
      origin.current = editor;
      setDetail(item);
    }
    if (open) {
      const latest = readHistory(true).messages?.find((m) => m.id === selected.id);
      return inspect(latest ? describe(latest) : selected);
    }
    if (exit) {
      reset();
      announce(gt`Message box`);
      return;
    }
    const previous = last.current;
    last.current = null;
    const time = event.timeStamp;
    function move(history: ComposerPromptHistory, loaded = false) {
      const messages = history.messages ?? [];
      const from = selected ? messages.findIndex((m) => m.id === selected.id) : messages.length;
      const index = digit
        ? messages.length - (Number(key) || 10)
        : key === "End"
          ? messages.length - 1
          : key === "Home"
            ? 0
            : from + (key === "ArrowUp" ? -1 : 1);
      if (index < 0 && !loaded && history.earlier) {
        void history.earlier
          .load()
          .then(() => {
            if (
              region === live.current &&
              turn === generation.current &&
              editor === document.activeElement
            )
              move(readHistory(true), true);
          })
          .catch(() => {
            if (region === live.current && turn === generation.current)
              announce(gt`Could not load earlier messages`);
          });
        return;
      }
      const message = messages[index];
      if (!message) {
        if (key === "ArrowDown") reset();
        announce(key === "ArrowDown" ? gt`Message box` : gt`No earlier message`);
        return;
      }
      const item = describe(message);
      if (digit && previous?.key === key && previous.id === item.id && time - previous.time < 650) {
        inspect(item);
        return;
      }
      if (digit) last.current = { key, id: item.id, time };
      if (!digit || selected) setCurrent(item);
      announce(item.author + ". " + item.text);
    }
    move(readHistory(true));
  }

  return {
    enabled,
    active: enabled && current !== null,
    handle,
    reset,
    view: enabled ? (
      <>
        <div key={thread} ref={live} className="sr-only" aria-live="assertive" aria-atomic="true" />
        {detail && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setDetail(null);
            }}
          >
            <DialogPopup initialFocus={field} finalFocus={origin}>
              <DialogHeader>
                <DialogTitle>{detail.author}</DialogTitle>
              </DialogHeader>
              <DialogPanel>
                <Textarea
                  ref={field}
                  rows={12}
                  readOnly
                  aria-label={detail.author}
                  value={detail.text}
                />
              </DialogPanel>
            </DialogPopup>
          </Dialog>
        )}
      </>
    ) : null,
  };
}
