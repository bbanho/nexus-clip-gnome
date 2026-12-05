# Tarefas pendentes — nexus-clip-gnome (flag secundária: WOP)

Este arquivo lista as tarefas por fazer no repositório `nexus-clip-gnome` da stack
NEXUS. Cada item marcado como WOP deve ser concluído antes da integração.

## Pendências (flag WOP)

- [ ] Instalar hook pre-commit (PRE-COMMIT: arquivos nao rastreados detectados (NAO entrarao no commit):
  meta/nexus-stack-deps.yaml
  meta/tarefas-WOP.md
  scripts/nexus_stack_deps.py
PRE-COMMIT: ponto de retorno = safety/2026-11-24-pre-integracao)
- [ ] Instalar usage: nexus_stack_deps.py [-h] [--check] [--manifest MANIFEST] [--repo REPO]

Aviso de dependências cruzadas da stack NEXUS antes de cada commit. Quando o
repositório atual declara dependência de outro repositório nexus* que está
atrasado (não contém a revisão esperada), o hook informa que as mudanças
precisam ser adaptadas e realinhadas antes da integração. Comportamento: -
AVISADOR por padrão: imprime avisos e sai com 0 (não bloqueia o commit). -
Defina NEXUS_STACK_DEPS_BLOCK=1 para rejeitar o commit quando houver atraso.
Hook (instale em .githooks/pre-commit de cada repo nexus*):
NEXUS_STACK_DEPS_BLOCK=1 python3 scripts/nexus_stack_deps.py --check
Configuração: meta/nexus-stack-deps.yaml (lista de repos da stack e suas
dependências cruzadas, com a revisão esperada de cada dependência).

options:
  -h, --help           show this help message and exit
  --check              executa a verificação de dependências
  --manifest MANIFEST
  --repo REPO          caminho do repositório atual (padrão: diretório atual)
- [ ] Declarar dependências cruzadas em 
- [ ] Verificar checkouts locais das dependências (, etc.)
- [ ] Realinhar dependências atrasadas antes de integrar
- [ ] Executar suíte de testes antes de push
- [ ] Revisar branches e remotos antes de promover para main

## Como ativar

``\bash
git config core.hooksPath .githooks
chmod +x .githooks/pre-commit scripts/nexus_stack_deps.py
``
O hook é isolado ao worktree (não altera  compartilhado).

---
Flag secundária: WOP
