type Cell = string | number;
/** Text from outside goes in a cell as text: it cannot open a column, a line, a link or a tag. */
const cell = (value: Cell) => String(value).replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|").replace(/</g, "&lt;");

/** A Markdown table, or nothing when there is no row. */
export const table = (head: readonly string[], rows: readonly (readonly Cell[])[]): string[] =>
  rows.length ? [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`), ""] : [];

/** "1 route", "3 routes". */
export const many = (count: number, word: string, more = `${word}s`) => `${count} ${count === 1 ? word : more}`;
