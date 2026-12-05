# Tarefas pendentes — nexus-clip-gnome (flag secundária: WOP)

Hook implacável de dependências cruzadas da stack NEXUS instalado.
Antes de cada commit, o repo verifica se depende de outro repo nexus*
atrasado; se houver atraso, o commit é BLOQUEADO.

## Pendências (flag WOP)

- [ ] Verificar checkouts locais das dependências (nexus-dev, etc.)
- [ ] Mapear repercussão das mudanças nos outros repos (use --report)
- [ ] Realinhar dependências atrasadas antes de integrar
- [ ] Executar suíte de testes antes de push
- [ ] Revisar branches e remotos antes de promover para main

## Como ativar

git config core.hooksPath .githooks
chmod +x .githooks/pre-commit scripts/nexus_stack_deps.py

---
Flag secundária: WOP
