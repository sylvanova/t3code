import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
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
  const option = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<
    (Selection & { sequence: number; position?: number; size?: number }) | null
  >(null);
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
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Move DOM focus after the selected option mounts so screen readers announce the message.
  useLayoutEffect(() => {
    if (current) option.current?.focus({ preventScroll: true });
  }, [current]);

  function leave() {
    reset();
    origin.current?.focus({ preventScroll: true });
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
      !event.target.closest('[data-testid="composer-editor"], [data-review-option]')
    )
      return;
    const { key, altKey, shiftKey, ctrlKey, metaKey } = event;
    if (key === "Alt") return;
    const plain = !altKey && !shiftKey && !ctrlKey && !metaKey;
    const digit = altKey && !shiftKey && !ctrlKey && !metaKey && /^[0-9]$/.test(key);
    const selected = event.target === option.current ? current : null;
    const step = plain && (key === "ArrowUp" || key === "ArrowDown");
    const open = selected && plain && key === "Enter";
    const exit = selected && plain && key === "Escape";
    const edge = selected && plain && (key === "Home" || key === "End");
    if (
      !digit &&
      !(open || exit || edge || (step && (selected || (key === "ArrowUp" && empty()))))
    ) {
      if (!selected) reset();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (digit && event.repeat) return;
    const editor = event.target;
    const turn = ++generation.current;
    if (!selected) origin.current = editor;
    function show(item: Selection, range?: { position: number; size: number }) {
      setCurrent({ ...item, ...range, sequence: turn });
    }
    function boundary(text: string) {
      show({ id: selected?.id ?? "", author: "", text });
    }
    function inspect(item: Selection) {
      reset();
      setDetail(item);
    }
    if (open) {
      const latest = readHistory(true).messages?.find((m) => m.id === selected.id);
      return inspect(latest ? describe(latest) : selected);
    }
    if (exit) {
      leave();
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
              editor.isConnected &&
              turn === generation.current &&
              editor === document.activeElement
            )
              move(readHistory(true), true);
          })
          .catch(() => {
            if (editor === document.activeElement && turn === generation.current)
              boundary(gt`Could not load earlier messages`);
          });
        return;
      }
      const message = messages[index];
      if (!message) {
        if (key === "ArrowDown") leave();
        else boundary(gt`No earlier message`);
        return;
      }
      const item = describe(message);
      if (digit && previous?.key === key && previous.id === item.id && time - previous.time < 650) {
        inspect(item);
        return;
      }
      if (digit) last.current = { key, id: item.id, time };
      show(item, { position: index + 1, size: messages.length });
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
        {current && (
          <div role="listbox" aria-label={gt`Message review`} className="w-full min-w-0">
            <div
              key={current.sequence}
              ref={option}
              role="option"
              aria-selected="true"
              aria-posinset={current.position}
              aria-setsize={current.size}
              data-review-option=""
              tabIndex={-1}
              className="max-h-36 overflow-auto rounded-md bg-muted p-2 text-sm whitespace-pre-wrap break-words focus:outline-2 focus:outline-ring"
              onBlur={(event) => {
                if (
                  event.relatedTarget instanceof Element &&
                  !event.relatedTarget.closest("[data-review-option]")
                )
                  reset();
              }}
            >
              {current.author && <strong>{current.author}. </strong>}
              {current.text}
            </div>
          </div>
        )}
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
