# syntax=docker/dockerfile:1
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY *.go ./
COPY web ./web
# Pre-compress the vendored JS (~13 MB -> ~3 MB); the server sends the .gz files as-is.
RUN find web/vendor -type f -name '*.js' -exec gzip -9 {} +
ARG GIT_SHA=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${GIT_SHA}" -o /out/app . \
 && mkdir -p /out/data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/app /app
# /data must exist and belong to nonroot so a fresh named volume is writable
COPY --from=build --chown=65532:65532 /out/data /data
ENV DATA_DIR=/data ADDR=:8080 COOKIE_SECURE=true
USER nonroot
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD ["/app", "-healthcheck"]
ENTRYPOINT ["/app"]
