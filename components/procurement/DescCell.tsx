// The Description column on the Demand, PO and GRR lists: the document's item names, wrapping inside a fixed
// width and held to three lines (the full list on hover), so the table still fits the screen.
export default function DescCell({ names }: { names: string[] }) {
  const list = names.map(n => n.trim()).filter(Boolean);
  if (!list.length) return <td style={{ color: "var(--text3)" }}>—</td>;
  const text = list.join(", ");
  return (
    <td title={list.join("\n")} style={{ whiteSpace: "normal", minWidth: 170, maxWidth: 280 }}>
      <div style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", fontSize: 12.5, lineHeight: 1.35, wordBreak: "break-word" }}>{text}</div>
    </td>
  );
}
