/*
 * Lengths the server accepts, mirrored here so the citizen's bundle does not ship zod. The
 * source is the contract in @avanti/contracts; limits.test.ts fails as soon as they differ.
 */

/** A text turn: the story on the first step, a written answer (`IntakeTurn`). */
export const TURN_TEXT_MAX = 2000;

/** A message in the interview chat (`ConversationRequest`). */
export const CONVERSATION_TEXT_MAX = 1000;

/** The contact on the review step (`CitizenContact`). */
export const CONTACT_MAX = { firstName: 80, lastName: 80, phone: 30, email: 200 } as const;

/** From here on the field shows how many characters are left. */
export const nearLimit = (length: number, max: number) => length >= Math.floor(max * 0.8);
