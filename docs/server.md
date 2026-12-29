# Running Turned on a server

This guide is for IT departments that run Turned for the people of an institution. They only open an address in the browser and install nothing.

The setup consists of three containers:

| Container | Task | Reachable from outside |
|---|---|---|
| `caddy` | [Caddy](https://caddyserver.com/), a reverse proxy: it accepts HTTPS, gets and renews the certificate itself and passes requests on to Turned. | Yes, ports 80 and 443 |
| `turned` | Server and interface | No, only through Caddy |
| `datenbank` | Postgres | No, only Turned reaches it |

Turned is a prototype maintained by one person, see [SECURITY.md](../SECURITY.md). Nobody has audited the code independently.

## Clarify before you start

- **Data protection is your responsibility.** Your institution decides whether and how it may use Turned, and clarifies this with its data protection office. Turned and its authors do not do this for you.
- **Content goes to model providers.** Turned sends excerpts from uploaded documents, answers and conversations to the provider of the language model you choose. If you add keys for Cohere, Deepgram, TypeSafe, Tavily or Mistral, these services also receive the content they process. Check their contracts, locations and retention periods.
- **Whoever runs the server can access the data.** Documents, answers and learning progress are stored unencrypted in the volumes. Anyone with administrator rights on the server or access to a backup can technically read them. Tell the people who use your instance.
- **Administrators in Turned** can reset passwords, and with the starter password they could sign in as that person. Turned shows the person the time of the reset at the next sign-in. Give the role to few people.
- **Costs.** The model provider charges your institution. Turned limits the costs per person and week, see [Cost limit](administration.md#cost-limit).
- **Licence.** Turned is under the AGPL-3.0. If you change the code and offer it to others over the network, you must publish your version.

Turned has no single sign-on. An administrator creates each account.

## Requirements

**Not yet tested.** Nobody has followed this guide on a real server yet. Expect gaps and report them as an issue.

- At least 4 GB of memory, and 10 GB of disk space for the system and Turned, plus about the size of everyone's documents, twice if you keep backups on the server. Measured without Docker, Turned and its database used up to 2 GB while three large PDFs of 90 MB were read at the same time, and building the image takes up to 1.2 GB more. Uploaded documents take about as much space as the files themselves.
- A Linux server with [Docker Engine](https://docs.docker.com/engine/install/) and a current version of Docker Compose, and `git`.
- A domain name, for example `learn.example.org`, whose DNS records point to this server.
- Ports 80 and 443 reachable from the internet, so that Caddy can get a certificate. Close all other incoming ports except the one for your own access. If the server is only reachable in your internal network, this guide does not work as written.

Ports that Docker publishes can bypass the rules of `ufw`. This setup only publishes 80 and 443. Check it from outside after the start.

## Setting up

1. Get the code:

   ```
   git clone https://github.com/Curious-Sean/turned-prototype.git turned
   cd turned
   ```

2. Create the file `.env` in this folder. It contains secrets, so only you should be able to read it:

   ```
   touch .env && chmod 600 .env
   ```

   Then enter these lines, with your own values:

   ```
   COMPOSE_FILE=compose.yaml:compose.server.yaml
   TURNED_DOMAIN=learn.example.org
   POSTGRES_PASSWORD=<at least 24 characters, only letters and digits>
   BETREIBER_NAME=<name of your institution>
   BETREIBER_KONTAKT=<email address or web address>
   ```

   | Variable | Purpose |
   |---|---|
   | `COMPOSE_FILE` | Makes every `docker compose` command in this folder use both files. Without it, HTTPS is missing. |
   | `TURNED_DOMAIN` | The domain name, without `https://`. |
   | `POSTGRES_PASSWORD` | Password of the database. `openssl rand -hex 24` creates one. Set it before the first start. |
   | `BETREIBER_NAME`, `BETREIBER_KONTAKT` | Who runs this instance, shown in the legal notice. |

   All other settings are under [Settings](administration.md#settings). Do not set `BASE_URL`, `VERTRAUTE_URSPRUENGE`, `HANDY_ADRESSE` or `VERTRAUTER_VERMITTLER`: `compose.server.yaml` derives them from the domain name.

3. Start Turned. Building takes several minutes:

   ```
   docker compose up -d --build --wait
   ```

4. Create the first account. The command shows its starter password ("Startpasswort") once:

   ```
   docker compose exec turned npm run konto:anlegen -- <username> --administrator
   ```

5. Open `https://learn.example.org`, sign in and enter an API key, see [Entering API keys](language-model.md#entering-api-keys). Create the other accounts under "Administration", "Accounts".

6. Check from another computer that `http://learn.example.org:3000` does not answer.

If the page does not open, `docker compose logs caddy` shows whether Caddy received a certificate. `docker compose logs turned` shows the messages of Turned.

## Backing up

Three things belong together. Without one of them, the backup is incomplete:

| What | Where |
|---|---|
| Database: accounts, learning progress, texts of the documents | Volume `turned-datenbank` |
| Uploaded files, and the secrets `BETTER_AUTH_SECRET` and `SCHLUESSEL_GEHEIMNIS` that Turned created at the first start. Without them, the stored API keys can no longer be read. | Volume `turned-daten` |
| Your settings and the database password. Also `SCHLUESSEL_GEHEIMNIS`, if you entered it here yourself | `.env` in this folder |

These commands stop Turned, copy everything and start it again. During that time nobody can use Turned:

```
umask 077
mkdir -p ../turned-backup
day=$(date +%F-%H%M)
docker compose stop turned datenbank
docker compose run --rm -T --no-deps --entrypoint tar datenbank -czf - -C /var/lib/postgresql/data . > ../turned-backup/$day-database.tar.gz
docker compose run --rm -T --no-deps --entrypoint tar turned -czf - -C /daten . > ../turned-backup/$day-files.tar.gz
cp .env ../turned-backup/$day.env
git rev-parse HEAD > ../turned-backup/$day.version
docker compose up -d --wait
```

`umask 077` makes the backup readable only for you. Then copy the folder `turned-backup` to another computer and encrypt it there: it contains all personal data and all secrets. Delete old backups after the period your institution has set, because deleted accounts remain in them.

Check that neither archive is empty: `tar -tzf <file> | head` lists its content.

## Restoring

Practise this once on a second server before you need it. The database archive only fits the same major version of Postgres and the same processor type, for example not from an Intel server to an ARM server.

1. Get the code as under "Setting up", then switch to the version of the backup: `git checkout $(cat <day>.version)`.
2. Copy `<day>.env` into the folder as `.env`.
3. The volumes must be empty. On a new server they are. On the old server, `docker compose down -v` deletes them, **with all data that is not in the backup**.
4. Unpack both archives:

   ```
   docker compose build
   docker compose run --rm -T --no-deps --entrypoint tar datenbank -xzf - -C /var/lib/postgresql/data < <day>-database.tar.gz
   docker compose run --rm -T --no-deps --entrypoint tar turned -xzf - -C /daten < <day>-files.tar.gz
   ```

5. Start Turned with `docker compose up -d --wait` and sign in. Check that a document opens.

## Updating

Security fixes only reach you when you update. Back up first, because a new version can change the database, and the old version may not be able to read it afterwards.

```
git pull
docker compose build --pull
docker compose up -d --wait
```

If the new version does not work, restore the backup, including the old version of the code.

Update the operating system and Docker of the server as well.

## How Turned limits password guessing

After several wrong passwords Turned makes the same address wait before it can try again. Behind a reverse proxy, every request comes from the proxy, so Turned needs the address of the person from it. `VERTRAUTER_VERMITTLER` names this one proxy, here `caddy`. Turned believes the header `x-forwarded-for` only in connections from it and only its last entry. Without the setting, Turned ignores the header.

People behind the same internet connection, for example in the network of your institution, share one address. Many wrong passwords from there can make all of them wait up to 5 seconds.
