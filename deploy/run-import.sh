#!/usr/bin/env bash
# US-14 daily-import wrapper: runs exactly one command and nothing else.
# Register it with the owner's Agent-tool scheduler once daily shortly after
# midnight Asia/Singapore. No scheduler lives here (ADR-6 Trigger).
set -u
case "$0" in
  */*) cd -- "${0%/*}" || exit 1 ;;
esac
docker compose run --rm importer
code=$?
if [ "$code" -ne 0 ]; then
  printf 'wrapper:exit=%s\n' "$code" >&2
fi
exit "$code"
