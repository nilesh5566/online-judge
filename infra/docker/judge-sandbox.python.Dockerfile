# infra/docker/judge-sandbox.python.Dockerfile
# -----------------------------------------------------------------------
# Minimal, hardened image used to execute ONE untrusted Python submission.
# The judge-worker runs a fresh, network-isolated container from this
# image per test case (or per submission, batching test cases) and
# destroys it immediately after (--rm).
# -----------------------------------------------------------------------
FROM python:3.12-slim

# No package installs at runtime, no compilers beyond what's needed,
# no shell utilities that aid escapes (kept minimal on purpose).
RUN useradd -m -u 10001 sandboxuser

COPY entrypoint.python.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

USER sandboxuser
WORKDIR /sandbox

ENTRYPOINT ["/entrypoint.sh"]
