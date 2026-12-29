# Configuration Reference

This page documents the settings and persistent data used by Nexus Clip. The Preferences
window is the recommended way to configure the extension; direct `gsettings` edits are
intended for scripting and troubleshooting.

## Preferences sections

### API

| Setting | GSettings key | Default | Description |
|---|---|---|---|
| Endpoint | `api-endpoint` | `http://localhost:8010/v1/chat/completions` | Full OpenAI-compatible chat-completions URL. |
| Model | `model-name` | `gemini-2.5-flash` | Model identifier sent in the request body. |
| API key | `api-key` | `random` | Sent as a bearer token. Use the value required by your endpoint. |
| Request timeout | `request-timeout` | `90` seconds | HTTP request timeout. |
| Stream responses | `stream` | `false` | Use Server-Sent Events for incremental output. |
| Local session cache | `local-cache` | `false` | Opt-in in-memory cache in GNOME Shell. Keep `false` to delegate L2 caching to `nexus-gateway` (ADR-0017). |

Preferences also includes a **Gateway (saúde e catálogo)** row with a **Testar** button
that probes `GET /health` and loads live model IDs from `GET /v1/models` into a picker.

The endpoint and model defaults are examples for a local Nexus Gateway setup; they are
not a hosted service guarantee. Change them to match your provider. Credentials are stored
in GSettings/dconf rather than in this repository, but they are not encrypted by this
extension. Treat local account access accordingly.

Requests use the `/v1/chat/completions` format. The selected shortcut prompt is sent as a
system message and the input text as a user message. Do not use a provider or endpoint
unless its data-handling policy is appropriate for the text you process.

### Shortcuts

The `shortcuts` setting is a JSON array. Each object has this shape:

```json
{
  "id": "sc_rewrite",
  "label": "Revisar texto",
  "accel": "<Alt><Super>v",
  "mode": "process",
  "prompt": "Revise a gramática sem mudar o sentido."
}
```

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Stable identifier used to resolve the action. |
| `label` | Yes | Human-readable name shown in Preferences and notifications. |
| `accel` | No | GTK accelerator syntax; empty means unbound. |
| `mode` | Yes | Action identifier listed below. |
| `prompt` | Depends | Prompt for prompt-based actions; empty for other actions. |

Supported `mode` values:

| Mode | Prompt required |
|---|---:|
| `push-process` | Yes |
| `process` | Yes |
| `copy-top` | No |
| `enqueue` | Yes |
| `run-next` | No |
| `drain` | No |
| `pop` | No |
| `show` | No |
| `import` | No |
| `history` | No |
| `audit-import` | No |
| `mirror-import` | No |
| `status` | No |
| `provenance` | No |

There can be at most 12 entries. Accelerators are canonicalized; duplicate and structurally
invalid combinations are not registered. Preferences also warns about known GNOME-reserved
combinations. The shell mirrors active accelerator values to internal GSettings keys
`hotkey-slot-0` through `hotkey-slot-11`; do not edit those internal keys directly.

The **command leader** is a separate key so the whole palette needs only one global grab:

| Setting | GSettings key | Default | Description |
|---|---|---|---|
| Command leader | `command-accel` | `<Super>semicolon` | Opens the keyboard command bar. Normalized on read/write; invalid or modifier-only values fall back to the default. |
| Internal command slot | `hotkey-command` | `[]` | Mirror of `command-accel` used by `Main.wm.addKeybinding`. Do not edit directly. |

### Motor-memory map (C / V / X)

The default bindings reuse the desktop's `Ctrl+C` / `Ctrl+V` / `Ctrl+X` muscle memory one
layer up, under `Super`. `Ctrl+letter` is never grabbed by Nexus, so apps keep copy/paste/cut.

| Key | Command bar (after `Super+;`) | Direct default | Meaning |
|---|---|---|---|
| `C` | `push-process` | `<Alt><Super>c` | **Coletar**: clipboard do sistema → pilha Nexus + IA. |
| `V` | `process` | `<Alt><Super>v` | **Escrever**: IA sobre o topo Nexus; resultado vira novo topo. |
| `X` | `copy-top` | `<Alt><Super>x` | **Mover uma cópia**: topo Nexus → clipboard do sistema (exportação explícita; o item não sai da pilha). |

Both layers share the same mnemonics so the motion transfers. `Z` (`pop`) is the undo for a
movement; `N`/`Q`/`D` drive the prompt FIFO. Bare `Super+C` / `Super+V` are reserved by GNOME
on some versions, which is why the direct defaults keep `Alt` as a second modifier.

To inspect settings using the repository schema:

```bash
gsettings --schemadir extension/schemas \
  list-recursively org.gnome.shell.extensions.nexus-clip
```

To set a shortcut list from a shell, ensure JSON and GVariant quoting are correct. Prefer
the Preferences UI to avoid quoting errors. An explicit `[]` disables all shortcuts; an
empty string means first-run/upgrade migration may run.

### Feedback (notifications and status)

| Setting | GSettings key | Default | Description |
|---|---|---|---|
| System notifications | `notify-level` | `errors` | `errors` (only errors), `all` (every operation), or `silent` (none). |
| Status chip | `status-chip` | `true` | Show a transient on-screen panel naming the last operation. |
| Status duration | `status-seconds` | `4` | How long the status chip stays visible (1–15 s). |
| History limit | `history-limit` | `200` | Maximum history entries loaded into the visual history. |
| Queue badge | `queue-badge` | `true` | Persistent top-of-screen badge showing FIFO depth and the next step while work is pending. |
| Queue by nature | `queue-auto` | `true` | Serialize inference actions through an in-process FIFO instead of refusing them with "Ocupado". Opt out to restore the old busy guard. |
| LED feedback | `led-enabled` | `true` | Send non-blocking pings to `led-vibe-engine` (green on inference success, cyan on cache hit, red on error). |
| LED endpoint | `led-endpoint` | `http://127.0.0.1:8080/api/v1/ping` | Local REST endpoint for `led-vibe-engine` pings. |

### Queue by nature and the session cache

With `queue-auto=true`, pressing `C`/`V`/`N`/`D` while an inference is running
enqueues the job instead of rejecting it. Two queues exist: the **persistent
prompt FIFO** (`fifo.json`, the steps you enqueued) and the **execution
pipeline** (in-memory, serialized). The badge shows both: `FILA 3 · PIPELINE 2`.

The initial `C`/`V` shortcuts have **no fixed prompt**: they borrow the oldest
FIFO prompt (enqueued with `Q` or `1`–`5`) and consume it on success. With an
empty FIFO, `C` still collects into the stack and `V` asks for a prompt. Set a
prompt in Preferences if a shortcut should always run a fixed one.

When `local-cache=true` (opt-in; `false` by default since ADR-0017 so requests
use `nexus-gateway`'s universal L2 cache), a session cache keeps
`(fingerprint(input, endpoint, model, prompt), output)` for repeated work:
a hit avoids the network call and is marked `cache` in the status chip and
history. It lives only in the shell process and dies on restart — no raw input
or prompt is stored in it, and no desktop clipboard write occurs on inference.

Routine successes always go to the status chip (when enabled) and the history log; the
`notify-level` policy only controls whether a **system notification** also fires.

### Legacy migration

If `shortcuts` is unset/empty on first initialization, Nexus migrates the legacy `presets`
object. The first valid prompt is assigned to the two default bound actions; later prompts
become unbound shortcut entries. An explicit `[]` is respected and does not trigger
migration. The legacy `presets` key remains in the schema for migration compatibility.

## Persistent data

Default directory:

```text
~/.local/share/nexus-clip-gnome/
```

Set `NEXUS_CLIP_DATA_DIR` to override this directory for a process or test environment.
The extension stores:

| File | Contents |
|---|---|
| `stack.json` | Nexus clipboard, newest item first (LIFO). |
| `fifo.json` | Queued prompts, oldest first (FIFO). |
| `history.jsonl` | Append-only record of completed inference results and provenance captures. Read newest-first into the visual history (clamped to `history-limit`). |

Both JSON state files have `schemaVersion: 1` and an `items` array. Stack items contain an
`id`, `text`, timestamp (`ts`), `kind` (`input` or `result`), and optional `parentId` and
`prompt`. FIFO items contain an `id`, `prompt`, timestamp, and optional `label`. Invalid
items are discarded or repaired during load; the stack is clamped to its `maxItems` value
when one is present.

Audited intake accepts exactly one prefix, `NEXUS-TEXT-1\n` (12 bytes). The payload after it
must be non-empty, ≤ 64 KiB, free of NUL/DEL and control characters, and must not start with
an executable marker (`#!`, ELF, MZ, `<?php`). `audit-import` strips the marker before
pushing; `mirror-import` does not require it because it is an explicit two-way copy.

A provenance entry in `history.jsonl` uses `mode: "provenance"` and carries `id` (the item
being recorded), `origin` (its `parentId`, or its own id for an input), `uuid`, `hash`, and a
numeric `vector` (`chars`, `lines`, `words`, `headings`, `fences`, `digitRatio`) — no `text`
or `prompt`. The UUID is a deterministic fingerprint of content + the item's origin prompt +
the operation, so it is for correlation, not authenticity. Only the
projection `{ uuid, hash, counts }` may cross the KV/harness boundary; see
[CONSTRAINTS.md](../CONSTRAINTS.md) B-03.

The data directory is separate from GSettings. Uninstalling the extension does not delete
either. Back up or remove the directory explicitly if needed. The extension's Preferences
provides controls to clear the stack, queue, and history.

## Development settings and tests

`make check` is offline and validates the schema, unit/static tests, syntax, and GJS store
adapter. `make smoke` sends live requests and requires a reachable compatible endpoint.
See [Development](DEVELOPMENT.md) for prerequisites and the full workflow.
