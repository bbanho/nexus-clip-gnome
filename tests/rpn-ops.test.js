import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    RPN_OPS,
    composeOpPayload,
    cycleRpnOp,
    findRpnOp,
} from '../extension/lib/rpn-ops.js';

test('RPN_OPS exposes 5 canonical operators with unique keys', () => {
    assert.deepEqual(
        RPN_OPS.map(op => op.id),
        ['prompt', 'diff', 'merge', 'schema', 'glossary']
    );
    assert.deepEqual(
        RPN_OPS.map(op => op.key),
        ['p', 'd', 'm', 's', 'g']
    );
});

test('findRpnOp resolves by id or key case-insensitively', () => {
    assert.equal(findRpnOp('diff').id, 'diff');
    assert.equal(findRpnOp('D').id, 'diff');
    assert.equal(findRpnOp('g').id, 'glossary');
    assert.equal(findRpnOp('unknown'), null);
});

test('cycleRpnOp wraps circularly for scroll navigation', () => {
    assert.equal(cycleRpnOp('prompt', 1).id, 'diff');
    assert.equal(cycleRpnOp('prompt', -1).id, 'glossary');
    assert.equal(cycleRpnOp('glossary', 1).id, 'prompt');
});

test('composeOpPayload uses enriched || raw and maps prompt(a) over b', () => {
    const slotA = { raw: 'rawA', enriched: 'Traduza para EN' };
    const slotB = { raw: 'Olá mundo', enriched: null };

    const p = composeOpPayload('prompt', slotA, slotB);
    assert.equal(p.prompt, 'Traduza para EN');
    assert.equal(p.input, 'Olá mundo');

    const d = composeOpPayload('diff', slotA, slotB);
    assert.ok(d.prompt.length > 0);
    assert.match(d.input, /Traduza para EN/);
    assert.match(d.input, /Olá mundo/);
});
