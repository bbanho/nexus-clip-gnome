# 0016 — Zipper Tape, Symmetrical Super+C/V/Ctrl+C, and RPN Combine-Back

Status: Accepted. Evolves ADR-0014 and ADR-0015 into a single pure Zipper model.

## Context

Maintaining separate LIFO stack, output FIFO, and RPN operator machines duplicates state transitions and breaks muscle memory when keys are asymmetric (`<Alt><Super>` or `Super+;`). Meanwhile, `Ctrl+C`/`Ctrl+V` must remain untouched for desktop apps, and inference must never silently overwrite the system clipboard (CP-02/CP-03).

## Decision

1. **Single Zipper Structure (`extension/lib/tape-core.js`):**
   - `Tape = { schemaVersion: 2, left: Slot[], cursor: Slot | null, right: Slot[], dir: 'fwd' | 'rev', maxSlots }`.
   - Each `Slot` holds `{ id, raw, enriched, status, prompt, op, parentIds, folded, ts }`.
2. **Symmetrical Ergonomics:**
   - `Super+C` (`tape-collect`): appends `raw` to the right end of the tape (never stealing `cursor` if the tape is non-empty) and enqueues background enrichment (`queued -> running -> ready`).
   - `Super+V` (`tape-deposit`): emits `cursor.enriched` to the system clipboard and advances 1 step in `dir` (`fwd` = queue→queue `a'b'`, `rev` = queue→stack `b'a'`). With 1 slot, behaves identically to a single-slot Hyprland flow. Never blocks or advances on `queued`/`running`.
   - `Super+Ctrl+C` (`tape-tuple`): emits the `(raw, enriched)` pair explicitly.
3. **Wave Flip & RPN Combine-Back (`extension/lib/chord.js`, `extension/lib/rpn-ops.js`):**
   - Double-tap `Super+V` (`<= 320ms`) flips `dir` (`fwd <-> rev`).
   - Double-tap `Super+C` (`<= 320ms`) opens the RPN combine-back picker (`prompt`, `diff`, `merge`, `schema`, `glossary`) over `[neighbor, cursor]`.
   - `combineWithNeighbor` preserves `parentIds: [a.id, b.id]`, `op`, and `folded` for O(1) `unfold` (undo, CP-06) and provenance (CP-19).
