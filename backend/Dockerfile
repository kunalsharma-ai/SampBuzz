# syntax=docker/dockerfile:1
# Multi-stage: BUILD_TARGET (development|production) is chosen in .env
FROM node:24-alpine AS base
# ffprobe (from ffmpeg) reads video duration/dimensions for media validation
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS development
RUN npm ci
COPY . .
CMD ["npm", "run", "dev"]

FROM base AS production
ENV NODE_ENV=production
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY public ./public
RUN mkdir -p /data && chown node:node /data
USER node
CMD ["node", "src/server.js"]
