#!/bin/sh
# entrypoint.java.sh
# Args: $1 = time limit in ms
set -e
TIME_LIMIT_MS="${1:-2000}"
TIME_LIMIT_S=$(( (TIME_LIMIT_MS + 1999) / 1000 ))  # extra second budget for JVM startup

cp /sandbox/Main.java /tmp/Main.java
cd /tmp
javac Main.java
timeout "${TIME_LIMIT_S}s" java -Xmx256m -cp /tmp Main < /sandbox/input.txt
