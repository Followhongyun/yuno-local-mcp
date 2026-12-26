FROM node:22-alpine

WORKDIR /app

COPY package.json server.mjs yuno-cli.mjs yuno SKILL.md README.md LICENSE ./

RUN chmod +x server.mjs yuno-cli.mjs yuno

ENTRYPOINT ["node", "/app/server.mjs"]
