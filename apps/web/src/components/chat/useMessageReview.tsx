import { useStableCallback } from "../../hooks/useStableCallback";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type FocusEvent,
  type MouseEvent,
} from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { readLocalApi } from "~/localApi";
import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../../contextMenuSource";
import type { ChatMessage } from "../../types";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Textarea } from "../ui/textarea";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

export function useMessageReviewEnabled() {
  return useLocalStorage("t3code:message-review", true, Schema.Boolean);
}

export interface MessageReviewHandle {
  start(event: KeyboardEvent, expand?: () => void): void;
}
type Selection = { id: string; author: string; text: string };
type Target = { id: string; from: HTMLElement };
export function useMessageReview(
  ref: RefObject<MessageReviewHandle | null> | undefined,
  thread: string,
  rows: readonly MessagesTimelineRow[],
  viewport: HTMLElement | null,
  reveal: (index: number) => void,
  history?: { hasMoreHistory: boolean; loading: boolean; onLoadEarlier: () => void },
) {
  const gt = useGT();
  const [enabled] = useMessageReviewEnabled();
  const { copyToClipboard } = useCopyToClipboard();
  const [detail, setDetail] = useState<Selection | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const expandComposer = useRef<(() => void) | undefined>(undefined);
  const origin = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState<Target | null>(null);
  const last = useRef<{ key: string; id: string; time: number } | null>(null);
  const [owner, setOwner] = useState(thread);
  if (owner !== thread) {
    setOwner(thread);
    setCurrent(null);
    setDetail(null);
  }

  const describe = useStableCallback((message: ChatMessage, row?: HTMLElement): Selection => {
    const display = resolveUserMessagePresentation(message);
    const author = message.role === "assistant" ? gt`Assistant` : (display.attribution ?? gt`You`);
    return {
      id: message.id,
      author,
      text:
        (message.role === "assistant" &&
          row?.querySelector<HTMLElement>('[data-thread-find-text="true"]')?.innerText.trim()) ||
        display.text.trim() ||
        gt`Attachment`,
    };
  });
  const messages = rows.flatMap((row, index) =>
    row.kind === "message" && row.message.role !== "system" && !row.message.idleCompaction
      ? [{ message: row.message, index }]
      : [],
  );
  const pins = current
    ? rows.flatMap((row) =>
        (row.kind === "message" || row.kind === "assistant-meta") && row.message.id === current.id
          ? [row.id]
          : [],
      )
    : [];
  const position = messages.findIndex((entry) => entry.message.id === current?.id);
  const active = messages[position]?.message;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Focus the real row after LegendList mounts it and restore its normal browse semantics on blur.
  useLayoutEffect(() => {
    if (!current || !viewport || !active) return;
    let frame = 0;
    let node: HTMLElement | null = null;
    let attempts = 0;
    function focus() {
      if (!viewport || !current || !active) return;
      const row = viewport.querySelector<HTMLElement>(
        '[data-message-role][data-message-id="' + CSS.escape(current.id) + '"]',
      );
      if (!row) {
        if (++attempts < 60) frame = requestAnimationFrame(focus);
        return;
      }
      if (document.activeElement !== current.from && document.activeElement !== row) return;
      node = row;
      const item = describe(active, row);
      row.setAttribute("aria-label", item.author + ". " + item.text);
      row.setAttribute("aria-posinset", String(position + 1));
      row.setAttribute("aria-setsize", String(messages.length));
      if (document.activeElement !== row) {
        row.focus({ preventScroll: true });
        // The composer overlays the bottom of the scroll viewport. Let the list
        // finish measuring the pinned row before bringing its opening into view.
        frame = requestAnimationFrame(() => {
          if (document.activeElement === row)
            row.scrollIntoView({
              block: row.offsetHeight > viewport.clientHeight / 2 ? "start" : "center",
              behavior: "instant",
            });
        });
      }
    }
    focus();
    return () => {
      cancelAnimationFrame(frame);
      node?.removeAttribute("aria-label");
      node?.removeAttribute("aria-posinset");
      node?.removeAttribute("aria-setsize");
    };
  }, [current, viewport, active, position, messages.length, describe]);

  async function actions(node: HTMLElement, message: ChatMessage) {
    const api = readLocalApi();
    if (!api || !viewport) return;
    const buttons = Array.from(
      viewport.querySelectorAll<HTMLButtonElement>(
        '[data-message-id="' + CSS.escape(message.id) + '"] button[data-message-action]',
      ),
    );
    const items = buttons.map((button, i) => ({
      id: String(i),
      label: button.getAttribute("aria-label") ?? button.innerText,
      disabled: button.disabled,
    }));
    const copyIndex = items.findIndex((item) => item.label === gt`Copy message`);
    if (copyIndex > 0) items.unshift(...items.splice(copyIndex, 1));
    if (copyIndex < 0 && message.text)
      items.unshift({ id: "copy", label: gt`Copy message`, disabled: false });
    items.push({ id: "open", label: gt`Open message text`, disabled: false });
    const rect = node.getBoundingClientRect();
    const action = await api.contextMenu.show(
      items,
      { x: rect.left, y: Math.max(0, rect.top) },
      "keyboard",
    );
    if (!node.isConnected || node.dataset.messageId !== message.id) return;
    if (action === "open") setDetail(describe(message, node));
    else if (action === "copy") void copyToClipboard(resolveUserMessagePresentation(message).text);
    else if (action != null) buttons[Number(action)]?.click();
  }
  function context(event: MouseEvent) {
    if (
      !enabled ||
      contextMenuSourceOf(event) !== "keyboard" ||
      !(event.target instanceof HTMLElement) ||
      !event.target.matches("[data-message-role]")
    )
      return;
    const id = event.target.dataset.messageId;
    const entry = messages.find((m) => m.message.id === id);
    if (!entry) return;
    event.preventDefault();
    event.stopPropagation();
    void actions(event.target, entry.message);
  }
  function handle(event: KeyboardEvent, expand?: () => void) {
    if (
      !enabled ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(event.target instanceof HTMLElement)
    )
      return;
    const node = event.target;
    const starting = node.matches('[data-testid="composer-editor"]');
    if (!starting && !node.matches("[data-message-role]")) return;
    const { key, altKey, shiftKey, ctrlKey, metaKey } = event;
    if (!starting && (key === "ContextMenu" || (key === "F10" && shiftKey))) {
      event.stopPropagation();
      openContextMenuFromKeyboard({
        key,
        shiftKey,
        currentTarget: node,
        preventDefault: () => event.preventDefault(),
      });
      return;
    }
    const plain = !altKey && !shiftKey && !ctrlKey && !metaKey;
    const digit = altKey && !shiftKey && !ctrlKey && !metaKey && /^[0-9]$/.test(key);
    if (
      !digit &&
      !(
        plain &&
        (key === "ArrowUp" ||
          (!starting && ["ArrowDown", "Escape", "Enter", "Home", "End"].includes(key)))
      )
    )
      return;
    if (!messages.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (digit && event.repeat) return;
    if (starting) {
      origin.current = node;
      expandComposer.current = expand;
    }
    const from = starting
      ? messages.length
      : messages.findIndex((m) => m.message.id === node.dataset.messageId);
    const previous = last.current;
    last.current = null;
    if (key === "Escape" || (key === "ArrowDown" && from === messages.length - 1)) {
      setCurrent(null);
      if (expandComposer.current) expandComposer.current();
      else origin.current?.focus({ preventScroll: true });
      return;
    }
    const index = digit
      ? messages.length - (Number(key) || 10)
      : key === "End"
        ? messages.length - 1
        : key === "Home"
          ? 0
          : key === "Enter"
            ? from
            : from + (key === "ArrowUp" ? -1 : 1);
    const target = messages[index];
    if (!target) {
      if (history?.hasMoreHistory && !history.loading) history.onLoadEarlier();
      return;
    }
    const id = target.message.id;
    if (
      key === "Enter" ||
      (digit &&
        !starting &&
        previous?.key === key &&
        previous.id === id &&
        event.timeStamp - previous.time < 650)
    ) {
      setDetail(describe(target.message, node));
      return;
    }
    if (digit) last.current = { key, id, time: event.timeStamp };
    setCurrent({ id, from: node });
    reveal(target.index);
  }
  useImperativeHandle(ref, () => ({ start: handle }));
  function blur(event: FocusEvent) {
    if (
      event.target instanceof HTMLElement &&
      event.target.matches("[data-message-role]") &&
      event.relatedTarget instanceof Element &&
      !event.relatedTarget.matches("[data-message-role]") &&
      !event.relatedTarget.closest('[role="menu"]')
    )
      setCurrent(null);
  }
  return {
    handle,
    context,
    blur,
    pins,
    dialog: detail && (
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
    ),
  };
}
