# Architecture — Nexus Clip GNOME Extension

A GNOME Shell 45–51 extension (ESM / GJS) that gives Nexus its **own clipboard**: a
Zipper Tape (`tape.json`, ADR-0016) unifying LIFO/FIFO/RPN flows with backward-compatible
`stack.json` migration, a FIFO of prompts, user-defined shortcuts with per-shortcut
prompts, and inference over an OpenAI-compatible `/v1` endpoint.

The system clipboard is a **boundary**, not the storage. It is read only by the explicit
import action and written only by explicit export actions (ADR-0008). The shell process
never creates GTK widgets (ADR-0009); in-shell UI is built with St/Clutter (ADR-0010).

> Scope: **POC, linear.** The `/v1` HTTP contract is the integration seam for a future
> C + llama.cpp implementation. A branching tree is a non-goal, but nodes already carry
> `id`/`parentId` so it can be layered on without a schema break.

---

## 1. Runtime & constraints

- **GNOME Shell 45–51**, developed/validated on **50.3 and 51.1 Wayland**. ESM is mandatory
  (GNOME 45+); legacy `imports.gi` loading is not used.
- **GJS** with `gi://Soup?version=3.0` (libsoup3), `gi://St`, `gi://Clutter`, and the
  GNOME Shell resource modules. Prefs use `gi://Gtk?version=4.0` / `gi://Adw?version=1`
  in their own process.
- Hard constraints discovered empirically (see `docs/adr/`):
  - `Soup.Session.send_and_read_async` is **not promisified** by GJS → pass the callback.
  - `send_finish()` on a `send_async` result returns a `Gio.InputStream` to read in chunks.
  - GJS `TextDecoder` has **no `{stream:true}`** → a pure incremental UTF-8 decoder is used.
  - The gateway keeps the socket open after `data: [DONE]` → `[DONE]` is the terminator.
  - **GTK inside the shell process deadlocks Wayland** (the old Super+X freeze) → St only.

---

## 2. Module map

```
extension/
├── metadata.json              # uuid nexus-clip@bbanho, schema, shell-version 45..51
├── extension.js               # Extension: enable/disable + action slots + Super command slot
├── prefs.js                   # ExtensionPreferences: API / shortcuts / Nexus / help
├── schemas/
│   └── org.gnome.shell.extensions.nexus-clip.gschema.xml
└── lib/
    ├── actions.js             # orchestration: import/process/export/FIFO/HUD
    ├── config.js              # GSettings glue: shortcut migration/save, API config
    ├── shortcuts.js           # PURE: modes, canonical accelerators, validation, defaults
    ├── prompts.js             # PURE: built-in prompt template library + search
    ├── history-core.js        # PURE: parse/filter history.jsonl (newest-first, sanitized)
    ├── notify-policy.js       # PURE: notification policy (errors/all/silent) + status format
    ├── command-keys.js        # PURE: Super command palette, badge/header formatting
    ├── hud.js                 # St/Clutter visual history + command bar + queue badge + chip
    ├── v1client.js            # HTTP: shared Soup.Session, chat(), stream(), /health & /v1/models probes
    ├── v1core.js              # PURE: buildMessages / buildPayload / parseCompletion
    ├── gateway-core.js        # PURE: gateway base URL, /health & /v1/models parsers, scoped cache keys
    ├── module-api.js          # PURE: internal module registry (lifecycle, events, isolated errors)
    ├── led-core.js            # PURE: LED event-to-color policy & module-api adapter
    ├── led-client.js          # HTTP (GJS Soup): fire-and-forget ping to led-vibe-engine (2s timeout)
    ├── sse.js                 # PURE: createSseParser + createUtf8Decoder
    ├── store-core.js          # PURE: LIFO/FIFO semantics, node shape, removeNode, schemaVersion
    ├── store-io.js            # serialization over an injected file adapter (+ loadTape/loadHistory)
    ├── tape-core.js           # PURE: Zipper Tape (left | cursor | right + dir) & RPN unfold
    ├── rpn-ops.js             # PURE: RPN binary operators (prompt, diff, merge, schema, glossary)
    ├── chord.js               # PURE: double-tap detector with injected clock (320 ms)
    ├── pipeline.js            # PURE: pure pipeline orchestration helpers
    ├── provenance.js          # PURE: UUID + hash + counters provenance record
    ├── text-gate.js           # PURE: NEXUS-TEXT-1 audited text intake gate
    └── store.js               # GJS/Gio adapter (shell + prefs)

tests/
├── helpers/
│   └── store-node.js          # Node fs adapter used by the tests
├── chord.test.js
├── rpn-ops.test.js
├── tape-core.test.js
├── pipeline.test.js
├── provenance.test.js
├── text-gate.test.js
├── store-core.test.js
├── store-node.test.js
├── shortcuts.test.js
├── config.test.js
├── prompts.test.js
├── history-core.test.js
├── notify-policy.test.js
├── command-keys.test.js
├── shell-boundary.test.js
├── schema.test.js
├── v1core.test.js
├── sse.test.js
├── module-gateway-led.test.js
├── gjs-store-smoke.mjs
├── gjs-modules-smoke.mjs
└── gjs-client-smoke.mjs
```

| Module | Responsibility | Testable in Node? |
|--------|----------------|-------------------|
| `shortcuts.js` | Shortcut schema, canonicalization, defaults/migration, validation | ✅ pure |
| `prompts.js` | Built-in prompt template library + search | ✅ pure |
| `history-core.js` | Parse/filter `history.jsonl` (newest-first, sanitized) | ✅ pure |
| `notify-policy.js` | Notification policy + status formatting | ✅ pure |
| `command-keys.js` | Command palette map, accelerator normalization, queue badge text | ✅ pure |
| `config.js` | GSettings read/write, migration, registration signature | ✅ fake settings |
| `store-core.js` | LIFO/FIFO semantics, node shape, `removeNode`, clamping | ✅ pure |
| `tape-core.js` | Zipper Tape (`left`, `cursor`, `right`, `dir`), `unfold`, `migrateStackToTape` | ✅ pure |
| `rpn-ops.js` | RPN binary operators (`prompt`, `diff`, `merge`, `schema`, `glossary`) | ✅ pure |
| `chord.js` | Double-tap detector (`windowMs = 320`, injected clock) | ✅ pure |
| `pipeline.js` | Pure inference/queue pipeline helpers | ✅ pure |
| `provenance.js` | Leak-free provenance (`UUID` + hash + counters only, CP-19) | ✅ pure |
| `text-gate.js` | Audited text intake (`NEXUS-TEXT-1\n`, 64 KiB cap, CP-18) | ✅ pure |
| `store-io.js` | JSON/JSONL serialization over injected primitives (+ `loadHistory`) | ✅ via adapters |
| `store-node.js` (in `tests/helpers/`) | Node filesystem adapter | ✅ |
| `v1core.js` | Payload/message building + completion parsing | ✅ pure |
| `gateway-core.js` | Gateway `/health` & `/v1/models` URL/response parsing, scoped cache keys | ✅ pure |
| `module-api.js` | Internal module registry (lifecycle, event dispatch, error isolation) | ✅ pure |
| `led-core.js` | LED event-to-color policy + `module-api.js` feedback module | ✅ pure |
| `sse.js` | SSE framing + incremental UTF-8 decoding | ✅ pure |
| `store.js` | Gio persistence adapter | ⚠️ GJS smoke |
| `v1client.js` | Network I/O (shared libsoup3 session, `X-Nexus-Client`, `/health`, `/v1/models`) | ⚠️ GJS smoke |
| `led-client.js` | Fire-and-forget libsoup3 ping client for `led-vibe-engine` (2 s timeout) | ⚠️ GJS smoke |
| `hud.js` | St/Clutter visual history, command bar, queue badge, streaming panel, status chip | ⚠️ shell UI |
| `actions.js` | Orchestration (`St.Clipboard`, feedback policy, busy guard) | ⚠️ shell only |
| `prefs.js` | Preferences UI (GTK/Adw in a separate process) | ⚠️ manual |

**Principle:** all *logic* lives in pure modules tested by `node --test`; GJS/UI modules
stay thin and are exercised by GJS smoke tests or manually in the shell (`EVIDENCE.md`).

---

## 3. Extension lifecycle

```mermaid
flowchart LR
  A[Extension.enable] --> B[getSettings]
  B --> C[createActions]
  C --> D[loadShortcuts + migrate]
  D --> E[registrationList]
  E --> F[write hotkey-slot-N + addKeybinding]
  F --> G[shell keypress → runById]
  N[command-accel] --> O[hotkey-command + addKeybinding]
  O --> P[Super leader → openCommandBar → single-key dispatch]
  Q[changed::queue-badge] --> R[refreshQueueBadge]
  H[changed::shortcuts] --> I{signature changed?}
  I -- no --> G
  I -- yes --> J[removeBindings]
  J --> E
  K[Extension.disable] --> L[removeBindings + removeCommandBinding + destroy actions]
```

- `enable()` builds the action set and registers one shell keybinding per **registration
  entry** (non-empty, de-duplicated accelerator), using schema slots `hotkey-slot-0..11`.
  It also registers **one** separate leader binding (`command-accel` → `hotkey-command`) that
  opens the keyboard command bar, so no ordinary `Super+letter` is grabbed.
- `createActions()` mirrors the FIFO into a persistent `getQueueBadge()` actor after every
  mutation; the badge is hidden while the FIFO is empty. The command bar and badge are St
  actors and are closed on `disable()`.
- `changed::shortcuts` re-grabs only when the `(id, accel)` signature changes. Prompt and
  label edits are picked up lazily: the handler resolves the shortcut **by id** from
  current settings on every keypress.
- `disable()` removes the slots it registered, cancels an in-flight request, closes HUD
  overlays, and drops references. No timers survive.
- Slots left by a longer previous list are cleared to `[]`.

---

## 4. Data flow

### 4.1 Collect + process (`push-process`, `<Alt><Super>c`)

```mermaid
sequenceDiagram
  participant U as User
  participant S as actions.doPushProcess
  participant C as St.Clipboard (system)
  participant St as store (stack.json)
  participant V as v1client
  participant G as /v1 gateway
  U->>S: press <Alt><Super>c
  S->>C: get_text(CLIPBOARD) (3 s timeout)
  C-->>S: text
  S->>St: loadStack; push input node unless it equals the top
  S->>V: chat/stream(prompt + input)
  V->>G: POST /v1/chat/completions
  G-->>V: result
  V-->>S: result
  S->>St: pushResult(parentId = input.id)
  S->>St: appendHistory(result)
  S-->>U: notify("topo do Nexus")
  Note over S,C: system clipboard is NOT written
```

### 4.2 Write to the Nexus top (`process`, `<Alt><Super>v`)

```mermaid
sequenceDiagram
  participant U as User
  participant S as actions.doProcess
  participant St as store (stack.json)
  participant V as v1client
  U->>S: press <Alt><Super>v
  S->>St: loadStack + peek
  alt stack empty
    S-->>U: notify("Pilha do Nexus vazia")
  else top exists
    S->>V: chat/stream(prompt + top.text)
    V-->>S: result
    S->>St: pushResult(parentId = top.id)
    S-->>U: notify("topo do Nexus")
  end
```

### 4.3 Export (`copy-top`, `<Alt><Super>x`)

`copy-top` reads the Nexus top and calls `St.Clipboard.set_text()` once. It is the only
non-HUD action that writes the system clipboard. The visual history's `Enter` (or *Copiar*
button) does the same for the selected row. No result is exported implicitly.

### 4.4 FIFO: enqueue / run-next / drain

```mermaid
flowchart LR
  E[enqueue prompt] --> F[(fifo.json)]
  F -->|run-next: dequeue ONE, infer, push result| S[(stack.json)]
  F -->|drain: loop until empty or error| S
  S -->|parentId chain| H[history.jsonl]
```

- `enqueue` appends a prompt; the prompt text is stored in the FIFO, not read later from
  the shortcut.
- `run-next` consumes **one** prompt only after a successful inference; on failure the
  prompt stays queued.
- `drain` processes the whole queue, saving the stack/FIFO after each step, so an error
  preserves completed steps and the remaining queue.
- Each step is chained: the result of step *n* is the input of step *n+1*.

### 4.5 Undo (`pop`), import (`import`) and visual history (`show` / `history`)

- `pop` removes the newest node. The next node becomes the Nexus clipboard. The system
  clipboard is untouched.
- `import` reads the desktop clipboard into the Nexus stack **without** calling the model
  (and never writes the system clipboard).
- `show` / `history` open the searchable, tabbed visual history (Pilha / Histórico / Fila /
  Prompts). `↑`/`↓` (or `j`/`k`) select, `1`–`4`/`Tab` switch tabs, `/` focuses search,
  `Enter` exports the selected item to the system clipboard, `Ctrl+Enter` reuses it as a
  Nexus input, `Del` removes a stack/queue item, `Esc`/`q` closes. On the Prompts tab,
  `Enter` enqueues a template into the FIFO. Mutations go through `refresh()` and the store,
  so the panel always reflects persisted state.

### 4.6 Busy guard, cancellation, errors, feedback

- Only one action runs at a time. A second keypress while busy reports "Ocupado".
- Each inference creates a `Gio.Cancellable`; `disable()` cancels it.
- `v1client` applies the configured `request-timeout`; clipboard reads have a 3 s guard.
- Errors are mapped to friendly messages (gateway offline, 401/403, 404, 5xx, timeout,
  cancellation) and never escape the shell's key handler.
- Feedback follows `notify-policy.js`: every operation updates a transient **status chip**
  (when `status-chip` is on) and the history log; a **system notification** fires only per
  `notify-level` (`errors` by default, `all`, or `silent`).

### 4.7 Zipper Tape, wave direction, and RPN combine-back (ADR-0016)

- `doTapeCollect` (`Super+C`, `tape-collect`): reads the system clipboard, appends a `queued`
  slot to the right end of `tape.json` without stealing `cursor`, and runs background
  enrichment (`queued -> running -> ready | error`).
- `doTapeDeposit` (`Super+V`, `tape-deposit`): exports `cursor.enriched` to the system
  clipboard only when `status === 'ready'` and advances 1 step in `dir` (`fwd` = queue→queue,
  `rev` = queue→stack). Double-tap (`<= 320 ms`) triggers `doTapeFlip` (`fwd <-> rev`).
- `doTapeTuple` (`Super+Ctrl+C`, `tape-tuple`): explicitly exports the `(raw, enriched)` pair.
- `doTapeCombine` (double-tap `Super+C` or `Alt+Super+B`): opens `hud.showCombinePicker`
  over `[neighbor, cursor]` and creates a linked RPN slot (`parentIds`, `folded`);
  `doTapeUnfold` (`Alt+Super+Z`) restores the original slots in `O(1)`.
- **Clipboard boundary (CP-03):** only `tape-deposit` and `tape-tuple` (alongside `copy-top`,
  `mirror-import`, and HUD `Enter`/`Copiar`) write to the system clipboard.

---

## 5. State model

Config lives in GSettings/dconf (no secrets in the repo). Data lives under
`~/.local/share/nexus-clip-gnome/` (override with `NEXUS_CLIP_DATA_DIR`).

### `stack.json` — the Nexus clipboard (LIFO)

```json
{
  "schemaVersion": 1,
  "items": [
    {
      "id": "res_...",
      "parentId": "item_...",
      "text": "...",
      "ts": 0,
      "kind": "result",
      "prompt": "..."
    }
  ]
}
```

- Newest item is `items[0]` (`push` = `unshift`).
- `kind` is `input` or `result`.
- `pushResult` never de-duplicates; a model result is always a new node.
- `pushNode` de-duplicates only against the current top (controlled by `dedupeTop`).
- Optional `maxItems` (default 200); the oldest items are clamped away.

### `fifo.json` — FIFO of prompts

```json
{ "schemaVersion": 1, "items": [ { "id": "fifo_...", "prompt": "...", "label": "...", "ts": 0 } ] }
```

`enqueue` appends; `dequeue` shifts from the front.

### `tape.json` — Zipper Tape (`schemaVersion: 2`, ADR-0016)

```json
{
  "schemaVersion": 2,
  "left": [],
  "cursor": {
    "id": "slot_...",
    "raw": "...",
    "enriched": "...",
    "status": "ready",
    "ts": 0
  },
  "right": [],
  "dir": "fwd",
  "maxSlots": 128
}
```

`store-io.loadTape` reads `tape.json` and, when absent, migrates `stack.json` via
`tape-core.migrateStackToTape`. Corrupt `tape.json` degrades safely to `emptyTape()` (CP-07).

### `history.jsonl` — append-only inference log

One JSON object per line:

```json
{ "id": "res_...", "parentId": "item_...", "text": "...", "ts": 0, "prompt": "...", "mode": "process", "label": "..." }
```

`store-io.loadHistory` reads the tail (clamped to `history-limit`), parses newest-first and
sanitizes each line (`history-core.parseHistory`), so a malformed entry degrades safely
instead of crashing the visual history (CP-16).

**Recentes view (read-only projection).** `history-core.recentClips(entries)` sorts by `ts`
descending (stable tie-break) and collapses *identical payloads* (`text`/`prompt`/`uuid`)
into one row with `count`. It runs entirely inside the shell process and writes nothing:
the log remains append-only and no result is deduplicated in storage (CP-06). The HUD opens
the Histórico tab in this mode and toggles to raw file order with `R`. Cost is O(n log n) for
the timestamp sort plus O(n) for Map grouping — bounded upstream by `history-limit` (200).
Search also matches `uuid`/`hash` (boundary-safe tokens); numeric vectors are never searched.

### Tree-readiness (future)

Every node carries `id` + `parentId`; results point at their source. A branching tree UI
can be added without changing the persisted shape. `schemaVersion: 1` allows migration.

```mermaid
flowchart TD
  A["System clipboard"] -->|explicit import| B["stack.json (Nexus LIFO)"]
  B -->|process| C["v1 inference"]
  C -->|pushResult parentId| B
  B -->|explicit copy-top / HUD Enter| A
  B --> D["history.jsonl"]
  E["fifo.json"] -->|run-next / drain| C
```

---

## 6. HTTP contract

- **Endpoint:** `POST http://localhost:8010/v1/chat/completions` (configurable).
- **Headers:** `Authorization: Bearer <api-key>`, `Content-Type: application/json`,
  `Accept: text/event-stream` when streaming.
- **Body:** `{ "model": "<model-name>", "messages": [{role, content}...], "stream": <bool> }`
  (built by `v1core.buildPayload`; the shortcut prompt is the `system` message).
- **Non-stream response:** `choices[0].message.content` → `parseCompletion`.
- **Stream response (SSE):**
  ```
  data: {"choices":[{"index":0,"delta":{"content":"..."},"finish_reason":null}]}
  ...
  data: [DONE]
  ```
  Parsed by `sse.createSseParser`; the client treats `[DONE]` as terminal (the gateway
  does not send EOF promptly — see ADR-0003).

---

## 7. Settings (GSettings schema keys)

| Key | Type | Default | Used by |
|-----|------|---------|---------|
| `shortcuts` | `s` (JSON array) | `''` (migrated on first run) | extension.js, prefs, actions |
| `hotkey-slot-0` .. `hotkey-slot-11` | `as` | `[]` | `Main.wm.addKeybinding` slots |
| `api-endpoint` | `s` | `http://localhost:8010/v1/chat/completions` | all actions |
| `model-name` | `s` | `gemini-2.5-flash` | all actions |
| `api-key` | `s` | `random` | all actions |
| `request-timeout` | `i` | `90` | `v1client` |
| `presets` | `s` (legacy JSON object) | 4 seeds | one-time migration |
| `stream` | `b` | `false` | `v1client` + live panel |
| `command-accel` | `s` | `<Super>semicolon` | one global leader → command bar |
| `hotkey-command` | `as` (internal) | `[]` | mirror used by `addKeybinding` |
| `queue-badge` | `b` | `true` | persistent FIFO badge |

A shortcut entry:

```json
{
  "id": "sc_default_process",
  "label": "Escrever/processar topo",
  "accel": "<Alt><Super>v",
  "mode": "process",
  "prompt": "Corrija o português, mantendo o sentido e o tom."
}
```

`accel` is canonicalized to GTK's modifier order (`Shift`, `Control`, `Alt`, `Super`,
`Hyper`, `Meta`). `mode` is one of the `MODES` in `shortcuts.js`. Prompt-based modes
(`push-process`, `process`, `enqueue`) require a non-empty `prompt`.

---

## 8. Non-goals (POC)

No tree/branching UI · no C++/llama.cpp · no providers other than OpenAI-compatible
`/v1/chat/completions` · no audio/voice, embeddings, vector store, or prefix KV-cache.

See [`USER_GUIDE.md`](USER_GUIDE.md) for action behavior,
[`ZIPPER-TAPE-METHODOLOGY.md`](ZIPPER-TAPE-METHODOLOGY.md) for the formal Zipper Tape / RPN synthesis and traceability matrix,
[`CONFIGURATION.md`](CONFIGURATION.md) for settings and data formats,
[`CRITICAL_POINTS.md`](CRITICAL_POINTS.md) for invariants and their tests,
[`docs/adr/`](adr/README.md) for the decision log,
[`DEVELOPMENT.md`](DEVELOPMENT.md) for the dev workflow, and
[`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) for failure modes.
