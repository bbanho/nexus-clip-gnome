// GJS-executable smoke test for the internal module API, gateway-core, and
// led-core/led-client imports (runs without Node via `gjs -m`).

import { createModuleRegistry } from '../extension/lib/module-api.js';
import {
    deriveGatewayBaseUrl,
    parseHealthResponse,
    parseModelsResponse,
    scopedPromptKey,
} from '../extension/lib/gateway-core.js';
import { colorForEvent, createLedModule } from '../extension/lib/led-core.js';
import { sendLedPing } from '../extension/lib/led-client.js';
import { fetchGatewayModels, probeGatewayHealth } from '../extension/lib/v1client.js';

function assert(cond, msg) {
    if (!cond)
        throw new Error(`Assertion failed: ${msg}`);
}

const pings = [];
const registry = createModuleRegistry();
registry.register(
    createLedModule({
        sendPing: ping => pings.push(ping),
        readConfig: () => ({ enabled: true, endpoint: 'http://127.0.0.1:8080/api/v1/ping' }),
    })
);

registry.emit('inference:ok', { cached: false });
registry.emit('inference:ok', { cached: true });
registry.emit('inference:error', {});
assert(pings.length === 3, `expected 3 pings, got ${pings.length}`);
assert(pings[0].color === 'green' && pings[1].color === 'cyan' && pings[2].color === 'red', 'wrong ping colors');

assert(deriveGatewayBaseUrl('http://localhost:8010/v1/chat/completions') === 'http://localhost:8010', 'base url');
assert(parseModelsResponse('{"data":[{"id":"gemini-3.5-flash"}]}')[0] === 'gemini-3.5-flash', 'models parse');
assert(parseHealthResponse(200, '{"status":"ok"}').ok === true, 'health parse');
assert(
    scopedPromptKey({ endpoint: 'a', model: 'm1', prompt: 'p' }) !==
        scopedPromptKey({ endpoint: 'a', model: 'm2', prompt: 'p' }),
    'scoped prompt key must include model'
);
assert(colorForEvent('status:report', { kind: 'success' }) === null, 'routine status stays quiet');
assert(typeof sendLedPing === 'function', 'sendLedPing exported');
assert(typeof probeGatewayHealth === 'function' && typeof fetchGatewayModels === 'function', 'gateway probes exported');

print('gjs-modules-smoke: OK');
