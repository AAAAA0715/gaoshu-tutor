FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts

ENV PORT=3210
ENV HOST=0.0.0.0
ENV GAOSHU_DB=/app/data/gaoshu.db

VOLUME ["/app/data"]
EXPOSE 3210

CMD ["node", "server.js"]
