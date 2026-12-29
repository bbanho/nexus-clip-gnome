import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createModuleRegistry } from '../extension/lib/module-api.js';
import {
    deriveGatewayBaseUrl,
    gatewayHealthUrl,
    gatewayModelsUrl,
    parseHealthResponse,
    parseModelsResponse,
    scopedPromptKey,
} from '../extension/lib/gateway-core.js';
import {
    DEFAULT_LED_ENDPOINT,
    colorForEvent,
    createLedModule,
    normalizeLedEndpoint,
} from '../extension/lib/led-core.js';

test('module registry isolates module failures and supports lifecycle', () => {
    const errors = [];
    const seen = [];
    const registry = createModuleRegistry({
        onModuleError: info => errors.push(info),
    });

    registry.register({
        id: 'faulty',
        kind: 'feedback',
        onEvent() {
            throw new Error('boom');
        },
    });
    registry.register({
        id: 'healthy',
        kind: 'feedback',
        onEvent(event, payload) {
            seen.push([event, payload.color]);
        },
        commands: {
            echo: value => `echo:${value}`,
        },
    });

    const delivered = registry.emit('inference:ok', { color: 'green' });
    assert.equal(delivered, 2);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].id, 'faulty');
    assert.deepEqual(seen, [['inference:ok', 'green']]);
    assert.equal(registry.invoke('healthy', 'echo', 'ok'), 'echo:ok');

    registry.setEnabled('healthy', false);
    registry.emit('inference:ok', { color: 'cyan' });
    assert.equal(seen.length, 1);

    registry.destroyAll();
    assert.deepEqual(registry.list(), []);
});

test('gateway-core derives health/models URLs and parses OpenAI + Gemini catalogs', () => {
    assert.equal(
        deriveGatewayBaseUrl('http://127.0.0.1:8010/v1/chat/completions'),
        'http://127.0.0.1:8010'
    );
    assert.equal(
        gatewayHealthUrl('http://localhost:8010/v1/chat/completions'),
        'http://localhost:8010/health'
    );
    assert.equal(
        gatewayModelsUrl('http://localhost:8010/v1/chat/completions'),
        'http://localhost:8010/v1/models'
    );

    const models = parseModelsResponse(
        JSON.stringify({
            data: [{ id: 'gemini-3.5-flash' }, { id: 'qwen2.5:7b' }],
            models: [{ name: 'models/gemini-3.5-flash' }, { baseModelId: 'gemini-3.6-flash' }],
        })
    );
    assert.deepEqual(models, ['gemini-3.5-flash', 'qwen2.5:7b', 'gemini-3.6-flash']);

    assert.deepEqual(parseHealthResponse(200, '{"status":"healthy"}'), {
        ok: true,
        status: 200,
        detail: 'healthy',
    });
    assert.equal(parseHealthResponse(503, '').ok, false);

    assert.notEqual(
        scopedPromptKey({ endpoint: 'http://a:8010', model: 'm1', prompt: 'p' }),
        scopedPromptKey({ endpoint: 'http://a:8010', model: 'm2', prompt: 'p' })
    );
});

test('led-core maps inference/error events and respects enabled toggle', () => {
    assert.equal(normalizeLedEndpoint(''), DEFAULT_LED_ENDPOINT);
    assert.equal(colorForEvent('inference:ok', { cached: false }), 'green');
    assert.equal(colorForEvent('inference:ok', { cached: true }), 'cyan');
    assert.equal(colorForEvent('inference:error', {}), 'red');
    assert.equal(colorForEvent('status:report', { kind: 'error' }), 'red');
    assert.equal(colorForEvent('status:report', { kind: 'success' }), null);

    const pings = [];
    let enabled = true;
    const registry = createModuleRegistry();
    registry.register(
        createLedModule({
            sendPing: ping => pings.push(ping),
            readConfig: () => ({ enabled, endpoint: 'http://127.0.0.1:8080/api/v1/ping' }),
        })
    );

    registry.emit('inference:ok', { cached: false });
    registry.emit('inference:ok', { cached: true });
    registry.emit('inference:error', {});
    registry.emit('status:report', { kind: 'success' });

    enabled = false;
    registry.emit('inference:ok', { cached: false });

    assert.deepEqual(pings, [
        { endpoint: 'http://127.0.0.1:8080/api/v1/ping', color: 'green' },
        { endpoint: 'http://127.0.0.1:8080/api/v1/ping', color: 'cyan' },
        { endpoint: 'http://127.0.0.1:8080/api/v1/ping', color: 'red' },
    ]);
});
