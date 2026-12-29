# ADR-0017: Internal module API, gateway L2 cache delegation, and LED feedback

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Three structural issues surfaced while using Nexus Clip alongside `nexus-gateway` and `led-vibe-engine`:

1. **`actions.js` growth & future modularity:** `extension/lib/actions.js` crossed 1,100 lines, coupling clipboard, FIFO, Zipper Tape/RPN, inference, HUD, and notifications. Adding new cross-cutting features (such as LED feedback or a future standalone RPN module) directly inside `actions.js` would increase coupling and blast radius inside the GNOME Shell process.
2. **Perceived `nexus-gateway` bypass:** `inferCached()` served repeated `(input, prompt)` pairs from an in-memory `sessionCache` before reaching `nexus-gateway` (`:8010`), and its cache key omitted `endpoint` and `model`. Switching models in Preferences could still return stale cached output, duplicating and masking `nexus-gateway`'s universal L2 `ResponseCache` (gateway ADR-051/054). Preferences also lacked a `/health` + `/v1/models` probe, and `v1client.js` created a fresh `Soup.Session` per request without client identification (`X-Nexus-Client`).
3. **Zero-blocking physical feedback:** Users running `led-vibe-engine` wanted visual LED feedback on inference completion and errors without adding GTK dependencies (ADR-0009) or blocking GNOME Shell if the LED daemon is offline.

## Decision

1. **Internal modular API (`extension/lib/module-api.js`):** Introduce a pure, zero-dependency `createModuleRegistry()` with a uniform module contract (`id`, `kind`, `version`, `enabled`, `init`, `onEvent`, `commands`, `destroy`) and isolated error handling. `actions.js` emits lifecycle events (`inference:start`, `inference:ok`, `inference:error`, `status:report`) and destroys all registered modules on `disable()`. Future features (including extracting RPN/tape) can register against this contract.
2. **Gateway-first transport (`extension/lib/gateway-core.js`, `v1client.js`, `prefs.js`):**
   - Add GSettings key `local-cache` with default **`false`**, delegating response caching to `nexus-gateway`'s L2 `ResponseCache`. When opted in, local cache keys are scoped by `(endpoint, model, prompt)` via `scopedPromptKey()`.
   - Reuse a shared `Soup.Session` in `v1client.js`, send `X-Nexus-Client: nexus-clip`, and expose `probeGatewayHealth()` (`GET /health`) + `fetchGatewayModels()` (`GET /v1/models`), wired to a **Testar** button and model picker in Preferences.
3. **LED feedback module (`extension/lib/led-core.js`, `extension/lib/led-client.js`):** Register `led-feedback` through `module-api.js`. Pure policy (`led-core.js`) maps `inference:ok` → `green` (`cyan` on cache hit) and errors → `red`, while keeping routine local actions silent. The GJS adapter (`led-client.js`) sends fire-and-forget `POST` requests with a 2 s timeout to `led-endpoint` (default `http://127.0.0.1:8080/api/v1/ping`), controlled by `led-enabled`.
4. **Structural enforcement:** Register `module-api.js`, `gateway-core.js`, and `led-core.js` in `rules/no-gi-in-pure-modules.yml` so `ast-grep scan` preserves the pure/GJS boundary.

## Consequences

- Every inference hits `nexus-gateway` by default, so gateway metrics, key rotation, failover, and L2 cache behave consistently.
- New capabilities (starting with `led-feedback`, and later RPN extraction) plug into `module-api.js` without modifying `actions.js` control flow.
- An offline LED daemon never stalls or throws into GNOME Shell.
- `make check` covers the new pure modules in `node --test` (`tests/module-gateway-led.test.js`), GJS imports (`tests/gjs-modules-smoke.mjs`), strict schema compilation, and `ast-grep scan`.
