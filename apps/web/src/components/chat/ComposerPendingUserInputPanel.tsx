import { type RuntimeRequestId, type ScopedThreadRef } from "@t3tools/contracts";
import { markdownProseDirection, textDirection } from "~/textDirection";
import { useGT } from "gt-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  memo,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { BackgroundThreadContext } from "./backgroundThread";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type PendingUserInput } from "../../session-logic";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import { CheckboxMark } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { isEditableFocused } from "~/lib/editableFocus";
import { isInSideChatPane } from "~/lib/sideChatPane";
import { ComposerBanner } from "./ComposerBanner";
import ChatMarkdown from "../ChatMarkdown";

interface PendingUserInputPanelProps {
  pendingUserInputs: PendingUserInput[];
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled?: boolean;
  respondingRequestIds: RuntimeRequestId[];
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  /** False when the option could not be taken; the panel then neither selects nor advances. */
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
  onChangeCustomAnswer: (questionId: string, value: string) => void;
  /** Moves focus into the message box itself, past the question. */
  onFocusComposer: () => void;
  /** The thread's own draft message is empty, so a new question may take focus. */
  composerEmpty: boolean;
}

export const ComposerPendingUserInputPanel = memo(function ComposerPendingUserInputPanel({
  pendingUserInputs,
  cwd,
  threadRef,
  disabled = false,
  respondingRequestIds,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
  onChangeCustomAnswer,
  onFocusComposer,
  composerEmpty,
}: PendingUserInputPanelProps) {
  if (pendingUserInputs.length === 0) return null;
  const activePrompt = pendingUserInputs[0];
  if (!activePrompt) return null;

  return (
    <ComposerPendingUserInputCard
      key={activePrompt.requestId}
      prompt={activePrompt}
      cwd={cwd}
      threadRef={threadRef}
      disabled={disabled}
      isResponding={respondingRequestIds.includes(activePrompt.requestId)}
      answers={answers}
      questionIndex={questionIndex}
      onToggleOption={onToggleOption}
      onAdvance={onAdvance}
      onDismiss={onDismiss}
      onChangeCustomAnswer={onChangeCustomAnswer}
      onFocusComposer={onFocusComposer}
      composerEmpty={composerEmpty}
    />
  );
});

/**
 * An arriving question may take focus from nowhere, from the message box, or from a reader in the
 * same thread's conversation, such as a message in the timeline. It never takes it out of another
 * text field, where the user may be typing, or from outside the thread's column.
 */
function focusMayMoveToArrivingQuestion(active: Element | null, question: HTMLElement | null) {
  if (active === null || active === document.body) return true;
  if (!(active instanceof HTMLElement) || question === null) return false;
  const conversation =
    question.closest("[data-chat-column]") ?? question.closest("[data-chat-composer-form]");
  if (conversation === null || !conversation.contains(active)) return false;
  const typesText =
    active.isContentEditable ||
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement;
  if (!typesText) return true;
  return active.isContentEditable && active.closest("[data-chat-composer-form]") !== null;
}

const ComposerPendingUserInputCard = memo(function ComposerPendingUserInputCard({
  prompt,
  cwd,
  threadRef,
  disabled,
  isResponding,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
  onChangeCustomAnswer,
  onFocusComposer,
  composerEmpty,
}: {
  prompt: PendingUserInput;
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  isResponding: boolean;
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
  onChangeCustomAnswer: (questionId: string, value: string) => void;
  onFocusComposer: () => void;
  composerEmpty: boolean;
}) {
  const gt = useGT();
  const rowsId = useId();
  const rowRefs = useRef<Array<HTMLElement | null>>([]);
  // The roving row, kept per question so the next question starts at its question row.
  const [rovingRow, setRovingRow] = useState<{ questionId: string; row: number } | null>(null);
  // Whether keyboard focus is inside the question, to carry it to the next question and back.
  const focusInsideRef = useRef(false);
  // Message-mode requests remain answerable after their provider turn ends.
  const canRespond = prompt.responseCapability !== "not_resumable";
  const responseDisabled = disabled || isResponding || !canRespond;
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const advance = useStableCallback(onAdvance);
  const [optimisticSingleSelect, setOptimisticSingleSelect] = useState<{
    questionId: string;
    optionValue: string;
  } | null>(null);
  const [collapsedQuestionId, setCollapsedQuestionId] = useState<string | null>(null);
  // Keep question identity stable for its shortcut listener.
  const progress = derivePendingUserInputProgress(prompt.questions, answers, questionIndex);
  const activeQuestion = progress.activeQuestion;
  const customAnswerActive = progress.customAnswer.trim().length > 0;
  // Read before later hooks to preserve the question's compiler cache.
  const draftSelectedOptions = activeQuestion?.options.map(
    (option) =>
      !customAnswerActive && progress.selectedOptionValues.includes(option.value ?? option.label),
  );
  const isCollapsed = collapsedQuestionId !== null && collapsedQuestionId === activeQuestion?.id;

  if (
    optimisticSingleSelect &&
    activeQuestion &&
    !activeQuestion.multiSelect &&
    (optimisticSingleSelect.questionId !== activeQuestion.id ||
      (!customAnswerActive &&
        progress.selectedOptionValues.includes(optimisticSingleSelect.optionValue)))
  ) {
    setOptimisticSingleSelect(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the auto-advance timer when the question changes, input is disabled, or the panel unmounts
  useEffect(() => {
    const clearAutoAdvance = () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
    if (disabled || activeQuestion?.id === undefined) clearAutoAdvance();
    return clearAutoAdvance;
  }, [activeQuestion?.id, disabled]);

  const handleOptionSelection = (questionId: string, optionValue: string) => {
    if (disabled || isResponding) return;
    if (activeQuestion?.multiSelect) {
      onToggleOption(questionId, optionValue);
      return;
    }
    if (!onToggleOption(questionId, optionValue)) return;
    setOptimisticSingleSelect({ questionId, optionValue });
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      advance();
    }, 200);
  };

  const selectOptionFromShortcut = useEffectEvent(handleOptionSelection);
  const backgroundThread = use(BackgroundThreadContext);
  const shortcutOptionCount =
    activeQuestion && !responseDisabled && !isCollapsed && !backgroundThread
      ? Math.min(activeQuestion.options.length, 9)
      : 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a document keydown listener for digit shortcuts while a question is answerable
  useEffect(() => {
    if (!activeQuestion || shortcutOptionCount === 0) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (isInSideChatPane(target) || isEditableFocused(target)) return;
      if (
        target instanceof HTMLElement &&
        target.closest(
          '[role="dialog"]:not([data-inline-dialog]), [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
        )
      ) {
        return;
      }
      const digit = Number.parseInt(event.key, 10);
      if (Number.isNaN(digit) || digit < 1 || digit > 9) return;
      const optionIndex = digit - 1;
      if (optionIndex >= activeQuestion.options.length) return;
      const option = activeQuestion.options[optionIndex];
      if (!option) return;
      event.preventDefault();
      if (event.repeat) return;
      selectOptionFromShortcut(activeQuestion.id, option.value ?? option.label);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [activeQuestion, shortcutOptionCount]);

  // Focusing a row records it as the roving row through its focus handler.
  const focusQuestionStart = useEffectEvent(() => rowRefs.current[0]?.focus());
  const shouldTakeFocus = useEffectEvent(() => {
    if (!canRespond || backgroundThread || isCollapsed) return false;
    if (!composerEmpty || progress.customAnswer.trim().length > 0) return false;
    return focusMayMoveToArrivingQuestion(document.activeElement, rowRefs.current[0] ?? null);
  });
  const returnFocus = useEffectEvent(onFocusComposer);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a question that arrives while the message box is empty takes focus; one that leaves with focus inside hands it back
  useEffect(() => {
    if (shouldTakeFocus()) focusQuestionStart();
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs before the rows leave the DOM, while focus can still be seen inside them
  useLayoutEffect(
    () => () => {
      const active = document.activeElement;
      if (!rowRefs.current.some((row) => row !== null && row.contains(active))) return;
      window.requestAnimationFrame(() => {
        const next = document.activeElement;
        if (next === null || next === document.body) returnFocus();
      });
    },
    [],
  );
  const previousQuestionIdRef = useRef(activeQuestion?.id);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the next question of the same request starts at its question row
  useEffect(() => {
    if (previousQuestionIdRef.current === activeQuestion?.id) return;
    previousQuestionIdRef.current = activeQuestion?.id;
    if (focusInsideRef.current) focusQuestionStart();
  }, [activeQuestion?.id]);

  if (!activeQuestion) {
    return null;
  }

  const allowsTypedAnswer =
    activeQuestion.allowCustomAnswer !== false && activeQuestion.initialAnswer === undefined;
  const optionRowStart = 1;
  const typedRow = allowsTypedAnswer ? optionRowStart + activeQuestion.options.length : -1;
  const rowCount =
    optionRowStart +
    activeQuestion.options.length +
    (allowsTypedAnswer ? 1 : 0) +
    (prompt.dismissible ? 1 : 0);
  const dismissRow = prompt.dismissible ? rowCount - 1 : -1;
  const focusRow =
    rovingRow?.questionId === activeQuestion.id ? Math.min(rovingRow.row, rowCount - 1) : 0;
  const moveTo = (row: number) => {
    rowRefs.current[Math.max(0, Math.min(rowCount - 1, row))]?.focus();
  };
  const rowProps = (row: number) => ({
    ref: (element: HTMLElement | null) => {
      rowRefs.current[row] = element;
    },
    tabIndex: row === focusRow ? 0 : -1,
    onFocus: () => setRovingRow({ questionId: activeQuestion.id, row }),
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => onRowKeyDown(event, row),
  });
  function onRowKeyDown(event: ReactKeyboardEvent<HTMLElement>, row: number) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const typing = row === typedRow;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onFocusComposer();
      return;
    }
    if (event.shiftKey) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        moveTo(row + (event.key === "ArrowDown" ? 1 : -1));
        return;
      case "Home":
      case "End":
        if (typing) return;
        event.preventDefault();
        moveTo(event.key === "Home" ? 0 : rowCount - 1);
        return;
      case "Enter":
      case " ": {
        if (typing && event.key === " ") return;
        // Keep Enter from submitting the composer form or reaching its shortcuts.
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (row === dismissRow) {
          if (!isResponding) onDismiss(prompt.requestId);
          return;
        }
        if (typing) {
          if (progress.customAnswer.trim().length > 0 && !responseDisabled) onAdvance();
          return;
        }
        const option = activeQuestion?.options[row - optionRowStart];
        if (!option) return;
        // Several answers: Space ticks a row, Enter confirms the question.
        if (activeQuestion?.multiSelect && event.key === "Enter") {
          if (progress.canAdvance && !responseDisabled) onAdvance();
          return;
        }
        handleOptionSelection(activeQuestion.id, option.value ?? option.label);
        return;
      }
    }
  }

  const promptDirection = markdownProseDirection(
    prompt.questions
      .flatMap((question) => [
        question.header,
        question.question,
        ...question.options.flatMap((option) => [option.label, option.description ?? ""]),
      ])
      .join(" "),
  );
  const questionTextAlign = promptDirection === "rtl" ? "text-right" : "text-left";

  return (
    <Collapsible
      dir={promptDirection}
      open={!isCollapsed}
      data-pending-user-input-options={shortcutOptionCount > 0 ? shortcutOptionCount : undefined}
      onFocus={() => {
        focusInsideRef.current = true;
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          focusInsideRef.current = false;
        }
      }}
      onOpenChange={(open) => {
        setCollapsedQuestionId(open ? null : activeQuestion.id);
      }}
    >
      <CollapsibleTrigger
        // Pointer only: the question row and the Dismiss row carry this for the keyboard.
        render={<ComposerBanner.Row render={<button type="button" tabIndex={-1} aria-hidden />} />}
        title={
          isCollapsed
            ? gt`Show the question and its options`
            : gt`Hide the question and its options`
        }
        data-pending-user-input-toggle={isCollapsed ? "collapsed" : "expanded"}
        className="px-4 py-1.5"
      >
        <ComposerBanner.Content>
          <span
            className={cn(
              "min-w-0 text-muted-foreground",
              isCollapsed ? "max-w-1/2 truncate" : "wrap-anywhere",
            )}
            dir={textDirection(activeQuestion.header)}
          >
            {activeQuestion.header}
          </span>
          {isCollapsed ? (
            <>
              <ComposerBanner.Separator />
              <span
                className={cn("min-w-0 flex-1 truncate text-secondary-label", questionTextAlign)}
                dir={markdownProseDirection(activeQuestion.question)}
              >
                {activeQuestion.question}
              </span>
            </>
          ) : null}
        </ComposerBanner.Content>
        <ComposerBanner.Actions className="gap-0">
          {prompt.questions.length > 1 ? (
            <ComposerBanner.Count>
              {questionIndex + 1}/{prompt.questions.length}
            </ComposerBanner.Count>
          ) : null}
          <ComposerBanner.ToggleIcon expanded={!isCollapsed} />
          {prompt.dismissible ? (
            <ComposerBanner.Dismiss
              render={<span role="button" tabIndex={-1} />}
              aria-label={gt`Dismiss question without answering`}
              title={gt`Dismiss question without answering`}
              disabled={isResponding}
              data-pending-user-input-dismiss
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onDismiss(prompt.requestId);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                onDismiss(prompt.requestId);
              }}
            />
          ) : null}
        </ComposerBanner.Actions>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ComposerBanner.Scroll>
          {/* A dialog lets screen readers keep every row in focus mode, so the arrow keys reach
              the list; it is inline, not a popup, which aria-modal="false" tells the app. */}
          <ComposerBanner.Body
            role="dialog"
            aria-modal="false"
            aria-label={gt`Agent question`}
            data-inline-dialog
            className="ps-6 pe-4 pb-1 wrap-anywhere sm:ps-5.5"
          >
            <div
              role="heading"
              aria-level={3}
              data-pending-question-start
              className={cn(
                "rounded-md outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25",
                questionTextAlign,
              )}
              {...rowProps(0)}
            >
              <span className="sr-only">
                {prompt.questions.length > 1
                  ? gt`Question ${{ number: questionIndex + 1 }} of ${{ total: prompt.questions.length }}`
                  : gt`Question`}
                {": "}
                {activeQuestion.header}
                {", "}
              </span>
              <ChatMarkdown
                text={activeQuestion.question}
                cwd={cwd}
                threadRef={threadRef}
                lineBreaks
                className="pt-0.5 text-foreground/85"
              />
            </div>
            {/* Rows span the header row's width so the radios align with the question text and the shortcut column sits under the dismiss button. */}
            <div
              role={activeQuestion.multiSelect ? "group" : "radiogroup"}
              aria-label={activeQuestion.header}
              className="-ms-2 mt-1.5 sm:-ms-1.5"
            >
              {activeQuestion.options.map((option, index) => {
                const optionValue = option.value ?? option.label;
                const isOptimisticallySelected =
                  optimisticSingleSelect?.questionId === activeQuestion.id &&
                  optimisticSingleSelect.optionValue === optionValue;
                const isSelected =
                  isOptimisticallySelected || draftSelectedOptions?.[index] === true;
                const className = cn(
                  questionTextAlign,
                  "group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-2 sm:ps-1.5 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25",
                  isSelected ? "text-foreground" : "text-foreground/70 hover:bg-muted/30",
                  (disabled || isResponding) && "opacity-50 cursor-not-allowed",
                  !disabled && !isResponding && "cursor-pointer",
                );
                const previewId = option.preview ? `${rowsId}-preview-${index}` : undefined;
                // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
                return (
                  <div key={`${activeQuestion.id}:${optionValue}`}>
                    <div
                      role={activeQuestion.multiSelect ? "checkbox" : "radio"}
                      aria-checked={isSelected}
                      aria-disabled={disabled || isResponding}
                      aria-describedby={previewId}
                      onClick={() => {
                        handleOptionSelection(activeQuestion.id, optionValue);
                      }}
                      className={className}
                      {...rowProps(optionRowStart + index)}
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none flex h-5 shrink-0 items-center"
                      >
                        {activeQuestion.multiSelect ? (
                          <CheckboxMark checked={isSelected} variant="contrast" />
                        ) : (
                          <OptionRadio checked={isSelected} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <span className="text-sm font-medium" dir={textDirection(option.label)}>
                          {option.label}
                        </span>
                        {option.description && option.description !== option.label ? (
                          <span
                            className="text-secondary-label text-2xs"
                            dir={textDirection(option.description)}
                          >
                            {", "}
                            {option.description}
                          </span>
                        ) : null}
                      </div>
                      {index < 9 ? (
                        <span
                          aria-hidden
                          className="flex h-5 w-7 shrink-0 items-center justify-center sm:w-6"
                        >
                          <Kbd>{index + 1}</Kbd>
                        </span>
                      ) : null}
                    </div>
                    {/* The preview sits outside the row: it can hold links, and a click on a single-select option advances. */}
                    {option.preview ? (
                      <div id={previewId}>
                        <ChatMarkdown
                          text={option.preview}
                          cwd={cwd}
                          threadRef={threadRef}
                          lineBreaks
                          className="ps-9 pe-2 pb-1.5 text-xs text-foreground/70 sm:ps-8"
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {allowsTypedAnswer ? (
              <input
                type="text"
                aria-label={gt`Something else`}
                placeholder={gt`Something else`}
                autoComplete="off"
                disabled={responseDisabled}
                value={progress.customAnswer}
                onChange={(event) => onChangeCustomAnswer(activeQuestion.id, event.target.value)}
                className="mt-1 w-full rounded-md border border-border/60 bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25"
                {...rowProps(typedRow)}
              />
            ) : null}
            {prompt.dismissible ? (
              <button
                type="button"
                disabled={isResponding}
                onClick={() => onDismiss(prompt.requestId)}
                className="mt-1 w-full rounded-md px-2 py-1.5 text-start text-sm text-muted-foreground outline-none hover:bg-muted/30 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25"
                {...rowProps(dismissRow)}
              >
                {gt`Dismiss question`}
              </button>
            ) : null}
          </ComposerBanner.Body>
        </ComposerBanner.Scroll>
      </CollapsiblePanel>
    </Collapsible>
  );
});

// Drawn with ui/radio-group's look instead of using its Radio: Radio only checks inside a
// RadioGroup, whose arrow keys select options and would trip the single-select auto-advance.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-foreground/55 bg-background not-dark:bg-clip-padding sm:size-4 dark:bg-input/32",
        checked ? "shadow-none" : "shadow-xs/5",
      )}
    >
      {checked ? (
        <span className="-inset-px absolute flex items-center justify-center rounded-full bg-primary before:size-2 before:rounded-full before:bg-primary-foreground sm:before:size-1.5" />
      ) : null}
    </span>
  );
}
