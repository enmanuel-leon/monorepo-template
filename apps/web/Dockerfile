FROM node:26-alpine AS builder

WORKDIR /app

# Node.js 26 images no longer bundle Corepack, so install the pinned pnpm via npm.
RUN npm install -g pnpm@11.10.0 --no-fund --no-audit

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* turbo.json ./
COPY packages ./packages
COPY apps/web ./apps/web

RUN pnpm install --frozen-lockfile
RUN pnpm --filter web build

FROM nginxinc/nginx-unprivileged:alpine3.22 AS runner

COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
