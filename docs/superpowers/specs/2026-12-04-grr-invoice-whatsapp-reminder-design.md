# GRR invoice reminder — WhatsApp (short design)

**Why:** once goods are in on a GRR, the supplier's invoice often lags. Procurement should be nudged to chase
it, on a set rhythm, and chasing should take one click.

**What (agreed with the owner, 2026-12-04):**
- A GRR with no Inv No is "invoice pending". Counting from the GRR date, a reminder falls due on day
  **3, 6, 8, 10**, then **every day** until the Inv No is entered.
- On a due day a **blinking green WhatsApp button** shows in the row's Inv No cell, next to "Pending". No email sign.
- Clicking it opens WhatsApp (`wa.me` click-to-chat — no API, no keys, nothing in Vercel) to the supplier's
  concerned person, with a ready message about that GRR; the person presses Send. The click hides the blink
  until the next due day.
- If no contact number is known, clicking first **asks for the concerned person's number**, then opens WhatsApp.

**Non-goals:** sending automatically (needs the paid WhatsApp Business API); an email reminder.

**Approaches:** (1) `wa.me` link — free, no setup, a person presses Send. **Picked.** (2) WhatsApp Business /
Twilio API — sends by itself, but needs Meta approval, keys and per-message cost. Ruled out by the owner
("without any hurdles or new keys").

**My calls (correct if wrong):**
- Number looked up: the PO's Contact # → the Supplier Directory's contact for that supplier → a number saved on the GRR.
  A number typed at the prompt is saved to the PO (if its Contact # is empty), to the Directory supplier
  (if its contact is empty), and on the GRR, so it isn't asked again.
- Pakistani numbers are converted for WhatsApp (0300… → 92300…).
- Who clicked and when is kept on the GRR (everyone sees the same state) and in the Activity Log.
- Only people who can edit GRRs see the button. The "Invoice pending" tab shows "· N to chase".
- Message: "Assalam-o-Alaikum {person}, this is {user} from Supreme Art. We received {items} against our PO
  #{PO} on {date} (GRR #{GRR}), but the invoice hasn't reached us yet. Kindly send it at the earliest. Thank you."
