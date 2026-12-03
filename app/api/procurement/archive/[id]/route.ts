import { NextResponse } from "next/server";
import { guardWrite, getSession } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { ensureProcurementTables } from "@/lib/procurement";
import type { ModuleKey } from "@/lib/permissions";
import { getArchived, restoreArchived, purgeArchived, archiveLabel } from "@/lib/procurementArchive";

export const dynamic = "force-dynamic";

// POST: put an archived document back on its list — whoever may delete that kind of document may undo it.
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const a = await getArchived(parseInt(id));
  if (!a) return NextResponse.json({ error: "It's no longer in the Archive." }, { status: 404 });
  const guard = await guardWrite(`${a.kind}.delete` as ModuleKey);
  if (guard instanceof NextResponse) return guard;
  const r = await restoreArchived(a);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 409 });
  await logActivity({ user: guard, action: `${a.kind}.restore`, summary: `restored ${r.label} from the Archive${r.note ? ` (${r.note})` : ""}` });
  return NextResponse.json({ ok: true });
}

// DELETE: delete an archived document for good — the Super Admin only.
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (user.role !== "superadmin") return NextResponse.json({ error: "Only the Super Admin can delete from the Archive." }, { status: 403 });
  await ensureProcurementTables();
  const { id } = await ctx.params;
  const a = await getArchived(parseInt(id));
  if (!a) return NextResponse.json({ error: "It's no longer in the Archive." }, { status: 404 });
  await purgeArchived(a.id);
  const n = a.children.length;
  await logActivity({ user, action: `${a.kind}.purge`,
    summary: `deleted ${archiveLabel(a.kind, a.data)} from the Archive for good${n ? `, with its ${n === 1 ? "GRR" : `${n} GRRs`}` : ""}` });
  return NextResponse.json({ ok: true });
}
