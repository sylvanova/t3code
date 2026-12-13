# Keyboard focus

Navigate T3 Code's workspace, sidebar, and settings entirely from the keyboard on web and desktop. See [Keybindings](./keybindings.md) to customize shortcuts.

## Move between workspace areas

Press `F6` or `Shift+F6` to cycle between visible workspace areas—the Threads sidebar, conversation, composer, and open panels (or the section list and content pane in Settings). Each area remembers its last focused control, and hidden areas are skipped.

In a web browser, plain `F6` may focus the browser toolbar. Use `mod+F6` and `mod+Shift+F6` instead (`Cmd` on macOS, `Ctrl` elsewhere), or run **Focus Next / Previous Workspace Area** from the command palette.

## Switch threads directly

In the desktop app, press `Ctrl+G` from chat to open the thread switcher, a dialog named Threads. It lists loaded threads within the current project scope in the sidebar's groups: Pinned, the project folders (or Active without folders), Working, Snoozed and Settled. Each group is an expandable entry with its thread count. The switcher starts on the current thread and opens its group for that visit if it is collapsed.

- `Up` and `Down`: Move through groups and threads.
- `Right`: Expands a collapsed group, or moves into an expanded one.
- `Left`: Collapses a group, or moves from a thread to its group.
- `Home` and `End`: Move to the first or last entry.
- `Enter`: Opens the selected thread, or expands or collapses the selected group.
- `Ctrl+Shift+P` and `Ctrl+Shift+S`: Pin or unpin, and settle or un-settle, the selected thread. These follow the `thread.pin` and `thread.settle` keybindings.
- `Applications` or `Shift+F10`: Opens the selected thread's context menu, the same one as in the sidebar.
- `Escape`: Returns without switching.

Typing filters by title, project or status and lists matches from every group, collapsed ones included, in one flat list. `Left`, `Right`, `Home` and `End` then edit the filter text. Clearing the filter returns to the groups.

Each group's expanded state is remembered separately from the sidebar's. Snoozed and Settled start collapsed. The list stays in place while the switcher is open; only a thread you act on from the switcher moves to its new group. Menu actions that leave the list, such as opening project settings or deleting, close the switcher. Terminal input, previews and configured shortcuts take precedence over `Ctrl+G`.

## Answer agent questions

When an agent asks a question, it appears above the composer as one list inside a dialog named Agent question, so screen readers stay in focus mode on every row: the question first, then each answer, then a **Something else** field, then **Dismiss question** when the agent allows skipping. Opening a thread that waits on a question puts focus on the question. A question that arrives while the composer is empty takes focus from the composer or from the thread's conversation, such as a message being reviewed, but never from another text field or from outside the thread.

- `Up` and `Down`: Move through the question, the answers and the fields.
- `Home` and `End`: Move to the first or last row, outside the **Something else** field.
- `Enter` or `Space` on an answer: Picks it and moves to the next question. When several answers are allowed, `Space` ticks an answer and `Enter` confirms the question.
- `Enter` in **Something else**: Sends the typed answer.
- `Escape`: Moves to the composer without answering.
- `1` to `9`: Pick an answer while focus is outside a text field.

Only one row is a Tab stop, so `Tab` leaves the list. Picking the answer to the last question sends all answers; screen readers then hear "Answer sent", or "Question dismissed" after a dismissal, and focus returns to the composer.

## Browse threads and settings

- `Tab`: Moves through each thread row and its actions.
- `Up` / `Down`: Moves between threads (or Settings sections) without opening them.
- `Enter`: Opens the focused thread or toggles a group.
- `Right` / `Left`: Expands and collapses groups.
- `F2`: Renames the focused thread.
- `Shift+F10` (or Context Menu key): Opens the focused thread's menu (`Esc` closes it).

## Focus behavior

- Closing the command palette returns focus to the composer in chat (or the previous control elsewhere).
- While the command palette or model picker is open, number shortcuts select its entries instead of switching threads.
- If you resume typing in the composer while a terminal is starting, the composer keeps focus when the terminal finishes loading.
