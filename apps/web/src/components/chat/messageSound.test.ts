import { expect, it } from "vite-plus/test";
import { nextMessageSound } from "./messageSound";
const row = (ordinal: number, type = "assistant_message", visibility = "local") => ({
  visibility,
  item: { ordinal, type },
});
it("sounds once per new assistant message, including progress before completion", () => {
  const initial = nextMessageSound(null, "a", [row(4)]);
  expect(initial.play).toBe(false);
  const prompt = nextMessageSound(initial.cursor, "a", [row(4), row(5, "user_message")]);
  expect(prompt.play).toBe(false);
  const reply = nextMessageSound(prompt.cursor, "a", [row(6), row(7, "tool_call")]);
  expect(reply.play).toBe(true);
  expect(nextMessageSound(reply.cursor, "a", [row(1), row(6), row(7, "tool_call")]).play).toBe(
    false,
  );
  expect(nextMessageSound(reply.cursor, "a", [row(8)]).play).toBe(true);
  expect(nextMessageSound(reply.cursor, "b", [row(10)]).play).toBe(false);
  expect(
    nextMessageSound(reply.cursor, "a", [row(10, "assistant_message", "inherited")]).play,
  ).toBe(false);
});
