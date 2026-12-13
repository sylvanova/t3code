import { createMemoryHistory } from "@tanstack/react-router";
import { NodeId, RuntimeRequestId, ThreadId, TurnItemId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  emitThreadEvent,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const AT = DateTime.makeUnsafe("2026-03-17T19:30:00.000Z");

async function askQuestion(threadId: ThreadId, multiSelect = false) {
  const requestId = RuntimeRequestId.make("ask-1");
  await act(() =>
    emitThreadEvent(threadId, {
      type: "runtime-request.updated",
      payload: {
        id: requestId,
        nodeId: NodeId.make("ask-1"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: AT,
        resolvedAt: null,
      },
    }),
  );
  await act(() =>
    emitThreadEvent(threadId, {
      type: "turn-item.updated",
      payload: {
        id: TurnItemId.make("ask-1"),
        threadId,
        runId: null,
        nodeId: NodeId.make("ask-1"),
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 10,
        status: "completed",
        title: null,
        startedAt: AT,
        completedAt: AT,
        updatedAt: AT,
        type: "user_input_request",
        requestId,
        questions: [
          {
            id: "snack",
            header: "Snack",
            question: "Which snack?",
            options: [
              { label: "Banana", description: "Yellow" },
              { label: "Mango", description: "Orange" },
            ],
            multiSelect,
          },
        ],
      },
    }),
  );
}

// Drafts outlive a test, so each test asks in its own thread.
async function openThread(name: string, options?: { acceptCommands?: boolean }) {
  const thread = threadWithHistory(name, 1);
  const environment = installFakeEnvironment([thread], options);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`Answer 0 for ${name}.`).first()).toBeVisible();
  return { thread, environment, app };
}

const questionStart = () => document.querySelector("[data-pending-question-start]");

it("an arriving question takes focus from the empty message box", async () => {
  const { thread, environment, app } = await openThread("from-composer");
  using _environment = environment;
  await using _app = app;
  await userEvent.click(page.getByTestId("composer-editor"));

  await askQuestion(thread.id);

  await vi.waitFor(() => expect(document.activeElement).toBe(questionStart()));
});

it("an arriving question takes focus from a message the user is reading", async () => {
  const { thread, environment, app } = await openThread("from-message");
  using _environment = environment;
  await using _app = app;
  await userEvent.click(page.getByTestId("composer-editor"));
  // Up in the empty message box reviews the latest message.
  await userEvent.keyboard("{ArrowUp}");
  await vi.waitFor(() => {
    const active = document.activeElement;
    expect(active?.closest("[data-chat-composer-form]")).toBeNull();
    expect(active?.closest("[data-chat-column]")).not.toBeNull();
  });

  await askQuestion(thread.id);

  await vi.waitFor(() => expect(document.activeElement).toBe(questionStart()));
});

it("an arriving question leaves a half-written message alone", async () => {
  const { thread, environment, app } = await openThread("half-written");
  using _environment = environment;
  await using _app = app;
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("half a sentence");
  const editor = document.activeElement;

  await askQuestion(thread.id);

  await expect.element(page.getByText("Which snack?").first()).toBeVisible();
  expect(document.activeElement).toBe(editor);
});

it("a question is one inline dialog", async () => {
  const { thread, environment, app } = await openThread("inline-dialog");
  using _environment = environment;
  await using _app = app;
  await userEvent.click(page.getByTestId("composer-editor"));
  await askQuestion(thread.id);
  await vi.waitFor(() => expect(document.activeElement).toBe(questionStart()));

  // Screen readers keep every row of a dialog in focus mode, so the arrow keys reach the list.
  const dialog = questionStart()?.closest('[role="dialog"]');
  expect(dialog?.getAttribute("aria-modal")).toBe("false");
  expect(dialog?.getAttribute("aria-label")).toBe("Agent question");
  expect(dialog?.querySelector('[role="radio"]')).not.toBeNull();
  expect(dialog?.querySelector('input[aria-label="Something else"]')).not.toBeNull();

});

it("Space ticks answers of a pick-several question without moving on", async () => {
  const { thread, environment, app } = await openThread("pick-several");
  using _environment = environment;
  await using _app = app;
  await userEvent.click(page.getByTestId("composer-editor"));
  await askQuestion(thread.id, true);
  await vi.waitFor(() => expect(document.activeElement).toBe(questionStart()));

  await userEvent.keyboard("{ArrowDown}");
  await userEvent.keyboard(" ");
  await userEvent.keyboard("{ArrowDown}");
  await userEvent.keyboard(" ");

  const boxes = () => Array.from(document.querySelectorAll('[role="checkbox"]'));
  await vi.waitFor(() =>
    expect(boxes().map((box) => box.getAttribute("aria-checked"))).toEqual(["true", "true"]),
  );
  expect(document.activeElement).toBe(boxes()[1]);
});

it("says the answer was sent when the last answer leaves with the question", async () => {
  const notify = vi.fn();
  Object.defineProperty(document, "ariaNotify", { value: notify, configurable: true });
  try {
    const { thread, environment, app } = await openThread("answer-sent", { acceptCommands: true });
    using _environment = environment;
    await using _app = app;
    await userEvent.click(page.getByTestId("composer-editor"));
    await askQuestion(thread.id);
    await vi.waitFor(() => expect(document.activeElement).toBe(questionStart()));

    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard(" ");

    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith("Answer sent"));
  } finally {
    delete (document as Document & { ariaNotify?: unknown }).ariaNotify;
  }
});
