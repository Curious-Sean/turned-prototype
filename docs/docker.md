# Running Turned with Docker

Use this way on Linux, or if you want to run the code from this repository without installing Node.js. On Windows and Mac, the [app](../README.md#download) is easier.

Docker is a program that runs other programs in containers. A container is a self-contained package of a program and everything it needs. Turned runs in two of them, one for the app and one for the database. You need Docker Compose 2.24 or later, Docker Desktop includes it. Allow about 6 GB of disk space plus your documents. A computer with 8 GB of memory is enough.

## With the start script

1. **Install Docker.** Download [Docker Desktop](https://www.docker.com/products/docker-desktop/), install it and start it. On Linux, [Docker Engine](https://docs.docker.com/engine/install/) with Docker Compose 2.24 or later is enough.
2. **Download Turned.** On the page of this repository, click the green "Code" button and then "Download ZIP". Unpack the file and put the folder where it can stay.
3. **Start the script.**
   - Windows: double-click `start-turned.bat`.
   - macOS and Linux: open a terminal, type `cd` and a space, drag the folder into the window and press Enter. Then type `sh start-turned.sh` and press Enter.
4. **Create your account.** The script builds Turned, which takes several minutes, and asks for a username. It shows your starter password ("Startpasswort") once. Write it down.
5. **Sign in.** The browser opens Turned. Sign in, choose your own password and [connect a language model](language-model.md).

Every later run shows a menu: start, stop, update, create an account, forgotten password.

**Warnings to expect.** The script is not signed, so your computer may warn you about it. You can read it first in a text editor, each step has a comment. It needs no administrator rights and downloads no other scripts.

- Windows can show "Windows protected your PC". Click "More info", then "Run anyway". It can also ask whether you want to open the file.
- macOS can ask whether the terminal may access the folder, for example "Downloads". Allow it. If you double-click the script instead of using the terminal, macOS can block it.

The script runs the commands under [Starting by hand](#starting-by-hand).

## Starting by hand

The start script does the following for you. To do it by hand, first create a file `.env` in the app folder, if there is none yet. Put your own database password in it, at least 24 characters, only letters and digits:

```
POSTGRES_PASSWORD=<your password>
```

You never have to type it. Docker does not start without this line. If Turned already ran in Docker before, read [Changing the database password](#changing-the-database-password) first.

Then, in the app folder:

```
docker compose up -d --build --wait
docker compose exec turned npm run konto:anlegen -- <username> --administrator
```

The first command builds the image, starts both containers in the background and waits until Turned answers. The second creates the first account and shows its starter password. Turned then runs at `http://localhost:3000`.

| Command | Effect |
|---|---|
| `docker compose logs -f turned` | Shows the server's messages. Ctrl+C ends the display, not the server. |
| `docker compose exec turned npm run passwort:zuruecksetzen -- <username>` | Resets a forgotten password and shows a new starter password once. |
| `docker compose down` | Stops and removes both containers. The data stays. |
| `docker compose up -d --build` | Starts again, with a new image after a change to the code. |
| `docker compose down -v` | Also deletes the data: all accounts, learning data and uploaded files. |

The data is stored in two volumes, which are storage locations that Docker manages outside the containers: `turned-datenbank` for the database and `turned-daten` for the uploaded files and the container's `.env` file.

## Settings for Docker

As usual, settings and API keys go into a `.env` file next to `compose.yaml`, see [Settings](administration.md#settings). The file never ends up in the image. If `BETTER_AUTH_SECRET` or `SCHLUESSEL_GEHEIMNIS` is missing, Turned creates it at the first start and stores it in the volume `turned-daten`. If you delete the volume, you lose the secrets and with them the stored API keys.

| Variable in `.env` | Purpose |
|---|---|
| `BASE_URL` | The address at which people open Turned in the browser, for example `https://learn.example.org`. The default is `http://localhost` with the port from `TURNED_PORT`. If it is wrong, signing in can fail. |
| `VERTRAUTE_URSPRUENGE` | Further addresses from which signing in works, separated by commas. The default is `localhost` and `127.0.0.1` with the port from `TURNED_PORT`. |
| `VERTRAUTER_VERMITTLER` | Only behind a reverse proxy. Name or address of this one proxy, whose header `x-forwarded-for` Turned believes when it limits password guessing. By default Turned ignores the header. |
| `HANDY_ADRESSE` | The address at which a phone reaches Turned, for the QR code of "Photo from phone". On the internet the same as `BASE_URL`, on Wi-Fi for example `http://192.168.1.20:3000`. By default the QR code uses the address at which Turned is open on the computer. |
| `TURNED_PORT` | Port on the computer, 3000 by default. |
| `POSTGRES_PASSWORD` | Required. Password of the database, only letters and digits. Only the Turned container can reach the database. Set it before the first start, after that the stored one applies. |

Set up this way, Turned can only be reached from this computer (`127.0.0.1`). To run it for an institution on a server with its own address, see [docs/server.md](server.md). That guide covers HTTPS, backing up, restoring and updating.

## Changing the database password

If Turned already ran in Docker without a password of your own, your database still uses `turned`. To change it and keep your data:

1. Write `POSTGRES_PASSWORD=turned` into `.env` and run `docker compose up -d --build`.
2. Set the new password: `docker compose exec datenbank psql -U postgres -c "ALTER USER postgres PASSWORD '<new password>'"`
3. Replace `turned` in `.env` with the same new password and run `docker compose up -d`.

## Photo from phone

```
docker compose -f compose.yaml -f compose.handy.yaml up -d
```

This lets the phone reach Turned without any change to your firewall or Wi-Fi. A small program by Cloudflare opens the connection to the outside, you don't need an account. Only the upload page can be reached from the internet. The photos travel encrypted through Cloudflare. If a network blocks the outgoing port 7844, it does not work there. Cloudflare gives no guarantee for such tunnels.

`docker compose up -d --remove-orphans` starts Turned without this connection again. If Turned runs at its own address on the internet, set `HANDY_ADRESSE` instead.

## Updating

Docker does not update Turned by itself, and security fixes only reach you when you update.

1. Stop Turned and [back up the database](server.md#backing-up) and your `.env` file.
2. Get the new code: run `git pull`, or download and unpack the new ZIP. With a ZIP, move `.env` from the old folder into the new one. The new folder needs the same name as the old one, otherwise Docker creates new, empty volumes. Files starting with a dot can be hidden.
3. Choose "Update" in the start script or run `docker compose up -d --build`.

Your data is in the volumes and stays.
