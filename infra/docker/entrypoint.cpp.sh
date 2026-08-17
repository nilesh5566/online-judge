#!/bin/sh
# entrypoint.cpp.sh
# Args: $1 = time limit in ms
set -e
TIME_LIMIT_MS="${1:-2000}"
TIME_LIMIT_S=$(( (TIME_LIMIT_MS + 999) / 1000 ))

cp /sandbox/solution.cpp /tmp/solution.cpp
g++ -O2 -std=c++17 -o /tmp/solution.out /tmp/solution.cpp
timeout "${TIME_LIMIT_S}s" /tmp/solution.out < /sandbox/input.txt
