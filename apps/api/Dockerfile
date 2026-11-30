FROM node:22-alpine AS build
WORKDIR /workspace
COPY package.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm install --workspace @marketsense/api
COPY apps/api ./apps/api
RUN npm run build --workspace @marketsense/api

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/api/dist ./dist
EXPOSE 3000
CMD ["node", "dist/main.js"]
