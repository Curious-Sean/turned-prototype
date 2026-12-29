# Connecting a language model and other services

Turny, the tutor, needs a language model. There are three ways to connect one:

| Way | Cost | Who can use it |
|---|---|---|
| [API key](#entering-api-keys) from Anthropic, OpenAI, Google, Mistral or OpenRouter | The provider charges for usage | Everyone in this Turned |
| [ChatGPT plan](#chatgpt-plan-instead-of-an-api-key) | Counts towards your plan | Each person with their own plan, only if Turned runs on their own computer |
| [Claude Code](#claude-code-instead-of-an-api-key) | Counts towards your Claude subscription | Every account in the Windows or Mac app, otherwise administrators only |

An API key is a password that Turned uses to call a service. You create it in your account with the provider.

## Optional services

Each service unlocks one feature and needs its own key. Turned runs without them.

| Service | Purpose | Without it |
|---|---|---|
| Cohere | Search by meaning: finds passages in the material that are worded differently from the question | The search only finds the exact wording |
| Deepgram | Speak answers through the microphone | The microphone reports an error, typing works. Under "Speech recognition" in the settings, each person can instead choose the connected model if it understands audio, or a downloaded model if Turned runs on their own computer |
| TypeSafe | Jev, a second model that classifies answers before Turny does | Turny decides alone |
| Tavily | Web search for external sources when the material contradicts itself | No web search |

## Entering API keys

1. Sign in with the administrator account and open "Administration" at the top right. It shows the path of an input with one station per service.
2. Click the "Language model" station. Enter the key of your model provider there and choose two models: a strong one for Turny's answers and a cheaper one for auxiliary tasks.
3. Optional: enter further keys at the other stations: "Search in the material" (Cohere), "Decider" (Jev by TypeSafe), "Speech recognition" (Deepgram) and "Web search" (Tavily). Turned sends the service a small test request without personal data. If the service rejects the key, Turned does not save it and shows the reason.

A key takes effect immediately, without a restart. Turned stores it encrypted and afterwards shows only the last four characters. If you prefer to set keys as variables, see [Settings](administration.md#settings). A variable takes precedence over a key entered in the app.

For documents uploaded before the Cohere key was added, the search still only finds the exact wording. Administration offers to catch up on them. This sends their text to Cohere. `npm run embeddings:nachholen` does the same.

## ChatGPT plan instead of an API key

Turny can run on a ChatGPT plan through "Sign in with ChatGPT". Each person signs in with their own ChatGPT account. This access has not been tried with a real plan yet.

It is only available if Turned runs on your own computer: `BASE_URL` and every address in `VERTRAUTE_URSPRUENGE` must start with `http://localhost` or `http://127.0.0.1`. The port in `BASE_URL` must be the one the browser uses, also in Docker, because OpenAI sends the browser back to `http://127.0.0.1:<port>/api/chatgpt/rueckkehr`.

1. In Turned, open "Settings", "Models and keys", station "Language model".
2. Under "ChatGPT", click "Continue with ChatGPT". A new tab opens at OpenAI.
3. Sign in there and allow the use of your plan. Then return to Turned.
4. Turned checks with short calls what works: text, fixed answer format, tools and image. It shows OpenAI's message for each item that does not work.

Your content goes to OpenAI, and usage counts towards your plan. Turned stores the sign-in encrypted with a key derived from `BETTER_AUTH_SECRET`; if that secret changes, everyone signs in again. "Sign out of ChatGPT" revokes it at OpenAI. Turny and the decisions Jev otherwise makes run on the plan. Search by meaning, web search and page recognition still need their own keys, and so does the microphone unless it runs on your computer.

The sign-in follows the code of [LearnHarness](https://github.com/amosblomqvist/learnharness) (commit b7b325f, AGPL-3.0).

## Claude Code instead of an API key

Turny can run through Claude Code, Anthropic's program for the command line. It then uses the Claude subscription that Claude Code is signed in with. In the Windows or Mac app, every account can switch it on. On a server or in Docker, only accounts with the administrator role can.

In the Windows or Mac app, Turned finds Claude Code or downloads it for you, see [Windows](windows.md#claude-code) and [Mac](mac.md#claude-code). Otherwise:

1. Install Claude Code 2.1.259 or later on the computer that runs Turned.
2. Run `claude` once in the terminal there and sign in. Turned does not read or store this login.
3. In Turned, open "Settings", "Models and keys", station "Language model".
4. Choose the models under "Claude Code" and click "Switch on".

If Turned runs in Docker, it does not see the Claude Code on your computer. Search by meaning, the microphone, Jev and web search still need their own keys. It is not clearly regulated whether Anthropic allows the subscription to be used in third-party programs. In the worst case, Anthropic suspends your account.
