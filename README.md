# NEXUS CLIP — CONTRATO TÉCNICO, TERMOS DE USO E POLÍTICA DE DADOS

> Este é o documento normativo único do projeto. Documentação histórica
> (`docs/`, changelogs, estudos) não integra este contrato.
> Palavras normativas: **DEVE**, **NÃO DEVE**, **PODE**.
> Estado: `[EXISTE]` implementado · `[CONTRATO]` obrigatório · `[PROPOSTO]` especificado.

---

## 1. ESCOPO E PARTES

1.1 **Extensão** (`nexus-clip@bbanho`): UI no GNOME Shell, atalhos globais e ponte
com o clipboard do sistema. Roda dentro do processo do compositor, sem sandbox.

1.2 **Motor local** `[PROPOSTO]`: processo separado do shell, dono do estado
(config, fila de prompts, buffer de entrada, histórico) e executor declarativo de
pipelines. PODE ser empacotado como Flatpak ou serviço de usuário.

1.3 **Agente**: processo que roda no Linux **ao lado do usuário**, fora da
extensão e fora do sandbox do motor. NÃO possui confiança implícita. Acessa o
motor apenas pelo protocolo público, com as capacidades concedidas pelo usuário.

1.4 **Endpoint de inferência**: serviço compatível com `/v1/chat/completions`
configurado pelo usuário. O operador desse serviço é um terceiro distinto.

1.5 **Fora de escopo como superfície de integração**: CLI de terminal e
harnesses genéricos. O contrato é a UI do shell + protocolo local estruturado
(Unix socket/D-Bus); nenhuma dessas camadas recebe privilégio por existir.

---

## 2. POLÍTICA DE DADOS

### 2.1 Dados armazenados localmente

- **DEVE** armazenar em diretório do usuário (`$XDG_CONFIG_HOME/nexus-clip`,
  `$XDG_DATA_HOME/nexus-clip`, `$XDG_RUNTIME_DIR/nexus-clip`) com permissões de
  arquivo restritas ao dono (`0600`/`0700`).
- Configuração: endpoint, modelo, atalhos, prompts, slots e pipelines.
- Conteúdo: itens da fila de prompts, itens do buffer de entrada, histórico
  append-only e log de auditoria local.
- Proveniência **NÃO DEVE** armazenar payload textual; somente UUID, hash,
  contadores e metadados mínimos.
- Retenção é escolha do usuário: limpeza/purga só por ação explícita.

### 2.2 Clipboard do sistema

- O clipboard é **fronteira volátil**, não armazenamento.
- Leitura **PODE** ocorrer para exibir o clip atual na UI ou em ação explícita de
  captura. O conteúdo lido **NÃO DEVE** ser persistido automaticamente.
- Escrita **DEVE** ocorrer apenas por exportação explícita (atalho, botão ou
  salvar edição do campo do clip). Inferência e importação **NÃO DEVEM** escrever
  no clipboard do sistema.

### 2.3 Rede e terceiros

- O software **NÃO DEVE** ter telemetria, analytics, coleta remota ou chamadas de
  rede não configuradas pelo usuário.
- A única chamada de rede padrão é ao endpoint de inferência configurado,
  contendo o conteúdo necessário (texto do item + prompt) para produzir a resposta.
- Dados enviados ao endpoint estão sujeitos à política do operador desse endpoint;
  o usuário **DEVE** ser informado disso na UI.
- Pipelines com fontes externas (mail, crons, arquivos, bus) **DEVEM** ser opt-in
  e declarar explicitamente origem, escopo de leitura e destino.
- Segredos/API keys **NÃO DEVEM** ser logados nem incluídos em respostas de erro.

### 2.4 Logs

- Logs locais **NÃO DEVEM** conter conteúdo de clipboard, prompts ou respostas
  por padrão. Podem conter timestamp, operação, contagem, UUID/hash e código de erro.

### 2.5 Exercício de direitos

- O usuário **PODE** exportar e apagar todos os dados locais sem depender de rede.
- Não há conta, cadastro ou coleta pelo autor do projeto.

---

## 3. MODELO DE PRIVILÉGIO E SEGURANÇA

### 3.1 Padrão sem confiança (e limites de garantia)

- Alvo: por padrão, um processo/worker sem acesso ao sistema de arquivos e sem
  `GNU coreutils` ou comandos não essenciais **NÃO DEVE** conseguir ler, gravar ou
  executar nada nos arquivos do usuário.
- O ambiente padrão de execução **NÃO DEVE** oferecer `sh`, `bash`, `ping`, `nc`,
  `curl`, `wget` ou equivalentes. Apenas o binário permitido da tarefa e
  bibliotecas de runtime.
- Saída descartada de comando/worker **DEVE** ir para fluxo de dados controlado
  (stdout capturado ou `/dev/null`), nunca para um shell interpretador.
- **Ceticismo obrigatório:** essas garantias **NÃO** são fornecidas pela extensão,
  pelo protocolo ou por config. Só valem se impostas por isolamento do SO
  (usuário dedicado, namespace/sandbox, container/VM). A extensão roda dentro do
  gnome-shell com todos os privilégios do usuário logado; ela não é barreira de
  segurança contra código que já executa nesse usuário.

### 3.2 Prompt não é comando

- Conteúdo de clipboard, prompt, resposta de LLM e payload de fila são **dados
  não confiáveis**.
- Prompt **NÃO DEVE** ser convertido em comando, script, chamada de shell ou
  execução de binário arbitrário.
- Se um worker for acionado por prompt malicioso, o pior caso **DEVE** ser:
  consumir CPU/tempo dentro do limite, produzir texto ou tentar uma operação
  negada pelo sandbox. **NÃO DEVE** ler arquivos do usuário, abrir socket de rede
  ou executar comando arbitrário.

### 3.3 Protocolo local

- Comunicação **DEVE** usar Unix socket em `$XDG_RUNTIME_DIR` com `0600` e
  verificação de credenciais do peer (`SO_PEERCRED`), ou D-Bus com política de
  sender e identificação de app. **NÃO DEVE** escutar em TCP/`0.0.0.0`.
- Capacidades separadas: `enqueue` ≠ `read` ≠ `export` ≠ `execute` ≠ `admin`.
- Toda requisição **DEVE** ter validação de schema, limite de tamanho, rate limit
  e confirmação para operações destrutivas/exportação.
- **Ceticismo obrigatório:** `SO_PEERCRED` autentica UID/PID, não "app confiável".
  Processo local rodando como o mesmo usuário consegue, em princípio, ler os
  arquivos de estado, conectar no socket e reproduzir a requisição; D-Bus de
  sessão também é acessível ao mesmo usuário. Separar capacidades de forma forte
  exige isolamento do SO (usuário/UID distinto, sandbox sem acesso ao host ou
  portal que atribua identidade de app). Sem isso, "capability" é política de
  contrato, não fronteira de segurança.
- Um `nc` local só consegue enviar bytes; ele **NÃO DEVE** obter privilégio além
  da capacidade que o protocolo/socket conceder. Falha de parse, ausência de auth
  ou capability "execute" no servidor são violações deste contrato. Contra o
  mesmo UID hostil fora de sandbox, o protocolo sozinho não é garantia.

### 3.4 Convenções de diretório

- Binários de sistema do pacote: `/usr/bin/` (comandos voltados ao usuário).
- Daemons/helpers internos: `/usr/libexec/nexus-clip/` (não devem ficar em
  `/usr/bin`).
- Estado/dados do sistema, se houver serviço: `/var/lib/nexus-clip/`.
- Runtime: `/run/nexus-clip/` (sistema) ou `$XDG_RUNTIME_DIR/nexus-clip/` (usuário).
- Config do usuário: `~/.config/nexus-clip/`; dados: `~/.local/share/nexus-clip/`.
- Nada **DEVE** ser instalado em `$HOME` por padrão quando houver modo de pacote.

### 3.5 Sandbox de worker/agente em camadas (mise → gVisor → VM)

**Camada 1 — mise (Landlock + seccomp), somente para comandos confiáveis de
baixo risco.** `mise exec`/`mise run` aplicam negação de leitura/escrita/rede/
ambiente com `--deny-all` e allowlists. Limites que impedem tratá-lo como
container seguro:

- NÃO é runtime de container nem VM; é filtro no mesmo kernel (Landlock/seccomp).
  Kernel bug/exploit continua fora do escopo do sandbox.
- `--deny-all` **não é acesso zero**: `/usr`, `/lib`, `/lib64`, `/bin`, `/sbin`,
  `/etc`, `/dev`, `/proc`, `/sys`, `/tmp`, `/nix`, `/snap`, `/home/linuxbrew`
  permanecem legíveis; `/tmp` e `/dev` graváveis (`#implicit-access`). Com `/usr`
  legível, não há garantia de ausência de GNU utils/executáveis por si só.
- `--deny-all` **não liga** `--deny-unix`: sockets Unix (ssh-agent, gerenciador de
  senhas, D-Bus de sessão, socket de Docker/Podman) seguem alcançáveis salvo
  `--deny-unix`/`--allow-unix` (Landlock Linux 7.1+).
- `--deny-net` não filtra por host; `--allow-net=<host>` não existe em Linux.
- O próprio mise carrega config, instala ferramentas e roda hooks **fora** do
  sandbox. A doc de segurança avisa: agente que edita `mise.toml` confiável pode
  ter novo hook executado fora do sandbox no próximo `mise run`/`cd`; ligar
  `paranoid = ["config"]` para exigir aprovação. Flags só valem quando o comando
  passa pelo mise; execução direta do agente não é contida.
- Referência: https://mise.jdx.dev/sandboxing.html (`#implicit-access`, `#linux`)
  e https://mise.jdx.dev/security.html (configuration trust, paranoid mode).

**Camada 2 — gVisor (`runsc`) para agente/código não confiável.** gVisor é um
kernel de aplicação em userspace (Sentry em Go) que intercepta syscalls; Gofer
medeia o filesystem; `runsc` é runtime OCI (Docker/containerd/Kubernetes). Não é
filtro de syscall nem VM: é uma terceira abordagem que reduz a exposição ao kernel
host contra exploits de kernel. Ainda assim:

- continua rodando sobre o kernel host (plataforma KVM/ptrace/systrap) e sobre o
  Gofer; vulnerabilidades no Sentry/Gofer/plataforma existem;
- não protege contra side-channels de hardware; limitação de CPU/memória depende
  de cgroups; política de rede precisa ser aplicada no container;
- a própria doc diz que "sandbox não substitui arquitetura segura": se o rootfs
  monta `$HOME`, se há rede liberada ou socket host passado por bind, o código
  dentro do sandbox acessa isso normalmente;
- compatibilidade Linux incompleta e overhead em syscalls; não é grátis;
- precisa ser configurado com rootfs mínimo/read-only, sem bind de `$HOME` nem
  runtime sockets, sem rede (ou proxy policy), sem capabilities, usuário não-root,
  limites de cgroup e, idealmente, filesystem sem acesso direto (Gofer).
- Referências: https://gvisor.dev/docs/ (Sentry/Gofer/runsc) e
  https://gvisor.dev/docs/architecture_guide/security/ (limites, side channels,
  "não é VM", "sandbox não substitui arquitetura segura").

**Camada 3 — VM/microVM ou usuário dedicado para o maior risco.** Para executar
código arbitrário gerado por LLM/agente sem confiar que uma falha do kernel host
ou do gVisor seja contida, a fronteira deve ser VM/microVM (ex.: KVM/Kata/
Firecracker) ou outra máquina; ou, no mínimo, agente em UID/usuário de sistema
diferente sem grupos extras, sem posse dos arquivos do usuário. Se o agente roda
"ao lado do usuário" com o mesmo UID e sem sandbox, o contrato NÃO pode prometer
que ele não lê os arquivos do usuário: nesse ponto a garantia é só detecção/
auditoria, não prevenção.

**Regra de uso:** pipelines declarativas do Nexus (sem shell) são confiáveis por
construção e não precisam de container; comandos/tarefas com binários externos
usam mise com allowlist; código de agente/ferramenta gerado dinamicamente só roda
em gVisor com rootfs mínimo sem bind do host, ou em VM. Flatpak da extensão/
motor não substitui essas camadas e não isola processos do mesmo UID fora do app.

Verificado localmente: `mise 2026.12.12` (kernel `7.3.4-300.fc45.x86_64`),
`bwrap`, `podman` e `docker` presentes; `runsc` não verificado nesta sessão.
`gVisor` **não** foi instalado nem testado aqui; a análise acima é de contrato e
documentação oficial.

---

## 4. TERMOS DE USO RESUMIDOS

4.1 Software fornecido "como está", sem garantia; projeto é prova de conceito.

4.2 O usuário é responsável por: endpoint/modelo configurado, conteúdo enviado,
credenciais, pipelines e fontes externas conectadas, e conformidade com a política
do provedor de inferência.

4.3 É vedado usar o software para: exfiltrar dados de terceiros sem autorização,
executar código arbitrário a partir de prompt/config, contornar permissões do
sistema, ou operar o motor como serviço exposto em rede.

4.4 Mudanças de contrato são versionadas com `configVersion`; configurações
incompatíveis **DEVEM** falhar com migração explícita, não silenciosa.

4.5 Limitação de responsabilidade: o autor não responde por perda de dados,
vazamento via endpoint de terceiro, ou dano decorrente de pipeline/agente
configurado pelo usuário fora dos limites deste contrato.

---

## 5. FEATURES ESPECIFICADAS (EM TERMOS DESTE CONTRATO)

### F-01 — Painel único incorporado ao shell
- `[CONTRATO]` Um painel St/Clutter pesquisável e navegável por teclado mostra
  todo o estado (clip atual, fila de prompts, buffer de entrada, histórico,
  prompts, atalhos).
- `[CONTRATO]` Uma única camada de escrita de UI; mudanças de layout não criam
  novos privilégios.
- **Dados:** somente leitura do estado local; nenhuma coleta remota.
- **Segurança:** sem GTK dentro do shell (evita deadlock Wayland).

### F-02 — Clip do sistema no topo, fila da extensão em seguida
- `[CONTRATO]` Exibir somente o conteúdo atual do clipboard (volátil) seguido da
  fila de prompts da extensão. Não criar histórico global do clipboard do sistema.
- **Dados:** leitura assíncrona; não persistir automaticamente.
- **Segurança:** leitura não conta como exportação.

### F-03 — Edição rápida de clip e fila
- `[CONTRATO]` Edição inline com salvar/cancelar; salvar edição do clip do
  sistema é exportação explícita; salvar item da fila altera apenas estado local.
- **Dados:** alteração local com auditoria de operação (sem payload no log).

### F-04 — Abas de conteúdo, atalhos e prompts especiais
- `[CONTRATO]` Abas: Sistema, Fila, Buffer de entrada, Histórico, Prompts,
  Atalhos. Criar/remover prompt especial e atalho sem abrir processo externo.
- **Segurança:** alteração de atalho valida conflito com o GNOME antes do grab.

### F-05 — Informação e limpeza
- `[CONTRATO]` Exibir profundidade da fila, item em execução e último status;
  limpar fila/remover item/purgar histórico somente com confirmação explícita.
- **Dados:** usuário controla retenção; histórico permanece append-only por padrão.

### F-06 — Captura para fila: `Super+C`
- `[CONTRATO]` Lê o clipboard atual e insere na fila da extensão, sem inferência
  e sem escrever de volta no clipboard.
- **Segurança:** captura é ação iniciada pelo usuário.

### F-07 — Captura para buffer de entrada: `Super+Alt+C`
- `[CONTRATO]` Lê o clipboard atual e insere no topo do buffer de entrada;
  opcionalmente dispara o prompt selecionado.
- **Segurança:** conflito de keybinding detectado; falha de grab notifica e não
  derruba a extensão.

### F-08 — Processar com prompt selecionado: `Super+número`
- `[CONTRATO]` Aplica o prompt especial do slot ao topo do buffer e insere o
  resultado no topo; slot inexistente é erro, não comando implícito.
- `[CONTRATO]` `Super+1..9` pertencem ao GNOME (workspaces); usar preferencialmente
  o líder `Super+\` + número ou modificador livre verificado.
- **Segurança:** prompt é dado; não executa comando.

### F-09 — Colar rápido: `Super+V`
- `[CONTRATO]` Aplica o último prompt usado ao topo e disponibiliza o resultado
  como exportação explícita para o clipboard do sistema; a UI informa que a colagem
  no app focado é feita pelo usuário (Wayland não permite injeção global confiável
  sem compositor/portal).
- **Dados:** escreve no clipboard somente após essa ação explícita.

### F-10 — Novos atalhos especiais
- `[CONTRATO]` Atalhos extras declarados em config; registro falho é reportado e
  revertido; nenhum atalho rouba combinação do sistema em silêncio.

### F-11 — Ajustes de lógica do buffer/fila
- `[CONTRATO]` Parâmetros ajustáveis em config: ordem de inserção, tamanho máximo,
  comportamento ao estourar, pop automático, serialização da fila.
- **Dados:** limites configuráveis; nunca descartar conteúdo sem registrar a ação.

### F-12 — Configuração em XML
- `[CONTRATO]` Schema GSettings XML permanece estável e tipado (endpoint, modelo,
  modo, limites). Alterar XML exige recompilar schema e reinstalar.
- `[CONTRATO]` XML não é usado como banco de configuração em runtime.

### F-13 — Agente reescreve a própria configuração
- `[CONTRATO]` Config dinâmica em JSON versionado, validado por schema e escrito
  atomicamente, com backup e `configVersion`; a extensão recarrega em quente.
- `[CONTRATO]` Campos permitidos são declarativos (atalhos, prompts, pipelines,
  limites). JS, shell, caminhos arbitrários ou "comando" livre são proibidos.
- **Segurança:** agente é cliente local não confiável; escrever config não concede
  `execute` nem acesso a arquivos fora das allowlists.

### F-14 — Pipelines com dados locais/enriquecidos via Nexus
- `[CONTRATO]` Executar consultas/pipelines declarativas sobre resultados locais e
  gateway `/v1` sem tocar no clipboard do sistema; exportação continua passo
  explícito separado.
- **Dados:** operações passo a passo; cache de embedding e no-op por checksum
  PODEM evitar chamadas de rede, registrando apenas hash/contagem.
- **Segurança:** pipeline não tem shell; só conectores allowlisted.

### F-15 — Barramento local e integração por portal
- `[CONTRATO]` Motor separado como fonte de verdade; extensão é UI fina; agentes
  e apps sandbox conversam por Unix socket/D-Bus com capabilities.
- `[CONTRATO]` Clientes Flatpak acessam via portal/broker; extensão do shell não é
  sandboxável e não deve ser tratada como barreira contra código nativo do shell.
- `[CONTRATO]` Como o agente roda ao lado do usuário, o isolamento real DEVE vir
  de UID distinto, gVisor/runsc ou VM; o socket/capability só é fronteira quando
  o processo atacante está fora do alcance dos arquivos/sockets do UID do usuário.

### F-16 — Empacotamento Flatpak
- `[CONTRATO]` Motor/cliente PODE ser Flatpak; UI do shell e atalhos globais exigem
  a extensão companheira. Flatpak isola por app, não isola processos do mesmo UID
  fora do sandbox.
- **Segurança:** portais e versões suportadas devem ser validados antes de
  prometer integração.

### F-17 — Ganchos de userland modular
- `[CONTRATO]` Ganchos opt-in para usuário de sistema/grupos, ostree imutável,
  virtualização, crons e mail como fontes/consumidores de pipeline.
- `[CONTRATO]` Nenhum gancho eleva privilégio da extensão no shell; cada um declara
  permissão, escopo e consentimento explícito.

### F-18 — Ameaça de processo local (`nc` incluso)
- `[CONTRATO]` `nc`/processo local só interage com o que o socket/protocolo expõe;
  não há escuta TCP, string de comando, ou capability ampla por padrão.
- `[CONTRATO]` Violação = servidor aceitar operação sem auth/schema, expor
  `execute`, permitir leitura de arquivo arbitrário ou aceitar payload sem limite.
- `[CONTRATO]` Mesmo com protocolo correto, `nc` do mesmo UID pode ler estado e
  conectar no socket; a defesa contra isso exige sandbox/UID/VM, não apenas
  validação de schema ou peer credentials. Prompt malicioso que "pensa" ter
  acionado backdoor só produz efeito permitido se o sandbox negar rede, shell e
  arquivos; se há ferramenta de execução, ela DEVE estar em gVisor/VM com stream
  de saída controlado (ex.: `/dev/null` ou resposta do broker), sem host FS/rede.

---

## 6. EXCLUSÕES DESTE CONTRATO

- CLI de terminal como interface de integração ou execução de comandos.
- Harness genérico com privilégios sobre o desktop.
- Histórico global automático do clipboard do sistema.
- Escrita implícita no clipboard por inferência/import.
- Execução de shell/JS a partir de prompt ou configuração.
- Controle global de mouse/teclado (computer-use) como requisito da extensão.
- Inferência de "matemática" simbólica/RPN como modelo obrigatório: o pipeline é
  apenas lista declarativa de transformações de dados.
