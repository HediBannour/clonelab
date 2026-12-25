import { createInterface } from "node:readline/promises";
import { styleText } from "node:util";
import { typed } from "./meta.ts";

type Style = Parameters<typeof styleText>[0];

/** With --json, stdout holds one JSON value and nothing else. */
export class Ui {
  readonly json: boolean;
  constructor(json: boolean) {
    this.json = json;
  }

  paint(style: Style, text: string): string {
    return this.json ? text : styleText(style, text, { stream: process.stdout });
  }

  line(text = ""): void {
    if (!this.json) process.stdout.write(`${typed(text)}\n`);
  }

  title(text: string): void {
    this.line(`\n${this.paint("bold", text)}`);
  }

  note(text: string): void {
    this.line(this.paint("dim", text));
  }

  result(value: unknown): void {
    if (this.json) process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
  }

  get canAsk(): boolean {
    return !this.json && process.stdin.isTTY && process.stdout.isTTY;
  }

  /** Enter means no: writing files or sending data needs a deliberate yes. */
  async confirm(question: string): Promise<boolean> {
    if (!this.canAsk) return false;
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return /^(?:y|yes|o|oui)$/i.test((await prompt.question(`\n${question} [y/N] `)).trim());
    } catch {
      return false;
    } finally {
      prompt.close();
    }
  }
}
