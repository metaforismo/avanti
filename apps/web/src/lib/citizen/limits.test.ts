import { describe, expect, it } from "vitest";
import { CitizenContact, ConversationRequest, IntakeTurn } from "@avanti/contracts";
import { CONTACT_MAX, CONVERSATION_TEXT_MAX, nearLimit, TURN_TEXT_MAX } from "./limits";

describe("citizen field limits follow the contract", () => {
  it("a text turn", () => {
    const text = IntakeTurn.options.find((option) => option.shape.type.value === "text");
    expect(text && "text" in text.shape ? text.shape.text.maxLength : null).toBe(TURN_TEXT_MAX);
  });
  it("a chat message", () => {
    expect(ConversationRequest.shape.text.maxLength).toBe(CONVERSATION_TEXT_MAX);
  });
  it("the contact", () => {
    for (const [name, max] of Object.entries(CONTACT_MAX)) {
      const schema = CitizenContact.shape[name as keyof typeof CONTACT_MAX];
      const value = name === "email" ? `${"a".repeat(max - 9)}@caf.test` : "a".repeat(max);
      expect(schema.safeParse(value).success, name).toBe(true);
      const longer = name === "email" ? `a${value}` : `${value}a`;
      expect(schema.safeParse(longer).success, name).toBe(false);
    }
  });
  it("the counter appears near the end, not from the first word", () => {
    expect(nearLimit(1599, 2000)).toBe(false);
    expect(nearLimit(1600, 2000)).toBe(true);
  });
});
