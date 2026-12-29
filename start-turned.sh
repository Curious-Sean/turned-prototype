#!/bin/sh
# Starts Turned in Docker on macOS and Linux. Run it in the terminal: sh start-turned.sh
# The first run sets Turned up, every later run shows a menu.
# The script needs no administrator rights and downloads no other scripts. Docker downloads the images that
# compose.yaml and the Dockerfile name. docs/docker.md lists the same commands for doing it by hand.

# Work in the folder of this script, where compose.yaml is.
cd "$(dirname "$0")" || exit 1

# A password for another project in your terminal must not replace the one in .env.
unset POSTGRES_PASSWORD

fail() {
  echo
  echo "[Error] $1"
  exit 1
}

# Is there a database password in .env?
has_password() {
  grep -Eq '^[[:space:]]*POSTGRES_PASSWORD[[:space:]]*=[[:space:]]*[^[:space:]]' .env 2>/dev/null
}

# Did Turned already store data in Docker? Docker Compose names the volume after this folder.
# The placeholder password only lets "config" run, it is not stored.
has_database() {
  settings=$(POSTGRES_PASSWORD=placeholder docker compose config) || fail "Docker Compose cannot read compose.yaml. Update Docker, Turned needs Docker Compose 2.24 or later."
  volume=$(echo "$settings" | sed -n 's/^ *name: *\(.*_turned-datenbank\)$/\1/p')
  [ -n "$volume" ] || fail "The volume of the database is missing in compose.yaml."
  docker volume inspect "$volume" >/dev/null 2>&1
}

# Add a random database password to .env. Everything already in the file stays.
create_password() {
  password=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 40)
  [ "${#password}" -eq 40 ] || fail "Could not create a database password."
  # Only you can read a newly created .env.
  (umask 077 && printf '\nPOSTGRES_PASSWORD=%s\n' "$password" >>.env) || fail "Could not write the file .env."
  echo "Created a database password in the file .env. Keep this file."
}

# Start the containers and wait until the sign-in page answers. Docker builds Turned if it has not been built yet.
start() {
  echo "Starting Turned. The first time takes several minutes."
  docker compose up -d --remove-orphans --wait --wait-timeout 600 ||
    fail "Turned did not start. Messages of the server: docker compose logs turned"
}

# Ask for a username until one is given.
ask_name() {
  name=
  while [ -z "$name" ]; do
    printf 'Username: '
    read -r name || exit 1
  done
}

# Create the first account as administrator, if there is no account yet.
first_account() {
  accounts=$(docker compose exec -T datenbank psql -U postgres -tAc 'select count(*) from person') ||
    fail "Could not read the accounts."
  [ "$accounts" = 0 ] || return 0
  echo
  echo "Create your account. It gets the administrator role. Choose a username."
  ask_name
  until docker compose exec turned npm run konto:anlegen -- "$name" --administrator; do
    echo "That did not work, see the message above. Choose another username."
    ask_name
  done
  echo
  echo "\"Startpasswort\" is your start password. Write it down, it appears only once."
  printf 'Then press Enter to open Turned. '
  read -r _ || exit 1
}

# Open Turned in the browser, on the port that Docker uses.
open_browser() {
  address="http://localhost:$(docker compose port turned 3000 | sed 's/.*://')"
  if [ "$(uname)" = Darwin ]; then
    open "$address"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$address" >/dev/null 2>&1
  fi
  echo "Turned is running: $address"
}

# Is Docker installed and running?
command -v docker >/dev/null 2>&1 ||
  fail "Docker is missing. Install Docker Desktop from https://www.docker.com/products/docker-desktop/ and run this script again."
docker info >/dev/null 2>&1 ||
  fail "Docker does not answer. Start Docker Desktop, wait until it is running, then run this script again. On Linux without Docker Desktop, your user also needs access to Docker: https://docs.docker.com/engine/install/linux-postinstall/"
docker compose version >/dev/null 2>&1 ||
  fail "Docker Compose is missing. Install it from https://docs.docker.com/compose/install/ and run this script again."

# First run: there is no database yet.
if ! has_database; then
  has_password || create_password
  start
  first_account
  open_browser
  exit 0
fi

# There is a database, but its password is not in .env. A new password would lock Turned out of its data.
has_password ||
  fail "Turned already has a database, but the file .env contains no POSTGRES_PASSWORD. If you moved Turned to a new folder, copy .env from the old one. Otherwise see \"Changing the database password\" in docs/docker.md."

echo
echo "  Turned"
echo "  1  Start"
echo "  2  Stop"
echo "  3  Update"
echo "  4  Create an account"
echo "  5  Forgotten password"
echo "  6  Quit"
printf 'Type a number and press Enter: '
read -r choice || exit 1

case "$choice" in
  1)
    start
    first_account
    open_browser
    ;;
  2)
    # Stops and removes the containers. The data stays in the volumes.
    docker compose down --remove-orphans || fail "Turned could not be stopped."
    ;;
  3)
    # The script does not fetch new code itself, it builds the code in this folder.
    echo "First get the new code: with \"git pull\" or as a new ZIP, see \"Updating\" in docs/docker.md."
    printf 'Is the new code in this folder? Type y and press Enter: '
    read -r answer || exit 1
    [ "$answer" = y ] || exit 0
    docker compose build --pull || fail "Turned could not be built. The old version stays."
    start
    open_browser
    ;;
  4)
    start
    ask_name
    docker compose exec turned npm run konto:anlegen -- "$name" || fail "No account created."
    echo "\"Startpasswort\" is the start password. It appears only once."
    ;;
  5)
    start
    ask_name
    docker compose exec turned npm run passwort:zuruecksetzen -- "$name" || fail "The password was not reset."
    echo "\"Startpasswort\" is the new start password. It appears only once."
    ;;
esac
