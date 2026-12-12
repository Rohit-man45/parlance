FROM node:22-slim

WORKDIR /app

# Install dependencies and build the Vite frontend bundle.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# Hugging Face Spaces runs containers as non-root (UID 1000) on port 7860.
ENV NODE_ENV=production \
    PORT=7860 \
    ACCOUNTS=off \
    TRUST_PROXY=1

RUN chown -R 1000:1000 /app
USER 1000

EXPOSE 7860

CMD ["node", "server/index.js"]
