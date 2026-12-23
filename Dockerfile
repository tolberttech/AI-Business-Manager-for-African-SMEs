# For any container host. Vercel does not need this file.
FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN DATABASE_URL=postgresql://build:build@localhost/build BETTER_AUTH_SECRET=build-time-only-build-time-only-00 npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
# Run `npx prisma migrate deploy` once per release, before starting the new version.
# Idle connections stay open longer than most load balancers keep them (60 s), so none is closed mid-request.
CMD ["npx", "next", "start", "-p", "3000", "--keepAliveTimeout", "65000"]
