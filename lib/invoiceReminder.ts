// GRR invoice reminder: a GRR whose supplier invoice isn't in yet gets a blinking WhatsApp button on day
// 3, 6, 8 and 10 after its date, then every day, until the Inv No is entered. Clicking the button opens a
// ready WhatsApp chat (wa.me click-to-chat — no API, no keys) and hides the blink until the next due day.

/** The latest reminder day reached `n` days after the GRR: 3, 6, 8, 10, then every day. Null before day 3. */
export function lastDueDay(n: number): number | null {
  if (n < 3) return null;
  if (n >= 10) return Math.floor(n);
  if (n >= 8) return 8;
  if (n >= 6) return 6;
  return 3;
}

const dayNo = (d: string) => Math.floor(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);

/** Should the WhatsApp button blink today? Dates are YYYY-MM-DD (Karachi). */
export function reminderDue(grnDate: string, today: string, remindedOn: string | null, hasInvoice: boolean): boolean {
  if (hasInvoice || !grnDate || !today) return false;
  const due = lastDueDay(dayNo(today) - dayNo(grnDate));
  if (due == null) return false;
  return !remindedOn || dayNo(remindedOn) < dayNo(grnDate) + due;
}

/** A number WhatsApp can open, from whatever was typed ("Ali 0300-1234567", "+92 300 1234567"). Null if none. */
export function waNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  for (const m of String(raw).match(/\+?\d[\d\s\-()]{7,}\d/g) ?? []) {
    const d = m.replace(/\D/g, "");
    if (/^03\d{9}$/.test(d)) return `92${d.slice(1)}`;
    if (/^3\d{9}$/.test(d)) return `92${d}`;
    if (/^0092\d{10}$/.test(d)) return d.slice(2);
    if (/^92\d{10}$/.test(d)) return d;
    if (d.length >= 10 && d.length <= 15 && !d.startsWith("0")) return d;
  }
  return null;
}

/** The ready-to-send message about a GRR whose invoice hasn't come. */
export function invoiceMessage(p: { person?: string | null; user: string; items: string[]; poNo?: string | null; grnNo: string; date: string }): string {
  const items = p.items.map(s => s.trim()).filter(Boolean);
  const what = items.length ? items.join(", ") : "the goods";
  return `Assalam-o-Alaikum${p.person?.trim() ? ` ${p.person.trim()}` : ""}, this is ${p.user} from Supreme Art. `
    + `We received ${what}${p.poNo ? ` against our PO #${p.poNo}` : ""} on ${p.date} (GRR #${p.grnNo}), `
    + `but the invoice hasn't reached us yet. Kindly send it at the earliest. Thank you.`;
}

export const waLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
