#!/usr/bin/env bash
set -euo pipefail

SCHEMA="org.gnome.shell.keybindings"
KEY="toggle-message-tray"

case "${1:-}" in
  --apply)
    gsettings set "$SCHEMA" "$KEY" "['<Super>m']"
    echo "GNOME $KEY atualizado para ['<Super>m'] (Super+V liberado para Nexus Clip)."
    ;;
  --revert)
    gsettings set "$SCHEMA" "$KEY" "['<Super>v', '<Super>m']"
    echo "GNOME $KEY restaurado para ['<Super>v', '<Super>m']."
    ;;
  *)
    echo "Uso: $0 [--apply | --revert]"
    echo "Atual: $(gsettings get "$SCHEMA" "$KEY" 2>/dev/null || echo 'indisponível')"
    exit 1
    ;;
esac
