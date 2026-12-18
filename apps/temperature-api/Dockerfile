FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8081

COPY --chown=node:node package.json app.js server.js ./

USER node
EXPOSE 8081
CMD ["node", "server.js"]
