# Architecture Decision Records

Short, append-only records of decisions that shape this project. Format: Context →
Decision → Consequences (see `docs/DEVELOPMENT.md` for workflow).

The extended reasoning (session notes and validation runbook) lives in the
sibling meta-repo at `../nexus-meta/etc/nexus-clip/`. These ADRs are the
normative copy used by `make check`; that directory is the reasoning trail.

| ADR | Title | Status |
|-----|-------|--------|
| [0001](0001-dedicated-repo.md) | Dedicated repo `nexus-clip-gnome` | Accepted |
| [0002](0002-gjs-libsoup3-async.md) | GJS / libsoup3 async patterns | Accepted |
| [0003](0003-sse-done-terminator.md) | `data: [DONE]` terminates the stream | Accepted |
| [0004](0004-shortcut-semantics.md) | Shortcut semantics S1 / S2 / S3 | Superseded by 0008 |
| [0005](0005-state-model.md) | State model: LIFO + FIFO + history, tree-ready | Accepted |
| [0006](0006-active-preset-first-key.md) | Active preset = first key | Superseded by 0008 |
| [0007](0007-streaming-default-off.md) | Streaming default off | Accepted |
| [0008](0008-configurable-shortcuts-and-clipboard-boundary.md) | Configurable shortcuts + explicit system-clipboard boundary | Accepted |
| [0009](0009-no-gtk-in-shell.md) | Never create GTK widgets in the shell process | Accepted |
| [0010](0010-result-nodes-on-stack.md) | Inference results are nodes on the Nexus stack | Accepted |
| [0011](0011-visual-history-quiet-feedback.md) | Visual history, prompt templates, and quiet feedback | Accepted |
| [0012](0012-super-leader-visible-fifo.md) | One Super leader for AI actions, and a visible FIFO | Accepted |
| [0013](0013-audited-text-and-safe-provenance.md) | Audited text intake, explicit mirroring, and leak-free provenance | Accepted |
| [0014](0014-motor-memory-c-v-x.md) | Motor-memory mnemonics: C collects, V writes, X moves | Accepted |
| [0015](0015-queue-by-nature-session-cache.md) | Queue by nature (opt-out) and session cache | Accepted |
| [0016](0016-zipper-tape-rpn-super-cv.md) | Zipper tape, symmetrical Super+C/V/Ctrl+C, and RPN combine-back | Accepted |
| [0017](0017-internal-module-api-gateway-delegation-and-led.md) | Internal module API, gateway L2 cache delegation, and LED feedback | Accepted |
