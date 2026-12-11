# GRR invoice WhatsApp reminder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a blinking WhatsApp button on invoice-pending GRRs on day 3, 6, 8, 10 and daily after, opening a ready chat to the supplier's concerned person.

**Architecture:** pure schedule + phone helpers in `lib/invoiceReminder.ts`; three new `grns` columns; one POST route that records the click (and saves a typed number); the GRR page computes blink state server-side with the Karachi date and the client opens `wa.me` synchronously inside the click.

**Tech Stack:** Next.js 16 app router, drizzle + Neon, PGlite harness in scratchpad for tests.

**Spec:** `docs/superpowers/specs/2026-12-04-grr-invoice-whatsapp-reminder-design.md`

## Global Constraints
- Due days counted from the GRR date: 3, 6, 8, 10, then every day (11, 12, …) until Inv No is entered.
- No email sign. No API keys. Link form: `https://wa.me/<digits>?text=<encoded>`.
- Only users with `grn` edit see the button. Each click is logged (`grn.invoice_reminder`).

## Review Focus
- Invoice entered → no button at all, whatever the history.
- Clicked on day 4 for the day-3 reminder → hidden on day 5, back on day 6.
- GRR older than the feature (day 40, never clicked) → blinks today; one click hides it until tomorrow.
- Contact text like "Ali 0300-1234567" or "+92 300 1234567" → 923001234567; nonsense → prompt for a number.
- Popup blockers: `window.open` must run in the click handler before any `await`.

---

### Task 1: Schedule + phone helpers

**Files:** Create `lib/invoiceReminder.ts`; test `scratchpad/aptest/remind.ts`.

**Interfaces — Produces:**
- `lastDueDay(daysSinceGrr: number): number | null` — largest due day ≤ n (3,6,8,10,11,12…), null if n < 3.
- `reminderDue(grnDate: string, today: string, remindedOn: string | null, hasInvoice: boolean): boolean` — dates `YYYY-MM-DD`; true when not invoiced, a due day has been reached, and `remindedOn` is before `grnDate + lastDueDay`.
- `waNumber(raw: string | null | undefined): string | null` — first phone-like run of digits; `03xxxxxxxxx` → `923xxxxxxxxx`, `92…` kept, `3xxxxxxxxx` (10) → `92…`; other lengths 10–15 kept; else null.
- `invoiceMessage(p: { person?: string | null; user: string; items: string[]; poNo?: string | null; grnNo: string; date: string }): string` — the spec's wording.

- [ ] Test asserts: `lastDueDay(2)=null, (3)=3, (5)=3, (7)=6, (9)=8, (10)=10, (11)=11, (40)=40`; `reminderDue("2026-12-01","2026-12-04",null,false)=true`; with remindedOn `"2026-12-04"` → false on `-12-05`, true on `-12-07`; hasInvoice → false; `waNumber("Ali 0300-1234567")="923001234567"`, `("+92 300 1234567")="923001234567"`, `("abc")=null`.
- [ ] Implement, run `node build2.js remind.ts && node remind.out.js` → all pass.

### Task 2: Columns + route

**Files:** Modify `lib/schema.ts` (grns), `lib/procurement.ts` (ALTERs near line 713); create `app/api/procurement/grns/[id]/invoice-reminder/route.ts`.

- Columns: `invoice_reminded_at timestamp`, `invoice_reminded_by varchar(120)`, `invoice_contact_phone varchar(30)`.
- `POST { phone? }`, `guardWrite("grn")`: 404 if missing; 400 if Inv No already in. If `phone` given and `waNumber(phone)` is null → 400 "That doesn't look like a phone number". Saves the typed number on the GRR, on its PO's `supplier_phone` if empty, on the Directory supplier (name match, trimmed, case-insensitive) if `contact` empty. Sets reminded_at/by; logs `grn.invoice_reminder`.
- [ ] tsc clean.

### Task 3: GRR page + list UI

**Files:** Modify `app/procurement/grn/page.tsx`, `GrnClient.tsx`, `app/globals.css`.

- Page adds per row: `waPhone` (PO Contact # → Directory contact → GRR's saved number, first that `waNumber` accepts), `waPerson`, `remindDue` (via `reminderDue` with `karachiNow().date`), and passes `today`.
- Client: in the Inv No cell, when `!hasInv && canEdit`, a green WhatsApp button — `.wa-blink` when `remindDue`, plain otherwise (so they can still message any time). Click: number = `waPhone` or `prompt("Concerned person's WhatsApp number …")`; reject/cancel → stop; `window.open(wa.me url)`; then POST and `router.refresh()`.
- Pending tab label adds `· N to chase` when N > 0.
- [ ] tsc + eslint clean; Playwright check on a local seeded row: blinking button shows, click opens a `wa.me` URL with the message, blink gone after refresh.
- [ ] Commit, push to hamza.
