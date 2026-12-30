/** A session owns its draft while the composer is unmounted. Never write it
 * to browser storage. A failed in-flight send cannot overwrite newer typing. */
export class RoomDraft {
  private state = { text: "", unconfirmed: [] as string[] };
  private listeners = new Set<() => void>();
  private generation = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;
  set = (text: string, unconfirmed = this.state.unconfirmed) => {
    this.state = { text, unconfirmed };
    for (const listener of this.listeners) listener();
  };
  edit(index: number) {
    const { text, unconfirmed } = this.state;
    if (!text && unconfirmed[index])
      this.set(
        unconfirmed[index],
        unconfirmed.filter((_, i) => i !== index),
      );
  }
  clear() {
    this.generation++;
    this.set("", []);
  }
  async send(submit: (text: string) => boolean | Promise<boolean>) {
    const { text } = this.state;
    if (!text) return;
    const generation = this.generation;
    this.set("");
    try {
      if (await submit(text)) return;
    } catch {
      // The author decides when to retry.
    }
    if (generation !== this.generation) return;
    if (!this.state.text) this.set(text);
    else this.set(this.state.text, [...this.state.unconfirmed, text]);
  }
}
