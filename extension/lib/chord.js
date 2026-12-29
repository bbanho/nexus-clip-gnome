// PURE double-tap detector with injected clock for deterministic tests.
//
// No gi:// imports and no I/O: exercised by `node --test`.

export function createChordDetector({ windowMs = 320, now = () => Date.now() } = {}) {
    let lastKey = null;
    let lastAt = -Infinity;

    function tap(key) {
        const ts = now();
        const isDouble = key === lastKey && (ts - lastAt) <= windowMs;
        if (isDouble) {
            lastKey = null;
            lastAt = -Infinity;
            return { kind: 'double', key, ts };
        }
        lastKey = key;
        lastAt = ts;
        return { kind: 'single', key, ts };
    }

    function reset() {
        lastKey = null;
        lastAt = -Infinity;
    }

    return { tap, reset };
}
