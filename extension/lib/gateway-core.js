// PURE helpers for nexus-gateway discovery, health checks, and cache keys.
//
// No gi:// imports and no Node builtins: exercised by `node --test` and GJS.

export const DEFAULT_GATEWAY_ENDPOINT = 'http://localhost:8010/v1/chat/completions';

/**
 * Derive the gateway root URL (scheme + host[:port]) from a configured chat
 * completions endpoint, so `/health` and `/v1/models` target the same host.
 */
export function deriveGatewayBaseUrl(endpoint) {
    const raw = String(endpoint ?? '').trim() || DEFAULT_GATEWAY_ENDPOINT;
    const match = raw.match(/^(https?:\/\/[^/?#]+)/i);
    return match ? match[1] : 'http://localhost:8010';
}

export function gatewayHealthUrl(endpoint) {
    return `${deriveGatewayBaseUrl(endpoint)}/health`;
}

export function gatewayModelsUrl(endpoint) {
    return `${deriveGatewayBaseUrl(endpoint)}/v1/models`;
}

/**
 * Parse model IDs from either OpenAI (`{ data: [{ id }] }`) or Gemini
 * (`{ models: [{ baseModelId, name }] }`) responses served by nexus-gateway.
 */
export function parseModelsResponse(raw) {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object')
        return [];

    const ids = new Set();
    if (Array.isArray(parsed.data)) {
        for (const item of parsed.data) {
            if (item && typeof item.id === 'string' && item.id.trim())
                ids.add(item.id.trim());
        }
    }
    if (Array.isArray(parsed.models)) {
        for (const item of parsed.models) {
            const candidate = item?.baseModelId || item?.name;
            if (typeof candidate === 'string' && candidate.trim())
                ids.add(candidate.trim().replace(/^models\//, ''));
        }
    }
    return [...ids];
}

/**
 * Normalize a gateway `/health` response into a concise UI summary.
 */
export function parseHealthResponse(status, rawText = '') {
    const ok = status >= 200 && status < 300;
    let detail = '';
    if (rawText) {
        try {
            const parsed = JSON.parse(rawText);
            if (parsed && typeof parsed === 'object')
                detail = String(parsed.status ?? parsed.state ?? '').trim();
        } catch (_error) {
            detail = String(rawText).trim().slice(0, 80);
        }
    }
    return {
        ok,
        status,
        detail: detail || (ok ? 'ok' : `HTTP ${status}`),
    };
}

/**
 * Scope a local session-cache prompt key by endpoint and model so switching
 * model or gateway URL never returns a stale cached response.
 */
export function scopedPromptKey({ endpoint, model, prompt }) {
    return `${String(endpoint ?? '').trim()}\u001f${String(model ?? '').trim()}\u001f${String(prompt ?? '')}`;
}
