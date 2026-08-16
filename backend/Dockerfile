FROM node:22-slim

ENV NODE_ENV=production
# A real directory, not /usr/local/bin — PNPM_HOME is where pnpm puts its
# content-addressable store and shims, and pointing it at a bin directory
# scatters store/v11 into the PATH.
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /app

# pnpm-workspace.yaml carries the allowBuilds/onlyBuiltDependencies settings and
# MUST be copied before the install. Without it, pnpm 10+ aborts with
# ERR_PNPM_IGNORED_BUILDS instead of quietly skipping the scripts — and even if
# it didn't, a skipped esbuild postinstall leaves no platform binary for tsx to
# use at runtime.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile

# .dockerignore excludes node_modules, so this cannot clobber the install above.
COPY . .

# Railway injects PORT; 8080 matches the local default in src/lib/env.ts.
EXPOSE 8080
CMD ["pnpm", "start"]
