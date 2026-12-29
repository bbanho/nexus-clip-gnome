#!/usr/bin/env python3
"""Hook implacável de dependências cruzadas da stack NEXUS.

Antes de cada commit, verifica se o repositório atual depende de outro repo
`nexus*` (stack inteira, nome da pasta começa com "nexus", com ou sem hífen)
que está atrasado — não contém a revisão esperada no HEAD local. Se houver
atraso, o commit é rejeitado (saída 1).

Modo --report: imprime o impacto sem bloquear (para o agente mapear a
repercussão nos outros repos antes de decidir).

Configuração: meta/nexus-stack-deps.yaml
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

try:
    import yaml  # type: ignore
except ImportError:  # pragma: no cover
    yaml = None


def _run(repo: Path, *args: str) -> str | None:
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


def head(repo: Path) -> str | None:
    return _run(repo, "rev-parse", "HEAD")


def is_git_repo(repo: Path) -> bool:
    return _run(repo, "rev-parse", "--is-inside-work-tree") == "true"


def rev_exists(repo: Path, revision: str) -> bool:
    return subprocess.run(
        ["git", "-C", str(repo), "cat-file", "-e", revision],
        capture_output=True, check=False,
    ).returncode == 0


def is_ancestor(repo: Path, ancestor: str, descendant: str) -> bool:
    return subprocess.run(
        ["git", "-C", str(repo), "merge-base", "--is-ancestor", ancestor, descendant],
        capture_output=True, check=False,
    ).returncode == 0


def load_manifest(path: Path) -> dict:
    if yaml is None:
        raise RuntimeError("PyYAML não instalado (pip install pyyaml)")
    if not path.is_file():
        return {"stack": []}
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict) or not isinstance(data.get("stack"), list):
        return {"stack": []}
    return data


def repo_identity(cwd: Path) -> dict[str, str | None]:
    return {
        "toplevel": _run(cwd, "rev-parse", "--show-toplevel"),
        "origin": _run(cwd, "remote", "get-url", "origin"),
    }


def _uri_match(uri: str | None, toplevel: str | None, origin: str | None) -> bool:
    if not uri:
        return False
    if toplevel and Path(uri).resolve() == Path(toplevel).resolve():
        return True
    if origin and (uri == origin or origin.endswith(uri.rstrip("/"))):
        return True
    return False


def _name_match(entry_id: str | None, toplevel: str | None) -> bool:
    if not entry_id or not toplevel:
        return False
    return Path(toplevel).name == entry_id


def find_entry(stack: list[dict], cwd: Path) -> dict | None:
    ident = repo_identity(cwd)
    for entry in stack:
        if not isinstance(entry, dict):
            continue
        if _uri_match(entry.get("uri"), ident["toplevel"], ident["origin"]):
            return entry
        if _name_match(entry.get("id"), ident["toplevel"]):
            return entry
    return None


def check_dependencies(manifest_path: Path, cwd: Path) -> list[dict]:
    data = load_manifest(manifest_path)
    entry = find_entry(data.get("stack", []), cwd)
    problems: list[dict] = []
    if entry is None:
        return problems

    repo_id = entry.get("id", "(sem id)")
    for dep in entry.get("depends_on", []) or []:
        if not isinstance(dep, dict):
            continue
        dep_repo = dep.get("repo", "(sem nome)")
        dep_uri = dep.get("uri", "")
        revision = dep.get("revision") or dep.get("branch") or "HEAD"

        if not dep_uri:
            problems.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "uri-indefinida",
                "message": f"dependência '{dep_repo}' sem URI definida.",
            })
            continue

        # URIs remotas não são verificáveis offline: relatam impacto sem bloquear.
        if dep_uri.startswith(("http://", "https://", "git://", "ssh://")) or dep_uri.startswith("git@"):
            problems.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "remoto",
                "message": f"dependência '{dep_repo}' ({dep_uri}) é remota; impacto não verificável offline.",
            })
            continue

        dep_path = Path(dep_uri)
        if not dep_path.exists() or not is_git_repo(dep_path):
            problems.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "checkout-ausente",
                "message": (
                    f"checkout local de '{dep_repo}' ausente em {dep_uri}; "
                    "impacto não verificável."
                ),
            })
            continue

        if revision == "HEAD":
            continue

        if not rev_exists(dep_path, revision):
            problems.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "revisao-nao-encontrada",
                "expected": revision, "current": head(dep_path),
                "message": (
                    f"revisão '{revision}' não existe em '{dep_repo}' "
                    f"(atual: {head(dep_path) or '<indisponível>'})."
                ),
            })
            continue

        dep_head = head(dep_path)
        if dep_head and not is_ancestor(dep_path, revision, dep_head):
            problems.append({
                "repo": repo_id, "dependency": dep_repo,
                "kind": "atrasado",
                "expected": revision, "current": dep_head,
                "message": (
                    f"'{dep_repo}' atrasado: esperado {revision}, HEAD em "
                    f"{dep_head[:12]}; {revision} não está contido no HEAD."
                ),
            })
            continue

    return problems


def report(problems: list[dict]) -> str:
    if not problems:
        return "NEXUS-STACK-DEPS: sem dependências atrasadas. Liberado para commit."
    lines = ["NEXUS-STACK-DEPS: dependências atrasadas — commit BLOQUEADO."]
    for p in problems:
        lines.append(f"  - [{p['dependency']}] {p['message']}")
    lines.append(
        "NEXUS-STACK-DEPS: mapeie a repercussão nos outros repos da stack e "
        "realinhe as dependências antes de integrar."
    )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="bloqueia commit se houver dependência atrasada")
    parser.add_argument("--report", action="store_true", help="relata impacto sem bloquear")
    parser.add_argument(
        "--manifest",
        default=os.environ.get("NEXUS_STACK_DEPS_MANIFEST", "meta/nexus-stack-deps.yaml"),
    )
    parser.add_argument(
        "--repo",
        default=os.environ.get("NEXUS_STACK_DEPS_REPO", "."),
    )
    args = parser.parse_args(argv)

    manifest_path = Path(args.manifest)
    if not manifest_path.is_absolute():
        manifest_path = Path(args.repo) / manifest_path

    try:
        problems = check_dependencies(manifest_path, Path(args.repo))
    except Exception as exc:
        print(f"NEXUS-STACK-DEPS: erro ao ler manifesto: {exc}", file=sys.stderr)
        return 2

    print(report(problems))

    if args.check and problems:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
