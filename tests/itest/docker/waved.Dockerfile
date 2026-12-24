# Public release binaries include both wavewalletrpc and swapruntime.
# Checksums from the v0.3.0 release manifest. No operator image or login.
FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2 AS download
ARG TARGETARCH
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) digest=6d7f4d40cd0ffbd1b7340e22694f0d3e0f08bf6b60fd8ed5ebc82cc290937d48 ;; \
      arm64) digest=8f96b26e4b30282b40d751001c393e9fd8f7185eec33d0228b8a6b0eba2fba86 ;; \
      *) echo "Unsupported architecture $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    archive="wavelength-linux-${TARGETARCH}-v0.3.0"; \
    wget -qO /wave.tar.gz "https://github.com/lightninglabs/wavelength/releases/download/v0.3.0/$archive.tar.gz"; \
    echo "$digest  /wave.tar.gz" | sha256sum -c -; \
    tar -xzf /wave.tar.gz "$archive/waved" "$archive/wavecli"; \
    mv "$archive" /out

FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2
COPY --from=download /out/ /usr/local/bin/
ENTRYPOINT ["waved"]
