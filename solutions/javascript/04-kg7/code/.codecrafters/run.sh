#!/bin/sh
# Run from either .codecrafters/run.sh or the generated your_program.sh.
#
# Learn more: https://codecrafters.io/program-interface

set -e # Exit on failure

PROJECT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ "$(basename "$PROJECT_DIR")" = ".codecrafters" ]; then
  PROJECT_DIR="$(dirname "$PROJECT_DIR")"
fi

NODE_PATH="$PROJECT_DIR/node_modules" exec node "$PROJECT_DIR/app/main.js" "$@"
