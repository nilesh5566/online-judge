# infra/docker/judge-worker.Dockerfile
# Note: this container needs access to the host's Docker daemon (to launch
# per-submission sandbox containers), so it's run with the host's Docker
# socket bind-mounted in (see docker-compose.yml). This "Docker-out-of-Docker"
# pattern is standard for CI/judge systems; the alternative is Docker-in-
# Docker (dind) which is heavier and less secure.
FROM node:20-slim
RUN apt-get update && apt-get install -y docker.io && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY infra/judge-worker/package*.json ./
RUN npm install --omit=dev
COPY infra/judge-worker/ ./
CMD ["node", "worker.js"]
