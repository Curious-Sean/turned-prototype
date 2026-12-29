# Managing accounts, costs and settings

This guide is for the person who runs Turned. API keys have their own guide, [Connecting a language model and other services](language-model.md).

The commands on this page work in the folder of the code. In Docker, put `docker compose exec turned` in front of them. The Windows and Mac app does not need them.

## Managing accounts

Sign in with an administrator account and open "Administration" at the top right, then "Accounts". There you can:

- create an account. Turned shows its starter password once. Pass it on to the person, who chooses their own password at the first sign-in.
- reset a forgotten password. The person sees at the next sign-in when an administrator reset it.
- lock an account. The person is signed out everywhere and can no longer sign in. Their data stays.
- make a person an administrator or remove the role. Administrators can also change models and API keys, read the reports and use Claude Code on a server. In the Windows or Mac app, every account can use Claude Code.

You cannot lock your own account or remove your own role, so one administrator always remains. If the only administrator forgets their password, reset it with `npm run passwort:zuruecksetzen -- <username>`. In the Windows and Mac app, use "Help", "Forgotten password".

## Cost limit

Turned limits model costs to 5 dollars per person and week. When the limit is reached, Turny pauses until Monday 00:00. The limit also applies to the administrator, but not to calls through a person's own key, a ChatGPT plan or Claude Code.

| What you want to change | How |
|---|---|
| Limit for everyone | Variable `KOSTENLIMIT_DOLLAR_WOCHE`, then restart Turned |
| Limit for one person | `npm run kostenlimit:setzen -- <username> <dollars>` |
| Back to the limit for everyone | `npm run kostenlimit:setzen -- <username> start` |

## Settings

The settings are in the file `.env` in the app folder or in the environment. The file contains secrets and never belongs in the repository.

| Variable | Purpose |
|---|---|
| `BETTER_AUTH_SECRET` | Secret for logins and for encrypting stored API keys. If it is missing, Turned creates one at the first start and writes it to `.env`. Back it up, without it the stored keys can no longer be read. |
| `TURNY_ANBIETER`, `TURNY_MODELL` | Provider and model for Turny. The default is Anthropic. |
| `TURNY_ANBIETER_GUENSTIG`, `TURNY_MODELL_GUENSTIG` | Optional. Cheaper model for auxiliary tasks such as image descriptions. By default Turny's model does them. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `MISTRAL_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY` | Key of the chosen provider, can also be entered in Administration. |
| `COHERE_API_KEY` | Optional, can also be entered in Administration. Search by meaning. Without it, Turned only searches for the exact wording. |
| `DEEPGRAM_API_KEY` | Optional, can also be entered in Administration. Transcription of the microphone. |
| `TYPESAFE_API_KEY` | Optional, can also be entered in Administration. Jev, the decider before Turny. |
| `TAVILY_API_KEY` | Optional, can also be entered in Administration. Web search. |
| `SCHLUESSEL_GEHEIMNIS` | Secret, at least 32 characters, for encrypting the API keys that people store in their own settings. If it is missing, Turned creates one at the first start and writes it to `.env`. Back it up, without it these keys can no longer be read. |
| `KOSTENLIMIT_DOLLAR_WOCHE` | Cost limit in dollars per person and week, 5 by default. |
| `BETREIBER_NAME`, `BETREIBER_KONTAKT` | Who runs this instance, shown in the legal notice: a name and an email address or web address. Without them, the legal notice says that no operator is entered. If other people use your instance, fill them in. |
| `DATABASE_URL` | Only for production. In development the bundled database applies. |
| `HOST` | Address on which the server accepts connections. The default is `127.0.0.1`, meaning only this computer. In the container the Dockerfile sets `0.0.0.0`. |
| `ENV_DATEI` | Location of the `.env` file if it is not in the app folder. In the container `/daten/.env`. |

Docker has a few more, see [Settings for Docker](docker.md#settings-for-docker).
