FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY spa ./spa
COPY vite.config.js ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY app.js server.js auth.js crypto.js openapi.json ./
COPY --from=build /app/dist ./dist
ENV HOST=0.0.0.0 PORT=4200
USER node
EXPOSE 4200
CMD ["node", "server.js"]
