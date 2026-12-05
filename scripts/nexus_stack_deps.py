#!/usr/bin/env python3
"""Aviso de dependências cruzadas da stack NEXUS antes de cada commit.

Quando o repositório atual declara dependência de outro repositório nexus*
que está atrasado (não contém a revisão esperada), o hook informa que as
mudanças precisam ser adaptadas e realinhadas antes da integração.

Comportamento:
- AVISADOR por padrão: imprime avisos e sai com 0 (não bloqueia o commit).
- Defina NEXUS_STACK_DEPS_BLOCK=1 para rejeitar o commit quando houver atraso.

Hook (instale em .githooks/pre-commit de cada repo nexus*):
  NEXUS_STACK_DEPS_BLOCK=1 python3 scripts/nexus_stack_deps.py --check

Configuração: meta/nexus-stack-deps.yaml (lista de repos da stack e suas
dependências cruzadas, com a revisão esperada de cada dependência).
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path
from typing import Optional

try:
    import yaml  # type: ignore
except ImportError:  # pragma: no cover - ambiente sem PyYAML
    yaml = None

ENV_BLOCK = "NEXUS_STACK_DEPS_BLOCK"


def _run(repo: Path, *args: str) -> Optional[str]:
    try:
        result = subprocess.run(
            ["git", "-C", str(repo), *args],
            capture_output=True, text=True, check=False,
        )
    except (OSError, FileNotFoundError):
        return None
    if result.returncode != 0:
        return None
    out = result.stdout.strip()
    return out or None


def _rc(repo: Path, *args: str) -> Optional[int]:
    try:
        result = subprocess.run(
            ["git", "-C", str(repo), *args],
            capture_output=True, text=True, check=False,
        )
    except (OSError, FileNotFoundError):
        return None
    return result.returncode


def head(repo: Path) -> Optional[str]:
    return _run(repo, "rev-parse", "HEAD")


def is_git_repo(repo: Path) -> bool:
    return _run(repo, "rev-parse", "--is-inside-work-tree") == "true"


def rev_exists(repo: Path, revision: str) -> bool:
    # cat-file -e retorna 0 somente se o objeto/revisão realmente existe.
    return _rc(repo, "cat-file", "-e", revision) == 0


def is_ancestor(repo: Path, ancestor: str, descendant: str) -> bool:
    """True se `ancestor` está contido em `descendant`."""
    result = subprocess.run(
        ["git", "-C", str(repo), "merge-base", "--is-ancestor", ancestor, descendant],
        capture_output=True, check=False,
    )
    return result.returncode == 0


def load_manifest(path: Path) -> dict:
    if yaml is None:
        raise RuntimeError("PyYAML não está instalado (pip install pyyaml)")
    if not path.is_file():
        return {"stack": []}
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict) or not isinstance(data.get("stack"), list):
        return {"stack": []}
    return data


def repo_identity(cwd: Path) -> dict[str, Optional[str]]:
    toplevel = _run(cwd, "rev-parse", "--show-toplevel")
    origin = _run(cwd, "remote", "get-url", "origin")
    return {"toplevel": toplevel, "origin": origin}


def _uri_match(uri: Optional[str], toplevel: Optional[str], origin: Optional[str]) -> bool:
    if not uri:
        return False
    if toplevel and Path(uri).resolve() == Path(toplevel).resolve():
        return True
    if origin and (uri == origin or origin.endswith(uri.rstrip("/"))):
        return True
    return False


def _name_match(entry_id: Optional[str], toplevel: Optional[str]) -> bool:
    """Casamento pelo nome da pasta do repositório (ex.: nexus-dev, nexus-gateway).

    O nome da pasta da stack começa sempre com "nexus" (com ou sem hífen).
    """
    if not entry_id or not toplevel:
        return False
    return Path(toplevel).name == entry_id


def find_entry(stack: list[dict], cwd: Path) -> Optional[dict]:
    ident = repo_identity(cwd)
    for entry in stack:
        if not isinstance(entry, dict):
            continue
        if _uri_match(entry.get("uri"), ident["toplevel"], ident["origin"]):
            return entry
        if _name_match(entry.get("id"), ident["toplevel"]):
            return entry
    return None


def _is_remote_uri(uri: str) -> bool:
    return uri.startswith(("http://", "https://", "git://", "ssh://")) or uri.startswith("git@")


def check_dependencies(manifest_path: Path, cwd: Path) -> list[dict]:
    """Devolve lista de avisos de dependências atrasadas (dicionários)."""
    data = load_manifest(manifest_path)
    stack = data.get("stack", [])
    entry = find_entry(stack, cwd)
    warnings: list[dict] = []
    if entry is None:
        return warnings

    repo_id = entry.get("id", "(sem id)")
    for dep in entry.get("depends_on", []) or []:
        if not isinstance(dep, dict):
            continue
        dep_repo = dep.get("repo", "(sem nome)")
        dep_uri = dep.get("uri", "")
        revision = dep.get("revision") or dep.get("branch") or "HEAD"

        if not dep_uri:
            warnings.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "uri-indefinida",
                "message": f"dependência '{dep_repo}' sem URI definida.",
            })
            continue

        if _is_remote_uri(dep_uri):
            warnings.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "remoto-nao-verificavel",
                "message": f"dependência '{dep_repo}' ({dep_uri}) é remota; não verificável offline.",
            })
            continue

        dep_path = Path(dep_uri)
        if not dep_path.exists() or not is_git_repo(dep_path):
            warnings.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "checkout-ausente",
                "message": (
                    f"checkout local de '{dep_repo}' não encontrado em {dep_uri}; "
                    "pulando verificação."
                ),
            })
            continue

        if revision == "HEAD":
            continue  # sempre atual em relação a si mesmo

        dep_head = head(dep_path)
        if not rev_exists(dep_path, revision):
            warnings.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "revisao-nao-encontrada",
                "expected": revision, "current": dep_head,
                "message": (
                    f"revisão esperada '{revision}' não encontrada em '{dep_repo}' "
                    f"(atual: {dep_head or '<indisponível>'}); repositório atrasado "
                    "ou revisão desconhecida."
                ),
            })
            continue

        if dep_head is not None and not is_ancestor(dep_path, revision, dep_head):
            warnings.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "atrasado",
                "expected": revision, "current": dep_head,
                "message": (
                    f"'{dep_repo}' está atrasado: esperado {revision} mas HEAD está em "
                    f"{dep_head[:12] if dep_head else '?'}; a revisão esperada não está "
                    "contida no HEAD do repositório dependência."
                ),
            })
            continue

    return warnings


def format_warnings(warnings: list[dict]) -> str:
    lines: list[str] = []
    if not warnings:
        return ""
    lines.append("NEXUS-STACK-DEPS: dependências cruzadas da stack:")
    for w in warnings:
        lines.append(f"  - [{w['dependency']}] {w['message']}")
    lines.append(
        "NEXUS-STACK-DEPS: adapte e realinhe as mudanças antes de integrar "
        "(repositório dependência atrasado)."
    )
    return "\n".join(lines)


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="executa a verificação de dependências")
    parser.add_argument(
        "--manifest",
        default=os.environ.get("NEXUS_STACK_DEPS_MANIFEST", "meta/nexus-stack-deps.yaml"),
    )
    parser.add_argument(
        "--repo",
        default=os.environ.get("NEXUS_STACK_DEPS_REPO", "."),
        help="caminho do repositório atual (padrão: diretório atual)",
    )
    args = parser.parse_args(argv)

    if not args.check:
        parser.print_help()
        return 0

    manifest_path = Path(args.manifest)
    if not manifest_path.is_absolute():
        manifest_path = Path(args.repo) / manifest_path

    try:
        warnings = check_dependencies(manifest_path, Path(args.repo))
    except Exception as exc:  # falha de configuração não deve quebrar o commit
        print(f"NEXUS-STACK-DEPS: erro ao ler manifesto: {exc}", file=sys.stderr)
        return 2

    out = format_warnings(warnings)
    if out:
        print(out)

    block = os.environ.get(ENV_BLOCK, "0") == "1"
    if block and warnings:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
