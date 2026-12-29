import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createChordDetector } from '../extension/lib/chord.js';

test('createChordDetector detects double-tap within windowMs and resets latch', () => {
    let now = 1000;
    const detector = createChordDetector({ windowMs: 320, now: () => now });

    assert.equal(detector.tap('tape-deposit').kind, 'single');
    now += 200;
    assert.equal(detector.tap('tape-deposit').kind, 'double');
    // Latch resets after double-tap
    now += 100;
    assert.equal(detector.tap('tape-deposit').kind, 'single');
});

test('createChordDetector treats expired or different-key taps as single', () => {
    let now = 5000;
    const detector = createChordDetector({ windowMs: 320, now: () => now });

    assert.equal(detector.tap('tape-collect').kind, 'single');
    now += 400;
    assert.equal(detector.tap('tape-collect').kind, 'single');

    now += 100;
    assert.equal(detector.tap('tape-deposit').kind, 'single');
});
