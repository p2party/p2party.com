export type GroupChatMessage = {
  id: number;
  sender: string;
  mine: boolean;
  text: string;
};

/** Messages belong to this open conversation. Appending keeps earlier entries in place. */
export class PrivateGroupChatHistory {
  readonly #messages: GroupChatMessage[] = [];

  append(message: Omit<GroupChatMessage, "id">): number {
    return this.#messages.push({ ...message, id: this.#messages.length + 1 });
  }

  window(start: number, end: number): readonly GroupChatMessage[] {
    return this.#messages.slice(start, end);
  }
}
