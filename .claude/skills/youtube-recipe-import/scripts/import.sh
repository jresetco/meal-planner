#!/usr/bin/env bash
# Import a YouTube recipe into Paprika through the meal-planner app.
# Usage: import.sh <youtube url> [--dry-run] [--force]
# Prints the app's JSON answer. Exits 1 on failure.
set -euo pipefail

video=''
dry_run=false
force=false
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    --force) force=true ;;
    -*) echo "Unknown option: $arg" >&2; exit 2 ;;
    *)
      if [ -n "$video" ]; then echo 'Give one link at a time' >&2; exit 2; fi
      video=$arg
      ;;
  esac
done
if [ -z "$video" ]; then echo 'Usage: import.sh <youtube url> [--dry-run] [--force]' >&2; exit 2; fi

address=${MEAL_PLANNER_URL:-}
config="$HOME/.config/meal-planner/url"
if [ -z "$address" ] && [ -f "$config" ]; then address=$(head -n 1 "$config" | tr -d '[:space:]'); fi
if [ -z "$address" ]; then echo "Missing address: set MEAL_PLANNER_URL or write it to $config" >&2; exit 1; fi
case "$address" in
  *@*) echo 'The address must not contain @' >&2; exit 1 ;;
  https://* | http://localhost:* | http://127.0.0.1:*) ;;
  *) echo 'The address must start with https:// so the key is not sent in the clear' >&2; exit 1 ;;
esac

key=$(security find-generic-password -s meal-planner-import-key -w 2>/dev/null) || key=''
if [ -z "$key" ]; then echo 'Missing key: no meal-planner-import-key in the Keychain' >&2; exit 1; fi

body=$(jq -n --arg url "$video" --argjson dryRun "$dry_run" --argjson force "$force" '{url: $url, dryRun: $dryRun, force: $force}')

# The key goes in through a config on stdin, so it never shows up in the process list.
answer=$(printf 'header = "x-import-key: %s"\n' "$key" |
  curl --config - --silent --show-error --max-time 290 \
    --header 'Content-Type: application/json' --data-raw "$body" \
    --write-out '\n%{http_code}' "${address%/}/api/import/youtube")

status=${answer##*$'\n'}
json=${answer%$'\n'*}
printf '%s\n' "$json" | jq . 2>/dev/null || printf '%s\n' "$json"
if [ "$status" != 200 ]; then echo "The app answered HTTP $status" >&2; exit 1; fi
