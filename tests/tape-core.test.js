import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    TAPE_SCHEMA_VERSION,
    appendSlot,
    combineWithNeighbor,
    consumeCursor,
    emptyTape,
    flipDir,
    markSlotError,
    markSlotRunning,
    migrateStackToTape,
    moveCursor,
    normalizeLoadedTape,
    setSlotResult,
    unfold,
    visibleWindow,
} from '../extension/lib/tape-core.js';

test('emptyTape and normalizeLoadedTape tolerate invalid/corrupt input (CP-07)', () => {
    const empty = emptyTape();
    assert.equal(empty.schemaVersion, TAPE_SCHEMA_VERSION);
    assert.equal(empty.cursor, null);
    assert.deepEqual(empty.left, []);
    assert.deepEqual(empty.right, []);
    assert.equal(empty.dir, 'fwd');

    assert.deepEqual(normalizeLoadedTape(null), empty);
    assert.deepEqual(normalizeLoadedTape({ schemaVersion: 99, left: [] }), empty);
    assert.deepEqual(normalizeLoadedTape({ schemaVersion: 2, cursor: { raw: '' } }), empty);

    const trimmed = normalizeLoadedTape({
        schemaVersion: 2,
        left: [
            { id: 's1', raw: 'a' },
            { id: 's2', raw: 'b' },
        ],
        cursor: { id: 's3', raw: 'c' },
        right: [{ id: 's4', raw: 'd' }],
        dir: 'rev',
        maxSlots: 3,
    });
    assert.equal(trimmed.dir, 'rev');
    assert.equal(trimmed.left.length + (trimmed.cursor ? 1 : 0) + trimmed.right.length, 3);
});

test('appendSlot positions cursor on empty tape and appends to right without stealing cursor', () => {
    let { tape, slot: s1 } = appendSlot(emptyTape(), 'alpha');
    assert.equal(tape.cursor.id, s1.id);
    assert.equal(tape.cursor.raw, 'alpha');
    assert.equal(tape.cursor.status, 'queued');

    ({ tape } = appendSlot(tape, 'beta'));
    ({ tape } = appendSlot(tape, 'gamma'));
    assert.equal(tape.cursor.id, s1.id);
    assert.deepEqual(tape.right.map(s => s.raw), ['beta', 'gamma']);

    // Move cursor to middle ('beta') and append 'delta' -> cursor stays on 'beta'
    tape = moveCursor(tape, 1);
    assert.equal(tape.cursor.raw, 'beta');
    ({ tape } = appendSlot(tape, 'delta'));
    assert.equal(tape.cursor.raw, 'beta');
    assert.deepEqual(tape.right.map(s => s.raw), ['gamma', 'delta']);
});

test('markSlotRunning, setSlotResult, and markSlotError update slot anywhere while preserving raw (B-05)', () => {
    let { tape, slot: s1 } = appendSlot(emptyTape(), 'a');
    let s2;
    ({ tape, slot: s2 } = appendSlot(tape, 'b'));

    tape = markSlotRunning(tape, s1.id);
    assert.equal(tape.cursor.status, 'running');

    tape = setSlotResult(tape, s1.id, 'A_ENRICHED', { prompt: 'fix' });
    assert.equal(tape.cursor.raw, 'a');
    assert.equal(tape.cursor.enriched, 'A_ENRICHED');
    assert.equal(tape.cursor.status, 'ready');
    assert.equal(tape.cursor.prompt, 'fix');

    tape = markSlotError(tape, s2.id, 'timeout');
    assert.equal(tape.right[0].status, 'error');
    assert.equal(tape.right[0].raw, 'b');
    assert.equal(tape.right[0].error, 'timeout');
});

test('consumeCursor supports 1-slot Hyprland mode, fwd queue->queue, and rev queue->stack', () => {
    // 1-slot: emits enriched and keeps cursor
    let { tape, slot: s1 } = appendSlot(emptyTape(), 'a');
    tape = setSlotResult(tape, s1.id, "a'");
    let res = consumeCursor(tape);
    assert.equal(res.ready, true);
    assert.equal(res.text, "a'");
    assert.equal(res.advanced, false);
    assert.equal(res.tape.cursor.id, s1.id);

    // 3-slot fwd: a', b', c'
    let s2, s3;
    ({ tape, slot: s2 } = appendSlot(tape, 'b'));
    ({ tape, slot: s3 } = appendSlot(tape, 'c'));
    tape = setSlotResult(tape, s2.id, "b'");
    tape = setSlotResult(tape, s3.id, "c'");

    res = consumeCursor(tape);
    assert.equal(res.text, "a'");
    assert.equal(res.advanced, true);
    res = consumeCursor(res.tape);
    assert.equal(res.text, "b'");
    assert.equal(res.advanced, true);
    res = consumeCursor(res.tape);
    assert.equal(res.text, "c'");
    assert.equal(res.advanced, false);

    // Flip to rev: c', b', a'
    tape = flipDir(res.tape);
    assert.equal(tape.dir, 'rev');
    res = consumeCursor(tape);
    assert.equal(res.text, "c'");
    assert.equal(res.advanced, true);
    res = consumeCursor(res.tape);
    assert.equal(res.text, "b'");
    assert.equal(res.advanced, true);
    res = consumeCursor(res.tape);
    assert.equal(res.text, "a'");
    assert.equal(res.advanced, false);
});

test('consumeCursor never blocks or advances on queued/running, supports allowRawFallback and tuple mode', () => {
    let { tape, slot: s1 } = appendSlot(emptyTape(), 'raw-a');
    ({ tape } = appendSlot(tape, 'raw-b'));

    const pending = consumeCursor(tape);
    assert.equal(pending.ready, false);
    assert.equal(pending.text, null);
    assert.equal(pending.advanced, false);
    assert.equal(pending.tape.cursor.id, s1.id);

    const fallback = consumeCursor(tape, { allowRawFallback: true });
    assert.equal(fallback.ready, true);
    assert.equal(fallback.text, 'raw-a');

    tape = setSlotResult(tape, s1.id, 'enriched-a');
    const tuple = consumeCursor(tape, { mode: 'tuple' });
    assert.equal(tuple.ready, true);
    assert.equal(tuple.text, 'raw-a\n---\nenriched-a');
});

test('consumeCursor recovers from error slots with allowRawFallback and advances cursor', () => {
    let { tape, slot: s1 } = appendSlot(emptyTape(), 'raw-a');
    let s2;
    ({ tape, slot: s2 } = appendSlot(tape, 'raw-b'));
    tape = markSlotError(tape, s1.id, '503 unavailable');
    tape = setSlotResult(tape, s2.id, 'enriched-b');

    const blocked = consumeCursor(tape);
    assert.equal(blocked.ready, false);
    assert.equal(blocked.slot.status, 'error');

    const recovered = consumeCursor(tape, { allowRawFallback: true });
    assert.equal(recovered.ready, true);
    assert.equal(recovered.text, 'raw-a');
    assert.equal(recovered.advanced, true);
    assert.equal(recovered.tape.cursor.id, s2.id);
});

test('moveCursor slides within bounds without losing slots', () => {
    let { tape } = appendSlot(emptyTape(), 'a');
    ({ tape } = appendSlot(tape, 'b'));
    ({ tape } = appendSlot(tape, 'c'));

    tape = moveCursor(tape, -5);
    assert.equal(tape.cursor.raw, 'a');
    tape = moveCursor(tape, 1);
    assert.equal(tape.cursor.raw, 'b');
    tape = moveCursor(tape, 10);
    assert.equal(tape.cursor.raw, 'c');
    assert.equal(tape.left.length + 1 + tape.right.length, 3);
});

test('combineWithNeighbor and unfold are O(1) reversible with parentIds (CP-06, CP-19)', () => {
    let { tape, slot: s1 } = appendSlot(emptyTape(), 'a');
    let s2;
    ({ tape, slot: s2 } = appendSlot(tape, 'b'));
    tape = setSlotResult(tape, s1.id, "a'");
    tape = setSlotResult(tape, s2.id, "b'");
    tape = moveCursor(tape, 1);

    const combined = combineWithNeighbor(tape, 'diff', { keepPair: false });
    assert.equal(combined.ok, true);
    assert.equal(combined.tape.left.length, 0);
    assert.equal(combined.tape.cursor.op, 'diff');
    assert.deepEqual(combined.tape.cursor.parentIds, [s1.id, s2.id]);
    assert.equal(combined.tape.cursor.folded.length, 2);

    const unfolded = unfold(combined.tape);
    assert.equal(unfolded.ok, true);
    assert.equal(unfolded.tape.left.length, 1);
    assert.equal(unfolded.tape.left[0].id, s1.id);
    assert.equal(unfolded.tape.cursor.id, s2.id);

    // keepPair: true preserves left neighbor and folds only cursor
    const kept = combineWithNeighbor(tape, 'prompt', { keepPair: true });
    assert.equal(kept.ok, true);
    assert.equal(kept.tape.left.length, 1);
    assert.equal(kept.tape.left[0].id, s1.id);
    assert.equal(kept.tape.cursor.folded.length, 1);
    assert.deepEqual(kept.tape.cursor.parentIds, [s1.id, s2.id]);

    const unfoldedKept = unfold(kept.tape);
    assert.equal(unfoldedKept.ok, true);
    assert.equal(unfoldedKept.tape.left[0].id, s1.id);
    assert.equal(unfoldedKept.tape.cursor.id, s2.id);
});

test('visibleWindow formats empty, fwd, rev, and operator indicator', () => {
    assert.equal(visibleWindow(emptyTape()).text, '');

    let { tape, slot: s1 } = appendSlot(emptyTape(), 'alpha');
    let s2;
    ({ tape, slot: s2 } = appendSlot(tape, 'beta'));
    ({ tape } = appendSlot(tape, 'gamma'));
    tape = setSlotResult(tape, s1.id, 'alfa');
    tape = setSlotResult(tape, s2.id, 'beta-ok');
    tape = moveCursor(tape, 1);

    const fwd = visibleWindow(tape);
    assert.match(fwd.text, /alfa · \[▶ beta-ok\] · gamma·/);

    const rev = visibleWindow(flipDir(tape));
    assert.match(rev.text, /alfa · \[◀ beta-ok\] · gamma·/);

    const comb = combineWithNeighbor(tape, 'diff', { keepPair: true });
    const withOp = visibleWindow(comb.tape);
    assert.match(withOp.text, /◀\[op:diff\]─/);
});

test('migrateStackToTape converts stack v1 newest-first into Tape v2', () => {
    const tape = migrateStackToTape({
        schemaVersion: 1,
        items: [
            { id: 'r2', text: "b'", kind: 'result', parentId: 'i1', ts: 20 },
            { id: 'i1', text: 'a', kind: 'input', ts: 10 },
        ],
    });
    assert.equal(tape.schemaVersion, 2);
    assert.equal(tape.cursor.raw, 'a');
    assert.equal(tape.right[0].enriched, "b'");
    assert.equal(tape.right[0].status, 'ready');
});
