import * as Schema from "effect/Schema";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { part, plural, useGT } from "gt-react";
import { CheckIcon, ChevronRightIcon, SearchIcon } from "lucide-react";
import type { ContextMenuSource } from "@t3tools/contracts";
import { CommandDialog, CommandDialogPopup } from "../ui/command";
import { useComposerHandleContext } from "../../composerHandleContext";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";

export interface SwitchThread {
  key: string;
  title: string;
  /** Project, environment and status, without the group the thread is listed under. */
  details: readonly string[];
  current: boolean;
}

export interface SwitchGroup {
  /** Stable across visits: the expanded state is remembered under it. */
  key: string;
  label: string;
  threads: readonly SwitchThread[];
}

// Separate from the sidebar shelves: a quick switcher can keep Settled closed while the
// sidebar shows it, and opening it here does not page in older settled threads.
const EXPANDED_STORAGE_KEY = "t3code:thread-switcher:expanded";
const ExpandedSchema = Schema.Record(Schema.String, Schema.Boolean);
const NOTHING_STORED: Readonly<Record<string, boolean>> = {};
const COLLAPSED_BY_DEFAULT = new Set(["snoozed", "settled"]);

type Row =
  | { kind: "group"; id: string; group: SwitchGroup; expanded: boolean; position: number }
  | {
      kind: "thread";
      id: string;
      thread: SwitchThread;
      group: SwitchGroup;
      level: 1 | 2;
      position: number;
      size: number;
    };

const groupRowId = (key: string) => "group:" + key;
const threadRowId = (key: string) => "thread:" + key;
const isContextMenuKey = (event: { key: string; shiftKey: boolean }) =>
  event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");

export function ThreadSwitcher({
  groups,
  close,
  select,
  runShortcut,
  openMenu,
}: {
  groups: readonly SwitchGroup[];
  close: () => void;
  select: (key: string) => void;
  /** Runs a thread shortcut such as pin or settle on the thread; false when the key is not one. */
  runShortcut: (key: string, event: KeyboardEvent) => boolean;
  openMenu: (key: string, position: { x: number; y: number }, source: ContextMenuSource) => void;
}) {
  const gt = useGT();
  const id = useId();
  const composer = useComposerHandleContext();
  const chosen = useRef(false);
  const menuKeyDown = useRef(false);
  // Where the highlight was, for when its thread leaves the list.
  const [lastIndex, setLastIndex] = useState(0);
  const [stored, setStored] = useLocalStorage(EXPANDED_STORAGE_KEY, NOTHING_STORED, ExpandedSchema);
  const currentThread = groups.flatMap((group) => group.threads).find((thread) => thread.current);
  const currentRowId = currentThread ? threadRowId(currentThread.key) : null;
  // The current thread's group opens for this visit only; the remembered state is unchanged.
  const [visitOpenKey, setVisitOpenKey] = useState(
    () => groups.find((group) => group.threads.some((thread) => thread.current))?.key ?? null,
  );
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(currentRowId);

  const isExpanded = (key: string) =>
    key === visitOpenKey || (stored[key] ?? !COLLAPSED_BY_DEFAULT.has(key));
  const filtering = query.trim() !== "";
  const rows: Row[] = [];
  if (filtering) {
    // A filter searches every group, collapsed ones included, as one flat list.
    const words = query.toLowerCase().trim().split(/\s+/);
    for (const group of groups) {
      for (const thread of group.threads) {
        const text = [thread.title, ...thread.details, group.label].join(" ").toLowerCase();
        if (!words.every((word) => text.includes(word))) continue;
        rows.push({
          kind: "thread",
          id: threadRowId(thread.key),
          thread,
          group,
          level: 1,
          position: 0,
          size: 0,
        });
      }
    }
    rows.forEach((row, index) => {
      if (row.kind !== "thread") return;
      row.position = index + 1;
      row.size = rows.length;
    });
  } else {
    groups.forEach((group, groupIndex) => {
      const expanded = isExpanded(group.key);
      rows.push({
        kind: "group",
        id: groupRowId(group.key),
        group,
        expanded,
        position: groupIndex + 1,
      });
      if (!expanded) return;
      group.threads.forEach((thread, threadIndex) =>
        rows.push({
          kind: "thread",
          id: threadRowId(thread.key),
          thread,
          group,
          level: 2,
          position: threadIndex + 1,
          size: group.threads.length,
        }),
      );
    });
  }

  const resolveIndex = () => {
    if (rows.length === 0) return -1;
    if (activeId === null) return 0;
    const exact = rows.findIndex((row) => row.id === activeId);
    if (exact >= 0) return exact;
    // A thread in a collapsed group, or one that just moved into it, is found at its header.
    const owner = groups.find((group) =>
      group.threads.some((thread) => threadRowId(thread.key) === activeId),
    );
    const header = owner ? rows.findIndex((row) => row.id === groupRowId(owner.key)) : -1;
    return header >= 0 ? header : Math.min(lastIndex, rows.length - 1);
  };
  const index = resolveIndex();
  const active = index >= 0 ? rows[index] : undefined;
  const domId = (row: Row) => id + "-" + encodeURIComponent(row.id);
  const activeDomId = active ? domId(active) : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the active row in view while focus stays on the search field.
  useLayoutEffect(() => {
    if (activeDomId) document.getElementById(activeDomId)?.scrollIntoView({ block: "nearest" });
  }, [activeDomId]);

  function activate(row: Row | undefined) {
    if (!row) return;
    setLastIndex(rows.indexOf(row));
    setActiveId(row.id);
  }
  function setGroupExpanded(group: SwitchGroup, expanded: boolean) {
    if (group.key === visitOpenKey) setVisitOpenKey(null);
    setStored((current) => ({ ...current, [group.key]: expanded }));
  }
  function choose(thread: SwitchThread) {
    chosen.current = true;
    close();
    select(thread.key);
  }
  function showMenu(row: Row | undefined, source: ContextMenuSource) {
    if (row?.kind !== "thread") return;
    const rect = document.getElementById(domId(row))?.getBoundingClientRect();
    setLastIndex(rows.indexOf(row));
    openMenu(row.thread.key, { x: rect?.left ?? 0, y: rect?.bottom ?? 0 }, source);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (!event.altKey && !event.ctrlKey && !event.metaKey && isContextMenuKey(event)) {
      // Like the sidebar rows, open on release so the key does not reach the menu.
      event.preventDefault();
      event.stopPropagation();
      menuKeyDown.current = true;
      return;
    }
    if (
      active?.kind === "thread" &&
      (event.altKey || event.ctrlKey || event.metaKey) &&
      runShortcut(active.thread.key, event.nativeEvent)
    ) {
      event.preventDefault();
      event.stopPropagation();
      setLastIndex(index);
      return;
    }
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const move = (target: number) => {
      event.preventDefault();
      activate(rows[target]);
    };
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        if (rows.length === 0) return;
        move((index + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
        return;
      case "Enter":
        event.preventDefault();
        if (active?.kind === "thread") choose(active.thread);
        else if (active) setGroupExpanded(active.group, !active.expanded);
        return;
    }
    // With an empty filter the caret has nowhere to go, so these keys work the tree.
    if (filtering || !active) return;
    switch (event.key) {
      case "Home":
        move(0);
        return;
      case "End":
        move(rows.length - 1);
        return;
      case "ArrowRight":
        event.preventDefault();
        if (active.kind !== "group") return;
        if (!active.expanded) setGroupExpanded(active.group, true);
        else if (rows[index + 1]?.kind === "thread") activate(rows[index + 1]);
        return;
      case "ArrowLeft":
        event.preventDefault();
        if (active.kind === "group") {
          if (active.expanded) setGroupExpanded(active.group, false);
        } else {
          activate(rows.find((row) => row.id === groupRowId(active.group.key)));
        }
        return;
    }
  }

  function onKeyUp(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (!menuKeyDown.current || (event.key !== "ContextMenu" && event.key !== "F10")) return;
    menuKeyDown.current = false;
    event.preventDefault();
    event.stopPropagation();
    showMenu(active, "keyboard");
  }

  const threadLabel = (row: Extract<Row, { kind: "thread" }>) => {
    const details = row.thread.details.filter((detail) => detail !== row.group.label);
    return [
      ...new Set([
        row.thread.title,
        ...(row.thread.current ? [gt`Current thread`] : []),
        ...details,
        ...(filtering ? [row.group.label] : []),
      ]),
    ].join(", ");
  };
  const threadCount = (count: number) =>
    gt`${plural(
      { count },
      {
        one: part`${{ count }} thread`,
        other: part`${{ count }} threads`,
      },
    )}`;

  return (
    <CommandDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <CommandDialogPopup
        aria-label={gt`Switch thread`}
        className="flex flex-col overflow-hidden"
        finalFocus={() => {
          if (!chosen.current) return true;
          composer?.current?.focusAtEnd();
          return false;
        }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b px-4">
          <SearchIcon aria-hidden className="size-4 text-muted-foreground" />
          <input
            role="combobox"
            aria-expanded="true"
            aria-haspopup="tree"
            aria-autocomplete="list"
            aria-controls={id}
            aria-activedescendant={activeDomId}
            aria-label={gt`Filter threads`}
            placeholder={gt`Filter threads by title or project`}
            autoComplete="off"
            className="h-12 flex-1 bg-transparent text-sm outline-none"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLastIndex(0);
              setActiveId(event.target.value.trim() ? null : currentRowId);
            }}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
          />
        </div>
        <div role="tree" aria-label={gt`Threads`} id={id} className="min-h-0 overflow-y-auto p-1">
          {rows.map((row, i) =>
            row.kind === "group" ? (
              <div
                key={row.id}
                id={domId(row)}
                role="treeitem"
                aria-level={1}
                aria-posinset={row.position}
                aria-setsize={groups.length}
                aria-expanded={row.expanded}
                aria-selected={i === index}
                aria-label={row.group.label + ", " + threadCount(row.group.threads.length)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  activate(row);
                  setGroupExpanded(row.group, !row.expanded);
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted",
                  i === index && "bg-accent text-accent-foreground",
                )}
              >
                <ChevronRightIcon
                  aria-hidden
                  className={cn(
                    "size-3.5 shrink-0 transition-transform",
                    row.expanded && "rotate-90",
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{row.group.label}</span>
                <span aria-hidden>{row.group.threads.length}</span>
              </div>
            ) : (
              <div
                key={row.id}
                id={domId(row)}
                role="treeitem"
                aria-level={row.level}
                aria-posinset={row.position}
                aria-setsize={row.size}
                aria-selected={i === index}
                aria-label={threadLabel(row)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row.thread)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  activate(row);
                  openMenu(row.thread.key, { x: event.clientX, y: event.clientY }, "mouse");
                }}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-muted",
                  row.level === 2 && "pl-8",
                  i === index && "bg-accent text-accent-foreground",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{row.thread.title}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {(filtering ? [...row.thread.details, row.group.label] : row.thread.details)
                      .filter((detail, n, all) => all.indexOf(detail) === n)
                      .join(", ")}
                  </div>
                </div>
                {row.thread.current && <CheckIcon className="size-4" aria-hidden />}
              </div>
            ),
          )}
        </div>
        {!active && (
          <p
            role="status"
            className="p-4 text-center text-sm text-muted-foreground"
          >{gt`No matching threads`}</p>
        )}
      </CommandDialogPopup>
    </CommandDialog>
  );
}
