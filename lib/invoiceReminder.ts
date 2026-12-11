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

/** Whole days from one YYYY-MM-DD date to another. */
export const daysBetween = (from: string, to: string) => dayNo(to) - dayNo(from);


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

/**
 * The ready-to-send message about a GRR whose invoice hasn't come, written like a formal letter (WhatsApp
 * keeps the line breaks; *…* is bold there). It goes to the supplier, so no internal numbers (GRR #): only
 * the PO, and it is always signed by the procurement head, whoever clicks.
 */
export const INVOICE_SIGNATORY = "Eng. Amir Shahzad";
export function invoiceMessage(p: { person?: string | null; items: string[]; poNo?: string | null; date: string; days?: number | null }): string {
  const items = p.items.map(s => s.trim()).filter(Boolean);
  const days = p.days != null && p.days > 0 ? p.days : null;
  return [
    `*Subject: Pending invoice${p.poNo ? ` — PO #${p.poNo}` : ""}*`,
    "",
    `Dear ${p.person?.trim() || "Sir/Madam"},`,
    "",
    "Assalam-o-Alaikum.",
    "",
    `This is with reference to ${p.poNo ? `our Purchase Order #${p.poNo}` : "our recent order"}. We received the following material on ${p.date}:`,
    "",
    ...(items.length ? items.map((it, i) => `${i + 1}. ${it}`) : ["• the goods as per the order"]),
    "",
    days ? `It has now been *${days} day${days === 1 ? "" : "s"}* since the delivery, and the invoice for this supply has not yet reached us.`
      : "The invoice for this supply has not yet reached us.",
    "",
    "We kindly request you to send the invoice at your earliest convenience, so that we may complete our records and proceed with the payment process.",
    "",
    "Thank you for your cooperation.",
    "",
    "Regards,",
    INVOICE_SIGNATORY,
    "Procurement Department",
    "Supreme Art",
  ].join("\n");
}

export const waLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
