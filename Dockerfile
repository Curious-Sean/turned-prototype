# Turned als Container (Ticket 417). Bauen und starten: docker compose up, siehe README, "Betrieb mit Docker".
# Feste Fassung mit Prüfsumme (Ticket 520). Dependabot schlägt neue vor.
FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
WORKDIR /app

# Erst nur die Paketlisten kopieren: Docker installiert die Pakete dann nur neu, wenn sich die Listen ändern.
# `npm ci` ruft scripts/hooks-einrichten.ts auf, darum kommt die Datei mit.
COPY package.json package-lock.json ./
COPY scripts/hooks-einrichten.ts scripts/
RUN npm ci

COPY . .
RUN npm run build

# Daten der Personen und die erzeugte .env liegen in /daten, dem Volume aus compose.yaml, nie im Image.
RUN mkdir -p /daten/ablage && chown -R node:node /daten
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    ENV_DATEI=/daten/.env \
    ABLAGE_ORDNER=/daten/ablage
USER node
EXPOSE 3000
# Der Server spielt beim Start die Migrationen ein und liefert die gebaute Oberfläche aus dist/web aus.
CMD ["node_modules/.bin/tsx", "src/server/index.ts"]
