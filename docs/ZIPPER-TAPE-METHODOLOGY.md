# Metodologia e Arquitetura do Zipper Tape (`ADR-0016`): Unificação Algébrica, Ergonomia Motora e Verificação Multi-Observador no `nexus-clip-gnome`

**Status:** Normativo para a arquitetura do `nexus-clip-gnome` (ramo `feat/shortcut-wizard`, `ADR-0016`).  
**Escopo:** Síntese teórica, formalização algébrica, ergonomia de memória muscular (`Super+C` / `Super+V` / `Super+Ctrl+C`), engenharia de fronteiras puras/impuras, matriz completa de rastreabilidade (**código ↔ testes ↔ regras AST ↔ invariantes ↔ ADRs**) e articulação com o corpus metodológico do ecossistema NEXUS.  
**Aderência de notação:** Este documento segue estritamente [`nexus-meta/docs/latex/NOTACAO-CANONICA.md`](../../nexus-meta/docs/latex/NOTACAO-CANONICA.md) e [`nexus-meta/docs/latex/nexus-math-base.tex`](../../nexus-meta/docs/latex/nexus-math-base.tex): nunca utiliza `$T$` ou `$L$` nus em expressões matemáticas, distingue tempo causal discreto $k \in \mathbb{N}$ de tempo físico $t \in \mathbb{R}_{\ge 0}$, e emprega $\ell_0..\ell_3$ para níveis de representação.

> **Distinção epistêmica (o que é fato verificado vs. analogia estrutural):**
> - **Verificado mecanicamente:** todas as assinaturas de funções, tipos de dados, 150 testes em `node --test`, `node --check`, `glib-compile-schemas --strict`, `ast-grep scan` (0 achados) e `gjs -m tests/gjs-store-smoke.mjs` executados pelo portão `make check`.
> - **Analogia estrutural:** a correspondência entre a fita Zipper $\mathcal{Z} = (\alpha, c, \beta, d)$ e a lei de tradução bidirecional de `SPEC-ALGEBRA-TRADUCAO-NEXUS.md`, bem como a aplicação do critério $\operatorname{warrant}(\delta) = |A(\delta)| \ge n_{\min}(r)$ aos portões de verificação de software.
> - **Não-objetivo:** o `nexus-clip-gnome` não ingere dados de clipboard em runtime para o banco `axiodb` (`ADR-049`); o que entra no índice NEXUS (`ingest/nexus-clip-gnome`) é exclusivamente este repositório de código, testes e documentação.

---

## 1. Problema, Ergonomia Motora e Tese de Unificação Algébrica

### 1.1 Fricção de atalhos assimétricos e custo de manutenção
Em interfaces de produtividade assistidas por modelos de linguagem (LLMs) no desktop Linux/Wayland (GNOME Shell), surgem dois problemas acoplados:

1. **Fricção motora e assimetria de atalhos:** combinações como `<Alt><Super>c` ou acordes em duas etapas (`Super+;` seguido de letra) exigem deslocamento assimétrico da mão esquerda, provocando erros de digitação (*typos*) e quebrando a memória muscular consolidada em `Ctrl+C` (coletar) e `Ctrl+V` (depositar).
2. **Multiplicação de máquinas de estado:** quando o sistema tenta suportar simultaneamente (a) um fluxo direto de 1 slot ao estilo Hyprland ($a \mapsto a'$), (b) uma fila FIFO para enriquecimento assíncrono em lote ($ab \to a'b'$), (c) uma pilha LIFO para desfazer/reordenar ($ab \to b'a'$), e (d) operações binárias sobre pares de entradas (como *diff*, *merge* ou aplicação de *prompt* sobre texto), manter três ou quatro estruturas paralelas (`stack` + `fifo` + `rpn`) multiplica transições de estado, caminhos de persistência e superfície de regressão.

### 1.2 Tese: uma única fita Zipper com cabeçote móvel
Em vez de manter máquinas de estado separadas, a `ADR-0016` unifica todo o comportamento em **uma única estrutura algébrica pura**: um **Zipper de Huet** sobre uma fita de slots enriquecíveis em background, dotado de um cabeçote móvel e de uma direção de onda $d \in \{\rightarrow, \leftarrow\}$.

Com isso:
- **`Ctrl+C` / `Ctrl+V`** permanecem 100% intocados para os aplicativos do desktop.
- **`Super+C`** (`tape-collect`, imediatamente ao lado de `Ctrl`) deposita a entrada crua $a$ na fita sem roubar o foco atual e dispara o enriquecimento assíncrono $\mathsf{F}(a) = a'$ em segundo plano.
- **`Super+V`** (`tape-deposit`) emite o slot enriquecido $a'$ sob o cabeçote para o clipboard do sistema e avança 1 passo na direção $d$:
  - Com 1 slot: reproduz exatamente o fluxo direto de 1 slot do Hyprland ($a \mapsto a'$).
  - Com onda $\rightarrow$ (`fwd`): drena em ordem de chegada (**queue $\to$ queue**, $ab \to a'b'$).
  - Com onda $\leftarrow$ (`rev`): drena em ordem reversa (**queue $\to$ stack**, $ab \to b'a'$).
- **`Super+Ctrl+C`** (`tape-tuple`) exporta explicitamente a tupla $(a, a')$ — o dado cru pareado com seu enriquecimento.
- **Double-tap** ($\Delta t \le 320\,\text{ms}$) em `Super+V` inverte a onda ($d \leftrightarrow \bar{d}$); double-tap em `Super+C` (ou `Alt+Super+B`) dobra o cabeçote de volta (*combine-back* RPN) sobre o vizinho esquerdo $[a] \oplus_{\mathrm{op}} [b]$.

---

## 2. Formalização do Modelo Zipper Tape (`ADR-0016`)

### 2.1 Estrutura do Slot e Máquina de Estados
Cada posição da fita armazena um slot $s$ definido pela tupla tipada (implementada em `extension/lib/tape-core.js`):

$$s = (\mathrm{id},\; a,\; a',\; \sigma,\; p,\; \mathrm{op},\; P,\; \Phi,\; t)$$

onde:
- $\mathrm{id}$: identificador único (`slot_...` ou `rpn_...`);
- $a \in \Sigma^+$: texto cru não-vazio (`raw`);
- $a' \in \Sigma^+ \cup \{\bot\}$: texto enriquecido (`enriched`), inicialmente $\bot$;
- $\sigma \in \{\mathrm{queued}, \mathrm{running}, \mathrm{ready}, \mathrm{error}\}$: estado do ciclo de enriquecimento em background;
- $p$: *prompt* opcional associado ao slot;
- $\mathrm{op} \in \{\mathrm{prompt}, \mathrm{diff}, \mathrm{merge}, \mathrm{schema}, \mathrm{glossary}, \bot\}$: operador RPN quando $s$ resulta de um *combine-back*;
- $P = [\mathrm{id}_a, \mathrm{id}_b]$: lista de `parentIds` preservando a linhagem em DAG;
- $\Phi$: vetor `folded` contendo os slots originais antes da dobra, garantindo reversibilidade em $O(1)$ (`unfold`);
- $t \in \mathbb{R}_{\ge 0}$: *timestamp* físico de criação.

```mermaid
stateDiagram-v2
  [*] --> queued: "appendSlot(raw) / combineWithNeighbor(op)"
  queued --> running: "markSlotRunning(id)"
  running --> ready: "setSlotResult(id, enriched)"
  running --> error: "markSlotError(id, err)"
```

### 2.2 O Zipper $\mathcal{Z} = (\alpha, c, \beta, d)$ e seus Invariantes
A fita persistida em `tape.json` (`schemaVersion: 2`) é formalizada por:

$$\mathcal{Z} = (\alpha,\; c,\; \beta,\; d,\; M_{\max})$$

- $\alpha = [s_1, \dots, s_m]$ (`left`): passado à esquerda do cabeçote;
- $c \in S \cup \{\bot\}$ (`cursor`): slot sob o cabeçote;
- $\beta = [r_1, \dots, r_n]$ (`right`): futuro à direita do cabeçote;
- $d \in \{\rightarrow, \leftarrow\}$ (`dir`: `'fwd' | 'rev'`): sentido de avanço da onda após emissão;
- $M_{\max} = 128$ (`maxSlots`): teto determinístico de capacidade.

**Invariantes estruturais mantidos por `normalizeLoadedTape` e `clampTape`:**
1. **Foco não-nulo:** se $|\alpha| + |\beta| > 0$, então $c \neq \bot$ (caso `cursor` falte na carga, promove-se `right.shift()` ou `left.pop()`).
2. **Limite determinístico:** $|\alpha| + \mathbb{I}(c \neq \bot) + |\beta| \le M_{\max}$; excedentes descartam primeiro da extremidade mais antiga ($\alpha.\mathrm{shift}()$), depois de $\beta.\mathrm{pop}()$.
3. **Imutabilidade Copy-on-Write (B-05):** nenhuma primitiva pura muta o objeto $\mathcal{Z}$ de entrada; todas retornam um novo estado normalizado.

```mermaid
flowchart LR
  L["Passado left (a / a')"] --> C["Cabeçote cursor (▶ b' / ◀ b')"]
  C --> R["Futuro right (c· / d·)"]
```

### 2.3 Primitivas Puras e Semântica Operacional

| Primitiva (`tape-core.js` / `rpn-ops.js` / `chord.js`) | Gatilho de Usuário | Transição / Regra Operacional |
|---|---|---|
| `appendSlot(Z, raw, {prompt})` | `Super+C` (`tape-collect`) | Se $c = \bot$, define $c \leftarrow s$; senão, anexa $s$ ao fim de $\beta$ **sem roubar o cursor**. Enfileira enriquecimento assíncrono. |
| `consumeCursor(Z, {mode:'enriched'})` | `Super+V` (`tape-deposit`) | **Só emite se $\sigma = \mathrm{ready}$ e $a' \neq \bot$** (nunca bloqueia nem avança sobre `queued`/`running`). Emite $a'$ e move $c$ de $\delta = +1$ (se $d = \rightarrow$) ou $\delta = -1$ (se $d = \leftarrow$) quando há vizinho na direção. |
| `consumeCursor(Z, {mode:'tuple'})` | `Super+Ctrl+C` (`tape-tuple`) | Emite explicitamente `${raw}\n---\n${enriched}` para o clipboard do sistema. |
| `moveCursor(Z, delta)` | Interno / navegação | Desloca o foco $\delta$ passos entre $\alpha$ e $\beta$ preservando a ordem total da fita. |
| `flipDir(Z)` | Double-tap `Super+V` ($\le 320\,\text{ms}$) ou `Super+;` → `F` | Alterna $d: \rightarrow \;\leftrightarrow\; \leftarrow$ sem alterar $\alpha, c, \beta$. |
| `createChordDetector({windowMs:320, now})` | `Super+C` / `Super+V` | Detector puro de *double-tap* com relógio injetado (`now`), permitindo testes 100% determinísticos sem `setTimeout`. |
| `combineWithNeighbor(Z, op, {keepPair})` | Double-tap `Super+C` ou `Alt+Super+B` ou `Super+;` → `B` | Consome o vizinho esquerdo $a = \alpha.\mathrm{pop}()$ (ou lê sem consumir se `keepPair`) e o cursor $b = c$, criando $s_{\mathrm{rpn}}$ com `parentIds: [a.id, b.id]` e `folded: [a, b]`. |
| `composeOpPayload(opId, slotA, slotB)` | Seleção em `RPN_OPS` (`p, d, m, s, g`) | Constrói `{op, prompt, input}`: para `prompt`, usa conteúdo de $A$ como `system` e $B$ como `input`; para `diff`/`merge`/`schema`/`glossary`, usa o *prompt* canônico do operador sobre `--- A --- ... --- B --- ...`. |
| `unfold(Z)` | `Alt+Super+Z` (`tape-unfold`) | Restaura em $O(1)$ os slots originais guardados em `cursor.folded` para $(\alpha, c)$. |
| `visibleWindow(Z)` | Chip de status no HUD | Formata a vizinhança imediata do cabeçote, ex.: `a' · [▶ b'] · c·` ou `a' · ◀[op:diff]─ [▶ b·]`. |
| `migrateStackToTape(stackState)` | `loadTape` (fallback v1 → v2) | Converte `stack.json` (mais novo primeiro) para ordem cronológica na fita, preservando `kind === 'result'` como `ready`. |

### 2.4 Persistência Segura (`store-io.js`)
`loadTape` lê `tape.json` (`schemaVersion: 2`). Se o arquivo **não existir**, aplica fallback automático para `stack.json` via `migrateStackToTape`. Se `tape.json` existir com **JSON corrompido**, retorna `emptyTape()` de forma segura sem sobrescrever nem mascarar a falha (invariante `CP-07`).

---

## 3. Articulação com o Corpus Metodológico NEXUS

O desenho do `nexus-clip-gnome` não é isolado: ele materializa, em escala de extensão GNOME/ESM, cinco princípios formais documentados no meta-repositório `nexus-meta`.

### 3.1 Quadro de Correspondência Conceitual

| Conceito no `nexus-clip-gnome` (`ADR-0016`) | Documento de Referência em `nexus-meta` | Relação (Fato vs. Analogia) |
|---|---|---|
| **Fita única $\mathcal{Z}$ com leitura bidirecional ($d \in \{\rightarrow, \leftarrow\}$)** | [`SPEC-ALGEBRA-TRADUCAO-NEXUS.md`](../../nexus-meta/docs/SPEC-ALGEBRA-TRADUCAO-NEXUS.md) | **Analogia estrutural:** assim como a spec de tradução fixa uma única tabela `ID ↔ NEXUS` lida em dois sentidos sem duplicar adaptadores, o Zipper mantém uma única fita lida em `fwd` (FIFO) ou `rev` (LIFO) sem duplicar máquinas de estado. |
| **Portão com 5 observadores independentes** | [`nexus-math-base.tex`](../../nexus-meta/docs/latex/nexus-math-base.tex) (`warrant`) & [`CONSTRAINTS.md`](../CONSTRAINTS.md) | **Verificado:** $\operatorname{warrant}(\delta) = |A(\delta)| \ge n_{\min}(r)$ exige observadores independentes. `make check` combina: (1) `node --test` (150 testes), (2) `node --check`, (3) `glib-compile-schemas --strict` (ferramenta externa GNOME), (4) `ast-grep scan` (motor AST externo em `rules/*.yml`) e (5) `gjs -m tests/gjs-store-smoke.mjs` (runtime GJS real). |
| **Fronteira negativa de clipboard e reversibilidade $O(1)$** | [`ENVELOPE-DE-REVERSIBILIDADE.md`](../../nexus-meta/docs/ENVELOPE-DE-REVERSIBILIDADE.md) | **Verificado:** define-se o conjunto negado $N$ (escrita implícita no clipboard do sistema) e admite-se apenas $A = U \setminus N$ (`copy-top`, `mirror-import`, `tape-deposit`, `tape-tuple`, HUD `Enter`/`Copiar`). `unfold` garante reversibilidade $O(1)$ de dobras RPN, e `scripts/configure-gnome-super-v.sh` é estritamente opt-in. |
| **Desenvolvimento em fatias TDD com orçamento $< 90\,\text{s}$** | [`METODO-VERIFICACAO-VIGENTE.md`](../../nexus-meta/docs/METODO-VERIFICACAO-VIGENTE.md) | **Verificado:** as 3 fatias da `ADR-0016` (núcleo puro, persistência/migração, ergonomia/shell) foram implementadas em ciclo Red→Green→Refactor com `make check` rodando em $\approx 1\,\text{s}$. |
| **Separação de fronteira Engine × Clip × OTD** | [`ADR-049-NEXUS-CLIP-OTD-LIMITES.md`](../../nexus-meta/docs/ADR-049-NEXUS-CLIP-OTD-LIMITES.md) & [`CLIP_NEXUS_HIPER_AGENTE.md`](../../nexus-meta/docs/CLIP_NEXUS_HIPER_AGENTE.md) | **Verificado:** o engine NEXUS não lê clipboard em runtime nem `ingest_queue` recebe payloads do usuário; apenas o repositório de código/docs é indexado em `ingest/nexus-clip-gnome`. |

### 3.2 Conformidade com a Notação Canônica (`NOTACAO-CANONICA.md`)
- Nenhum símbolo `$T$` ou `$L$` nu é usado para tempo, tier ou nível.
- Níveis de abstração do índice NEXUS são grafados como $\ell_0..\ell_3$ (correspondendo aos rótulos operacionais `L0..L3` do engine).
- Passo causal discreto usa $k \in \mathbb{N}$; janela temporal física usa $t \in \mathbb{R}_{\ge 0}$ ($320\,\text{ms}$).

---

## 4. Matriz Completa de Rastreabilidade (Código ↔ Testes ↔ Regras AST ↔ Invariantes ↔ ADRs)

```mermaid
flowchart TD
  P["Núcleo Puro ESM (node --test)"] --> A["Adaptadores IO / GSettings (store-io.js, config.js)"]
  A --> S["Casca GJS / GNOME Shell (store.js, v1client.js, hud.js, actions.js)"]
  G1["ast-grep (rules/*.yml)"] -.-> P
  G1 -.-> S
  G2["glib-compile-schemas --strict"] -.-> S
  G3["gjs-store-smoke.mjs"] -.-> A
```

### 4.1 Mapeamento Integral dos Módulos

| Artefato (`extension/lib/` e suporte) | Camada | Símbolos-chave | Testes Automatizados | Regras AST (`rules/*.yml`) | Invariantes (`B-*` / `CP-*`) | ADRs |
|---|---|---|---|---|---|---|
| `tape-core.js` | Pura | `emptyTape`, `appendSlot`, `consumeCursor`, `combineWithNeighbor`, `unfold`, `flipDir`, `moveCursor`, `visibleWindow`, `migrateStackToTape` | `tests/tape-core.test.js` | `no-gi-in-pure-modules.yml` | `B-05`, `CP-06`, `CP-07` | `0016` |
| `rpn-ops.js` | Pura | `RPN_OPS`, `findRpnOp`, `cycleRpnOp`, `composeOpPayload` | `tests/rpn-ops.test.js` | `no-gi-in-pure-modules.yml` | `B-05` | `0016` |
| `chord.js` | Pura | `createChordDetector` | `tests/chord.test.js` | `no-gi-in-pure-modules.yml` | — | `0016` |
| `store-core.js` | Pura | `pushNode`, `pushResult`, `enqueue`, `dequeue`, `removeNode` | `tests/store-core.test.js` | `no-gi-in-pure-modules.yml` | `B-05`, `CP-06`, `CP-07` | `0005`, `0010` |
| `store-io.js` | Adapter IO | `loadStack`, `saveStack`, `loadFifo`, `saveFifo`, `loadTape`, `saveTape`, `loadHistory`, `appendHistory` | `tests/store-node.test.js` | `no-gi-in-pure-modules.yml` | `CP-07`, `CP-16` | `0005`, `0016` |
| `store.js` | GJS/Gio | `createGioStore` (inclui `loadTape`/`saveTape`) | `tests/gjs-store-smoke.mjs` | `no-gtk-in-shell.yml`, `no-node-builtin-in-gjs.yml` | `B-06`, `CP-01` | `0005`, `0009`, `0016` |
| `shortcuts.js` | Pura | `MODES`, `MODE_LABELS`, `DEFAULTS`, `canonicalAccel`, `registrationList` | `tests/shortcuts.test.js` | `no-gi-in-pure-modules.yml` | `B-07`, `CP-04`, `CP-05`, `CP-10` | `0004`, `0008`, `0014`, `0016` |
| `command-keys.js` | Pura | `COMMAND_KEYS` (`b`, `f`, `c`, `v`, `x`…), `COMMAND_ACCEL_DEFAULT` | `tests/command-keys.test.js` | — *(ver §4.2)* | `CP-03`, `CP-08` | `0012`, `0014`, `0016` |
| `config.js` | Adapter | `loadShortcuts`, `saveShortcuts`, `loadApiConfig`, `registrationSignature` | `tests/config.test.js` | `no-gi-in-pure-modules.yml` | `CP-10`, `CP-11` | `0006`, `0008` |
| `history-core.js` | Pura | `parseHistory`, `recentClips`, `filterHistory` | `tests/history-core.test.js` | `no-gi-in-pure-modules.yml` | `CP-16`, `CP-19` | `0011`, `0013` |
| `notify-policy.js` | Pura | `shouldNotify`, `formatStatusChip` | `tests/notify-policy.test.js` | `no-gi-in-pure-modules.yml` | `CP-15` | `0011` |
| `pipeline.js` | Pura | Orquestração pura de etapas de inferência/fila | `tests/pipeline.test.js` | — *(ver §4.2)* | `B-05`, `CP-12` | `0015` |
| `prompts.js` | Pura | `PROMPT_TEMPLATES`, busca de modelos | `tests/prompts.test.js` | `no-gi-in-pure-modules.yml` | — | `0011` |
| `provenance.js` | Pura | `buildProvenanceRecord` (UUID + hash + contadores, sem texto cru) | `tests/provenance.test.js` | — *(ver §4.2)* | `B-03`, `CP-19` | `0013` |
| `text-gate.js` | Pura | Validação `NEXUS-TEXT-1\n`, rejeição binária/executável, teto 64 KiB | `tests/text-gate.test.js` | — *(ver §4.2)* | `B-04`, `CP-18` | `0013` |
| `v1core.js` | Pura | `buildMessages`, `buildPayload`, `parseCompletion` | `tests/v1core.test.js` | `no-gi-in-pure-modules.yml` | — | `0002`, `0003` |
| `sse.js` | Pura | `createSseParser`, `createUtf8Decoder` (`[DONE]`) | `tests/sse.test.js` | `no-gi-in-pure-modules.yml` | — | `0002`, `0003` |
| `v1client.js` | GJS/Soup3 | `chat`, `stream` (cancellable + timeout) | `tests/gjs-client-smoke.mjs` | `no-gtk-in-shell.yml`, `no-node-builtin-in-gjs.yml` | `B-06`, `CP-01` | `0002`, `0003`, `0007` |
| `hud.js` | Shell St | `showHistory`, `openCommandBar`, `showCombinePicker`, `getQueueBadge` | `tests/shell-boundary.test.js` | `no-gtk-in-shell.yml`, `clipboard-write-outside-boundary.yml` | `B-02`, `B-06`, `CP-01`, `CP-03`, `CP-15` | `0009`, `0011`, `0012`, `0016` |
| `actions.js` | Shell | `doTapeCollect`, `doTapeDeposit`, `doTapeTuple`, `doTapeCombine`, `doTapeFlip`, `doTapeUnfold`, `doPushProcess`, `doProcess`, `doCopyTop` | `tests/shell-boundary.test.js` | `no-gtk-in-shell.yml`, `clipboard-write-outside-boundary.yml` | `B-01`, `B-02`, `B-05`, `CP-01`..`CP-03`, `CP-12`, `CP-13`, `CP-17`, `CP-20` | `0008`, `0010`, `0012`..`0016` |
| `gschema.xml` | Schema | `hotkey-slot-0..11`, `hotkey-command`, `command-accel`, `queue-badge` | `tests/schema.test.js`, `glib-compile-schemas --strict` | — | `B-07`, `CP-08`, `CP-09` | `0008`, `0012` |
| `scripts/configure-gnome-super-v.sh` | Script opt-in | Libera/configura `<Super>v` no GNOME (não executado automaticamente) | Inspeção manual | — | `B-07` | `0016` |

### 4.2 Transparência sobre Lacunas Medidas
Para manter rigor acadêmico sem maquiagem:
1. **Cobertura de linhas:** `CONSTRAINTS.md` registra explicitamente que a cobertura de linhas não é instrumentada no portão atual (`node --test` sem `--experimental-test-coverage` obrigatório).
2. **Validação em GNOME Shell ao vivo:** `hud.js`, `actions.js` e `prefs.js` dependem de sessão Wayland real para E2E completo (`EVIDENCE.md`).
3. **Lista de `rules/no-gi-in-pure-modules.yml`:** hoje lista 12 módulos puros (incluindo `tape-core.js`, `rpn-ops.js`, `chord.js`); os módulos `command-keys.js`, `pipeline.js`, `provenance.js` e `text-gate.js` são igualmente puros e exercitados por `node --test`, embora ainda não constem na lista `files:` daquela regra específica.

---

## 5. Roteiro de Reaproveitamento Acadêmico e Critérios de Falseabilidade

### 5.1 Mapeamento para Estrutura de Artigo / Monografia

| Seção do Trabalho Acadêmico | Material Fonte neste Documento |
|---|---|
| **1. Introdução & Motivação** | §1 (fricção de atalhos assimétricos, explosão de máquinas de estado, tese da fita única) |
| **2. Fundamentação Teórica** | §2.1–§2.2 (Zipper de Huet $\mathcal{Z} = (\alpha, c, \beta, d)$, máquina de estados do slot, invariantes CoW) |
| **3. Metodologia & Arquitetura** | §2.3–§2.4 + §3 (núcleo puro vs. casca impura, envelope $A = U \setminus N$, garantia multi-observador $\operatorname{warrant}(\delta)$) |
| **4. Implementação & Rastreabilidade** | §4 (matriz completa código ↔ testes ↔ regras AST ↔ invariantes ↔ ADRs) |
| **5. Avaliação & Falseabilidade** | §5.2 (comandos determinísticos reproduzíveis abaixo) |
| **6. Ameaças à Validade** | §4.2 (cobertura de linhas não instrumentada, E2E em Shell ao vivo manual) |

### 5.2 Critérios de Falseabilidade (Comandos Reproduzíveis)

Qualquer afirmação deste documento é imediatamente falseável pelos comandos abaixo:

```bash
# 1. Portão completo (schema + 150 testes Node + sintaxe + GJS smoke + ast-grep)
PATH="/home/linuxbrew/.linuxbrew/bin:$PATH" make -C /var/home/bruno/_dev/repo/nexus-clip-gnome check

# 2. Portão estrutural AST isolado
PATH="/home/linuxbrew/.linuxbrew/bin:$PATH" make -C /var/home/bruno/_dev/repo/nexus-clip-gnome structural

# 3. Runtime GJS real para persistência (tape.json / stack.json)
gjs -m /var/home/bruno/_dev/repo/nexus-clip-gnome/tests/gjs-store-smoke.mjs
```
