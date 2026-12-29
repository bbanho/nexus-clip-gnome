// PURE LED notification policy and internal module adapter.
//
// Maps Nexus Clip internal lifecycle events to LED Vibe Engine ping colors.
// No gi:// imports and no Node builtins: exercised by `node --test` and GJS.

export const DEFAULT_LED_ENDPOINT = 'http://127.0.0.1:8080/api/v1/ping';

export function normalizeLedEndpoint(value) {
    const text = String(value ?? '').trim();
    return text || DEFAULT_LED_ENDPOINT;
}

/**
 * Decide which LED ping color to emit for a Nexus Clip event, or null to stay
 * silent (preserving calm AMBIENT shimmer on routine local operations).
 */
export function colorForEvent(event, payload = {}) {
    if (event === 'inference:ok')
        return payload.cached ? 'cyan' : 'green';
    if (event === 'inference:error')
        return 'red';
    if (event === 'status:report' && payload.kind === 'error')
        return 'red';
    return null;
}

/**
 * Build a `module-api.js`-compatible feedback module for the LED strip.
 */
export function createLedModule({ sendPing, readConfig }) {
    return {
        id: 'led-feedback',
        kind: 'feedback',
        version: '1.0.0',
        onEvent(event, payload) {
            const cfg = typeof readConfig === 'function' ? readConfig() : { enabled: true, endpoint: DEFAULT_LED_ENDPOINT };
            if (!cfg.enabled)
                return;
            const color = colorForEvent(event, payload);
            if (!color)
                return;
            sendPing({
                endpoint: normalizeLedEndpoint(cfg.endpoint),
                color,
            });
        },
        commands: {
            ping(color = 'green') {
                const cfg = typeof readConfig === 'function' ? readConfig() : { enabled: true, endpoint: DEFAULT_LED_ENDPOINT };
                if (!cfg.enabled)
                    return false;
                sendPing({
                    endpoint: normalizeLedEndpoint(cfg.endpoint),
                    color: String(color || 'green'),
                });
                return true;
            },
        },
    };
}
