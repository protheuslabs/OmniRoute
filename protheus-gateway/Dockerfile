FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node protheus-gateway/ ./protheus-gateway/
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 43129
CMD ["node", "protheus-gateway/server.mjs"]
