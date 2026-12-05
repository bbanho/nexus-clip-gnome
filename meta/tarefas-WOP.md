# Tarefas pendentes — nexus-clip-gnome (flag secundária: WOP)

Este arquivo lista as tarefas por fazer no repositório nexus-clip-gnome da stack
NEXUS. Cada item marcado como WOP deve ser concluído antes da integração.

## Pendências (flag WOP)

- [ ] Instalar hook pre-commit (`.githooks/pre-commit`)
- [ ] Instalar `scripts/nexus_stack_deps.py`
- [ ] Declarar dependências cruzadas em `meta/nexus-stack-deps.yaml`
- [ ] Verificar checkouts locais das dependências (`nexus-dev`, etc.)
- [ ] Realinhar dependências atrasadas antes de integrar
- [ ] Executar suíte de testes antes de push
- [ ] Revisar branches e remotos antes de promover para main

## Como ativar

git config core.hooksPath .githooks
chmod +x .githooks/pre-commit scripts/nexus_stack_deps.py

O hook é isolado ao worktree (não altera `.git/hooks` compartilhado).

---
Flag secundária: WOP
