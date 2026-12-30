import type { Edit, Selection } from "./markdown-input";

function readCells({ value, start, end }: Selection) {
  return value
    .slice(start, end)
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => line.split("\t"));
}

export function tableSize(selection: Selection) {
  if (selection.start === selection.end) return { columns: 3, rows: 2 };
  const cells = readCells(selection);
  return {
    columns: cells.reduce((max, row) => Math.max(max, row.length), 1),
    rows: Math.max(1, cells.length - 1),
  };
}

export function makeTable({
  value,
  start,
  end,
  columns,
  rows,
}: Selection & { columns: number; rows: number }): Edit | null {
  const selection = value.slice(start, end);
  if (
    !Number.isInteger(columns) ||
    columns < 1 ||
    columns > 20 ||
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > 100
  )
    return null;
  const cells = readCells({ value, start, end });
  if (cells.length > rows + 1 || cells.some((row) => row.length > columns)) return null;
  const width = columns;
  const height = rows + 1;
  const lines = Array.from({ length: height }, (_, row) => {
    const data = Array.from({ length: width }, (_, column) => {
      const cell = cells[row]?.[column];
      return (
        cell?.trim().replaceAll("\\", "\\\\").replaceAll("|", "\\|") ||
        (row === 0 ? `見出し${column + 1}` : "")
      );
    });
    return `| ${data.join(" | ")} |`;
  });
  lines.splice(1, 0, `| ${Array(width).fill("---").join(" | ")} |`);
  const lead =
    start === 0 || value.slice(0, start).endsWith("\n\n")
      ? ""
      : value[start - 1] === "\n"
        ? "\n"
        : "\n\n";
  const tail =
    end === value.length
      ? "\n"
      : value.startsWith("\n\n", end)
        ? ""
        : value[end] === "\n"
          ? "\n"
          : "\n\n";
  const text = lead + lines.join("\n") + tail;
  const pos = start + lead.length + 2;
  return {
    from: start,
    to: end,
    text,
    selectStart: selection ? start + text.length : pos,
    selectEnd: selection ? start + text.length : pos + "見出し1".length,
  };
}
