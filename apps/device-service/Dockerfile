FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node *.js schema.sql ./
USER node
EXPOSE 8082
CMD ["node", "server.js"]
