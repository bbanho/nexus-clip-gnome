// PURE Zipper tape model — Tape = { schemaVersion: 2, left, cursor, right, dir, maxSlots }.
//
// No gi:// imports and no I/O: exercised by `node --test`.

export const TAPE_SCHEMA_VERSION = 2;
export const DEFAULT_MAX_SLOTS = 128;

const VALID_STATUSES = new Set(['queued', 'running', 'ready', 'error']);

export function emptyTape({ maxSlots = DEFAULT_MAX_SLOTS } = {}) {
    return {
        schemaVersion: TAPE_SCHEMA_VERSION,
        left: [],
        cursor: null,
        right: [],
        dir: 'fwd',
        maxSlots,
    };
}

function makeSlotId(prefix = 'slot') {
    return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
}

function nonEmpty(value) {
    return typeof value === 'string' && value.trim() ? value : null;
}

function normalizeSlot(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return null;
    const id = nonEmpty(raw.id)?.trim();
    const rawText = nonEmpty(raw.raw);
    if (!id || !rawText)
        return null;

    const status = VALID_STATUSES.has(raw.status)
        ? raw.status
        : (nonEmpty(raw.enriched) ? 'ready' : 'queued');

    const slot = {
        id,
        raw: rawText,
        enriched: typeof raw.enriched === 'string' && raw.enriched.length > 0
            ? raw.enriched
            : null,
        status,
        ts: Number.isFinite(raw.ts) ? raw.ts : 0,
    };
    if (nonEmpty(raw.prompt))
        slot.prompt = raw.prompt;
    if (nonEmpty(raw.op))
        slot.op = raw.op;
    if (nonEmpty(raw.error))
        slot.error = raw.error;
    if (Array.isArray(raw.parentIds) && raw.parentIds.length > 0)
        slot.parentIds = raw.parentIds.filter(p => typeof p === 'string' && p.length > 0);
    if (Array.isArray(raw.folded) && raw.folded.length > 0) {
        const folded = raw.folded.map(normalizeSlot).filter(Boolean);
        if (folded.length > 0)
            slot.folded = folded;
    }
    return slot;
}

function clampTape(tape) {
    const maxSlots = Number.isFinite(tape.maxSlots) && tape.maxSlots > 0
        ? Math.floor(tape.maxSlots)
        : DEFAULT_MAX_SLOTS;
    const left = [...tape.left];
    let cursor = tape.cursor;
    const right = [...tape.right];

    let total = left.length + (cursor ? 1 : 0) + right.length;
    while (total > maxSlots) {
        if (left.length > 0)
            left.shift();
        else if (right.length > 0)
            right.pop();
        else if (cursor)
            cursor = null;
        total = left.length + (cursor ? 1 : 0) + right.length;
    }

    return {
        schemaVersion: TAPE_SCHEMA_VERSION,
        left,
        cursor,
        right,
        dir: tape.dir === 'rev' ? 'rev' : 'fwd',
        maxSlots,
    };
}

export function normalizeLoadedTape(data) {
    if (!data || data.schemaVersion !== TAPE_SCHEMA_VERSION)
        return emptyTape();

    const left = Array.isArray(data.left) ? data.left.map(normalizeSlot).filter(Boolean) : [];
    let cursor = normalizeSlot(data.cursor);
    const right = Array.isArray(data.right) ? data.right.map(normalizeSlot).filter(Boolean) : [];

    if (!cursor && right.length > 0)
        cursor = right.shift();
    else if (!cursor && left.length > 0)
        cursor = left.pop();

    const maxSlots = Number.isFinite(data.maxSlots) && data.maxSlots > 0
        ? Math.floor(data.maxSlots)
        : DEFAULT_MAX_SLOTS;

    return clampTape({
        schemaVersion: TAPE_SCHEMA_VERSION,
        left,
        cursor,
        right,
        dir: data.dir === 'rev' ? 'rev' : 'fwd',
        maxSlots,
    });
}

export function serializeTape(tape) {
    const norm = normalizeLoadedTape(tape);
    return {
        schemaVersion: TAPE_SCHEMA_VERSION,
        left: norm.left,
        cursor: norm.cursor,
        right: norm.right,
        dir: norm.dir,
        maxSlots: norm.maxSlots,
    };
}

export function appendSlot(tape, rawText, { prompt = '' } = {}) {
    const norm = normalizeLoadedTape(tape);
    const trimmed = String(rawText ?? '').trim();
    if (!trimmed)
        return { tape: norm, slot: null };

    const slot = {
        id: makeSlotId('slot'),
        raw: trimmed,
        enriched: null,
        status: 'queued',
        ts: Date.now(),
        ...(nonEmpty(prompt) ? { prompt: String(prompt) } : {}),
    };

    if (!norm.cursor) {
        return {
            tape: clampTape({ ...norm, cursor: slot }),
            slot,
        };
    }

    return {
        tape: clampTape({ ...norm, right: [...norm.right, slot] }),
        slot,
    };
}

function mapSlotById(tape, id, updater) {
    const norm = normalizeLoadedTape(tape);
    const apply = s => (s && s.id === id ? updater({ ...s }) : s);
    return {
        ...norm,
        left: norm.left.map(apply),
        cursor: apply(norm.cursor),
        right: norm.right.map(apply),
    };
}

export function markSlotRunning(tape, id) {
    return mapSlotById(tape, id, slot => ({ ...slot, status: 'running' }));
}

export function setSlotResult(tape, id, enriched, meta = {}) {
    return mapSlotById(tape, id, slot => ({
        ...slot,
        enriched: String(enriched ?? ''),
        status: 'ready',
        ...(nonEmpty(meta.prompt) ? { prompt: String(meta.prompt) } : {}),
    }));
}

export function markSlotError(tape, id, error) {
    return mapSlotById(tape, id, slot => ({
        ...slot,
        status: 'error',
        error: String(error ?? 'erro'),
    }));
}

export function moveCursor(tape, delta = 0) {
    const norm = normalizeLoadedTape(tape);
    if (!norm.cursor || !Number.isFinite(delta) || delta === 0)
        return norm;

    const left = [...norm.left];
    let cursor = norm.cursor;
    const right = [...norm.right];
    let steps = Math.trunc(delta);

    while (steps > 0 && right.length > 0) {
        left.push(cursor);
        cursor = right.shift();
        steps--;
    }
    while (steps < 0 && left.length > 0) {
        right.unshift(cursor);
        cursor = left.pop();
        steps++;
    }

    return { ...norm, left, cursor, right };
}

export function flipDir(tape) {
    const norm = normalizeLoadedTape(tape);
    return { ...norm, dir: norm.dir === 'fwd' ? 'rev' : 'fwd' };
}

export function consumeCursor(tape, { mode = 'enriched', allowRawFallback = false } = {}) {
    const norm = normalizeLoadedTape(tape);
    const cur = norm.cursor;
    if (!cur)
        return { tape: norm, text: null, ready: false, advanced: false, slot: null };

    const isReady = cur.status === 'ready' && typeof cur.enriched === 'string' && cur.enriched.length > 0;
    if (!isReady && !allowRawFallback)
        return { tape: norm, text: null, ready: false, advanced: false, slot: cur };

    let text;
    if (mode === 'tuple') {
        const rightPart = isReady ? cur.enriched : cur.raw;
        text = `${cur.raw}\n---\n${rightPart}`;
    } else {
        text = isReady ? cur.enriched : cur.raw;
    }

    const step = norm.dir === 'rev' ? -1 : 1;
    const canAdvance = step > 0 ? norm.right.length > 0 : norm.left.length > 0;
    const nextTape = canAdvance ? moveCursor(norm, step) : norm;

    return {
        tape: nextTape,
        text,
        ready: true,
        advanced: canAdvance,
        slot: cur,
    };
}

export function combineWithNeighbor(tape, op, { keepPair = false } = {}) {
    const norm = normalizeLoadedTape(tape);
    if (!norm.cursor || norm.left.length === 0)
        return { ok: false, tape: norm, slot: null, leftSlot: null, cursorSlot: norm.cursor };

    const left = [...norm.left];
    const leftSlot = keepPair ? left[left.length - 1] : left.pop();
    const cursorSlot = norm.cursor;

    const combinedSlot = {
        id: makeSlotId('rpn'),
        raw: cursorSlot.raw,
        enriched: null,
        status: 'queued',
        op: String(op || 'merge'),
        parentIds: [leftSlot.id, cursorSlot.id],
        folded: keepPair ? [cursorSlot] : [leftSlot, cursorSlot],
        ts: Date.now(),
    };

    return {
        ok: true,
        tape: clampTape({ ...norm, left, cursor: combinedSlot }),
        slot: combinedSlot,
        leftSlot,
        cursorSlot,
    };
}

export function unfold(tape) {
    const norm = normalizeLoadedTape(tape);
    const cur = norm.cursor;
    if (!cur || !Array.isArray(cur.folded) || cur.folded.length === 0)
        return { ok: false, tape: norm };

    if (cur.folded.length === 1) {
        return {
            ok: true,
            tape: clampTape({ ...norm, cursor: cur.folded[0] }),
        };
    }

    const [prevLeft, prevCursor] = cur.folded;
    return {
        ok: true,
        tape: clampTape({
            ...norm,
            left: [...norm.left, prevLeft],
            cursor: prevCursor,
        }),
    };
}

function slotLabel(slot, maxLen = 14) {
    if (!slot)
        return '';
    const isReady = slot.status === 'ready' && slot.enriched;
    const base = String(isReady ? slot.enriched : slot.raw).replace(/\s+/g, ' ').trim();
    const clipped = base.length > maxLen ? `${base.slice(0, maxLen - 1)}…` : base;
    return isReady ? clipped : `${clipped}·`;
}

export function visibleWindow(tape) {
    const norm = normalizeLoadedTape(tape);
    if (!norm.cursor)
        return { text: '', total: 0 };

    const arrow = norm.dir === 'rev' ? '◀' : '▶';
    const parts = [];
    const prev = norm.left.length > 0 ? norm.left[norm.left.length - 1] : null;
    if (prev)
        parts.push(slotLabel(prev));

    const curText = `[${arrow} ${slotLabel(norm.cursor)}]`;
    if (norm.cursor.op && prev)
        parts.push(`◀[op:${norm.cursor.op}]─ ${curText}`);
    else
        parts.push(curText);

    const next = norm.right.length > 0 ? norm.right[0] : null;
    if (next)
        parts.push(slotLabel(next));

    return {
        text: parts.join(' · '),
        total: norm.left.length + 1 + norm.right.length,
    };
}

export function migrateStackToTape(stackState) {
    const items = Array.isArray(stackState?.items) ? stackState.items : [];
    if (items.length === 0)
        return emptyTape();

    // stack.json is newest-first; tape is oldest-first (left -> cursor -> right)
    const chronological = [...items].reverse();
    const slots = chronological
        .map(item => {
            const raw = nonEmpty(item?.text);
            const id = nonEmpty(item?.id)?.trim();
            if (!raw || !id)
                return null;
            const isResult = item.kind === 'result';
            return {
                id,
                raw,
                enriched: isResult ? raw : null,
                status: isResult ? 'ready' : 'queued',
                ts: Number.isFinite(item.ts) ? item.ts : 0,
                ...(nonEmpty(item.prompt) ? { prompt: item.prompt } : {}),
            };
        })
        .filter(Boolean);

    if (slots.length === 0)
        return emptyTape();

    return clampTape({
        schemaVersion: TAPE_SCHEMA_VERSION,
        left: [],
        cursor: slots[0],
        right: slots.slice(1),
        dir: 'fwd',
        maxSlots: DEFAULT_MAX_SLOTS,
    });
}
