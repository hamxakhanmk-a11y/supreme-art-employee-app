import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { grns, purchaseOrders, suppliers } from "@/lib/schema";
import { guardWrite } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables, docNoLabel } from "@/lib/procurement";
import { waNumber } from "@/lib/invoiceReminder";

export const dynamic = "force-dynamic";

// POST /api/procurement/grns/[id]/invoice-reminder { phone? } — the WhatsApp button on an invoice-pending GRR
// was clicked: the blink is hidden until the next reminder day. A number typed because none was on file is
// kept (on the GRR, and on its PO / the Supplier Directory where they have none) so it isn't asked again.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await guardWrite("grn");
  if (guard instanceof NextResponse) return guard;
  await ensureProcurementTables();
  const id = parseInt((await ctx.params).id);
  if (isNaN(id)) return NextResponse.json({ error: "GRR not found" }, { status: 404 });
  const [g] = await db.select().from(grns).where(eq(grns.id, id));
  if (!g) return NextResponse.json({ error: "GRR not found" }, { status: 404 });
  if (g.invNo && g.invNo.trim()) return NextResponse.json({ error: "Its invoice is already in." }, { status: 400 });

  const b = await req.json().catch(() => ({}));
  const typed = String(b.phone ?? "").trim().slice(0, 30);
  if (typed && !waNumber(typed)) return NextResponse.json({ error: "That doesn't look like a phone number." }, { status: 400 });

  let saved = "";
  if (typed) {
    const [po] = g.poId != null ? await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, g.poId)) : [];
    if (po && !(po.supplierPhone || "").trim()) {
      await db.update(purchaseOrders).set({ supplierPhone: typed }).where(eq(purchaseOrders.id, po.id));
      saved = `, number ${typed} saved on PO #${docNoLabel(po.poNo, po.registered)}`;
    }
    const name = (po?.supplierName || "").trim();
    if (name) {
      await db.update(suppliers).set({ contact: typed })
        .where(sql`lower(trim(${suppliers.name})) = lower(${name}) AND coalesce(trim(${suppliers.contact}), '') = ''`);
    }
    if (!saved) saved = `, number ${typed} saved`;
  }
  await db.update(grns).set({ invoiceRemindedAt: new Date(), invoiceRemindedBy: guard.name, ...(typed ? { invoiceContactPhone: typed } : {}) })
    .where(eq(grns.id, g.id));
  await logActivity({ user: guard, action: "grn.invoice_reminder",
    summary: `sent a WhatsApp invoice reminder for GRR #${docNoLabel(g.grnNo, g.registered)}${g.poNo != null ? ` (PO #${docNoLabel(g.poNo, g.registered)})` : ""}${saved}` });
  return NextResponse.json({ ok: true });
}
