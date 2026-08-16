# Optional: Railway's Nixpacks builder handles this project without a
# Dockerfile (see railway.json). Keep this for local `docker run` parity or if
# you switch the service's builder to Dockerfile.
FROM node:22-slim

ENV NODE_ENV=production
ENV PNPM_HOME=/usr/local/bin
RUN corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --prod --no-frozen-lockfile

COPY . .

# Railway injects PORT; 8080 matches the local default in src/lib/env.ts.
EXPOSE 8080
CMD ["pnpm", "start"]
