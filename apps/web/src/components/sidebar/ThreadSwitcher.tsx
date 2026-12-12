import { useId, useLayoutEffect, useRef, useState } from "react";
import { useGT } from "gt-react";
import { SearchIcon, CheckIcon } from "lucide-react";
import { CommandDialog, CommandDialogPopup } from "../ui/command";
import { useComposerHandleContext } from "../../composerHandleContext";
import { cn } from "../../lib/utils";

export interface SwitchThread {
  key: string;
  title: string;
  description: string;
  current: boolean;
}

export function ThreadSwitcher({
  threads,
  close,
  select,
}: {
  threads: readonly SwitchThread[];
  close: () => void;
  select: (key: string) => void;
}) {
  const gt = useGT();
  const id = useId();
  const composer = useComposerHandleContext();
  const chosen = useRef(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      threads.findIndex((t) => t.current),
    ),
  );
  const words = query.toLowerCase().trim().split(/\s+/);
  const results = query.trim()
    ? threads.filter((t) => {
        const text = (t.title + " " + t.description).toLowerCase();
        return words.every((word) => text.includes(word));
      })
    : threads;
  const active = results[index];
  const activeId = active ? id + "-" + encodeURIComponent(active.key) : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the active option in view while focus stays on the search field.
  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);
  function choose(thread: SwitchThread) {
    chosen.current = true;
    close();
    select(thread.key);
  }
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
            aria-autocomplete="list"
            aria-controls={id}
            aria-activedescendant={activeId}
            aria-label={gt`Filter threads`}
            placeholder={gt`Filter threads by title or project`}
            autoComplete="off"
            className="h-12 flex-1 bg-transparent text-sm outline-none"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(
                event.target.value.trim()
                  ? 0
                  : Math.max(
                      0,
                      threads.findIndex((t) => t.current),
                    ),
              );
            }}
            onKeyDown={(event) => {
              if (
                event.nativeEvent.isComposing ||
                event.altKey ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey
              )
                return;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (results.length)
                  setIndex(
                    (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) %
                      results.length,
                  );
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (active) choose(active);
              }
            }}
          />
        </div>
        <div
          role="listbox"
          aria-label={gt`Threads`}
          id={id}
          className="min-h-0 overflow-y-auto p-1"
        >
          {results.map((t, i) => (
            <div
              key={t.key}
              id={id + "-" + encodeURIComponent(t.key)}
              role="option"
              aria-selected={i === index}
              aria-label={[t.title, t.current ? gt`Current thread` : null, t.description]
                .filter(Boolean)
                .join(", ")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(t)}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-muted",
                i === index && "bg-accent text-accent-foreground",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate">{t.title}</div>
                <div className="truncate text-xs text-muted-foreground">{t.description}</div>
              </div>
              {t.current && <CheckIcon className="size-4" aria-hidden />}
            </div>
          ))}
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
