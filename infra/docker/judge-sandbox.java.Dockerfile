# infra/docker/judge-sandbox.java.Dockerfile
FROM eclipse-temurin:21-jdk-jammy

RUN useradd -m -u 10001 sandboxuser
COPY entrypoint.java.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

USER sandboxuser
WORKDIR /sandbox

ENTRYPOINT ["/entrypoint.sh"]
