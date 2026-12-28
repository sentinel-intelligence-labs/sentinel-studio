# Sentinel Studio in a container. Build:   docker build -t sentinel-studio .
# Run, reachable only from this computer:  docker run -p 127.0.0.1:4180:4180 -v studio-data:/data sentinel-studio
# Then open the link from the container log: it works once, and a restart prints a new one. To sign in several browsers,
# add -e STUDIO_ACCESS_TOKEN=<24 characters or more>. Keep the 127.0.0.1: prefix and the same port on both sides.
# Local models run on the processor here; pass a GPU to the container to use it.
FROM node:24-bookworm-slim
# xz-utils unpacks the code sandbox, chromium is the agent browser, libgomp1 and libvulkan1 let llama.cpp run,
# ca-certificates for HTTPS, and npm (in the image) runs MCP servers started with npx.
RUN apt-get update && apt-get install -y --no-install-recommends xz-utils chromium fonts-liberation libgomp1 libvulkan1 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server.js package.json LICENSE NOTICE README.md studio.config.example.json ./
COPY backend backend
COPY web web
COPY scripts/studio-cli.cjs scripts/
COPY docs docs
COPY examples examples
ENV NODE_ENV=production STUDIO_CONTAINER=1 STUDIO_DATA=/data STUDIO_LOCAL_FOLDER=/data/local PORT=4180 \
    BROWSER_PATH=/usr/bin/chromium BROWSER_NO_SANDBOX=1
RUN useradd --create-home --uid 10001 studio && mkdir -p /data && chown studio /data
USER studio
VOLUME /data
EXPOSE 4180
CMD ["node","server.js"]
