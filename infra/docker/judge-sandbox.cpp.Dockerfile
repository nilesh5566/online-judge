# infra/docker/judge-sandbox.cpp.Dockerfile
FROM gcc:13-bookworm

RUN useradd -m -u 10001 sandboxuser
COPY entrypoint.cpp.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

USER sandboxuser
WORKDIR /sandbox

ENTRYPOINT ["/entrypoint.sh"]
