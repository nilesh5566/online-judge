#!/bin/sh
# entrypoint.python.sh
# Args: $1 = time limit in ms
# Reads /sandbox/solution.py (read-only bind mount) and /sandbox/input.txt,
# runs it under `timeout`, prints stdout, exits non-zero on timeout/error.
set -e
TIME_LIMIT_MS="${1:-2000}"
TIME_LIMIT_S=$(( (TIME_LIMIT_MS + 999) / 1000 ))

cp /sandbox/solution.py /tmp/solution.py
timeout "${TIME_LIMIT_S}s" python3 /tmp/solution.py < /sandbox/input.txt
