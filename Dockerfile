# snap-share — Go 단일 바이너리 + Next.js static export
# Railway 는 리포에 Dockerfile 이 있으면 이를 우선 사용한다.

# ── 1) 프론트엔드 static export 빌드 ─────────────────────────────
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY next.config.ts tsconfig.json postcss.config.mjs eslint.config.mjs ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY types ./types
COPY public ./public
RUN npm run build

# ── 2) Go 서버 빌드 ──────────────────────────────────────────────
FROM golang:1.25-alpine AS server
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server ./
RUN CGO_ENABLED=0 go build -ldflags="-s -w" -o /snap-share-server .

# ── 3) 런타임 (CA 인증서 포함, 셸 없음) ──────────────────────────
FROM gcr.io/distroless/static-debian12
COPY --from=server /snap-share-server /srv/server
COPY --from=web /app/out /srv/out
ENV STATIC_DIR=/srv/out
# Railway 는 PORT 환경변수를 주입한다 (미설정 시 3000)
EXPOSE 3000
ENTRYPOINT ["/srv/server"]
