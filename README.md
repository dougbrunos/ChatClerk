<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/src/assets/logo-dark.svg">
    <img alt="ChatClerk" src="web/src/assets/logo.svg" width="320">
  </picture>
</h1>

**English** · [Português (Brasil)](README.pt-BR.md)

Open-source WhatsApp assistant that runs on your own machine, answers with Claude or Gemini and calls a human when it doesn't know.

- Connects by QR code, like WhatsApp Web.
- Answers only from what you write in the dashboard.
- Notifies your team when information is missing or the customer asks for a person, choosing who to alert by group.
- Sorts conversations into groups, such as units or departments, so each person sees theirs first.
- Goes quiet when someone on your team replies, from the dashboard or the phone.
- Lists the questions it couldn't answer, so you can add them to Knowledge.
- Understands images and, with a transcription service, voice messages.
- Sends text, images and voice messages from the dashboard.
- Lets you switch between Claude and Gemini in the dashboard.
- Shows what the AI costs, in total, per model and per conversation, in the currency you choose, with an optional daily limit.
- Starts turned off, with a test mode for chosen numbers.

> [!WARNING]
> **ChatClerk does not use the official API.** This violates WhatsApp's terms, and the number may be banned. Use a separate number, never your company's main one, and don't send bulk messages. Not affiliated with WhatsApp, Meta, Anthropic or Google.

## Install

```sh
git clone https://github.com/dougbrunos/ChatClerk.git
cd ChatClerk
cp .env.example .env
chmod 600 .env   # only your user can read it
```

Open `.env` and set `DASHBOARD_PASSWORD`, with at least 8 characters. ChatClerk doesn't start without it.

### With Docker

```sh
docker compose up -d --build
docker compose exec chatclerk claude auth login   # only to use Claude without an API key
```

### Without Docker (Node 24 or newer)

To send voice messages from the dashboard, also install [ffmpeg](https://ffmpeg.org/download.html). The Docker image already has it.

```sh
npm ci
npm start
```

Open <http://localhost:3333> and sign in as `admin` with the password you chose.

## Getting started

1. In **Knowledge**, fill in the topics about your company: hours, address, questions and answers. No Markdown needed; the dashboard writes the files.
2. In **Test**, chat with it without using WhatsApp.
3. Scan the QR code with your phone.
4. In **Settings**, start in **Testing** mode with only your own number. Turn it on for everyone once you're happy with it.
5. In **Team**, create groups for your units or departments, with when to use each one and who gets the alerts. The bot sorts conversations into them. Names and descriptions go to the AI; the group numbers don't.
6. Also in **Team**, give access to whoever will use the dashboard.
7. In **Settings**, turn on alerts in this browser and, if you like, set a daily spending limit.

If the number uses WhatsApp Business, turn off its automatic greeting and away messages: ChatClerk mistakes them for replies from your team and goes quiet.

## Voice messages

By default, the bot doesn't listen to audio and asks the customer to write. To understand voice messages for free, with no usage limit and without the audio leaving your machine, run Whisper next to ChatClerk (needs Docker):

```sh
docker compose up -d whisper
```

Then add this to `.env` and restart ChatClerk:

```sh
TRANSCRIPTION_URL=http://localhost:8178/v1   # http://whisper:8000/v1 if ChatClerk runs in Docker
TRANSCRIPTION_MODEL=Systran/faster-whisper-small
TRANSCRIPTION_LANGUAGE=en                    # leave out to detect the language, at half the speed
```

The first start downloads about 1.5 GB and takes up 4 GB of disk. Expect roughly half the length of the audio in processing time on a laptop. Paid services in OpenAI's format also work, with `TRANSCRIPTION_KEY`; they receive the audio, and their cost doesn't show in **Usage** or count toward the daily limit.

## Choosing the AI

Pick the model in **Settings**, under **AI that replies**. It applies from the next message, and to **Test** too, so you can compare answers before serving customers. Until you choose, `MODEL` from `.env` applies, or Claude Sonnet.

### Gemini

1. Create a key in [Google AI Studio](https://aistudio.google.com/apikey), in a project **with billing turned on**.
2. Put it in `.env` as `GEMINI_API_KEY` and restart ChatClerk.

Don't serve customers on the free plan: under [Google's terms](https://ai.google.dev/gemini-api/terms), it may use the conversations to improve its products, people may read them, and you must not send personal data. The free plan also can't be offered to users in the European Economic Area, Switzerland or the United Kingdom. ChatClerk asks Google not to store the conversations.

Google only reports tokens, so ChatClerk works out the cost from the prices in `src/gemini.ts`. If Google changes them, **Usage** and the daily limit will be off until that file is updated.

### Claude

| | When to use |
|---|---|
| **API key** (`ANTHROPIC_API_KEY` in `.env`) | Serving customers in production |
| **Subscription** (Claude Code login) | Testing and personal use |

[Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance) expect individual use of subscriptions and ask for an API key for products and services. Serving customers with a subscription is a gray area at best, and that decision is up to whoever installs it. Claude Code itself handles the login; ChatClerk never reads or stores that credential.

## When the bot doesn't reply

- It is turned off, or the number isn't on the test list.
- Your team has the conversation. The pause lasts 12 hours, and **Return to bot** ends it early. A request for assistance stays marked until someone replies or returns it to the bot.
- The daily spending limit was reached.
- The message arrived more than 10 minutes ago, while ChatClerk was offline. The conversation is marked as needing assistance and your team is alerted.
- It has already replied 20 times in one hour in the same conversation. This prevents endless bot-to-bot chats.
- It is a group, status or channel.

## Dashboard access

- **Administrators** do everything. **Attendants** only read and answer conversations. Each person signs in with a username and has a name, which customers see before their replies: `*Maria Joaquina* : Hello!`. Voice messages, the `admin` user and replies from the phone go without a name.
- The `admin` user always exists, with the password from `DASHBOARD_PASSWORD`, in `.env`. Changing it signs everyone out. People can't change their own password: an administrator does it in **Team**.
- Five wrong passwords lock that user's sign-in for 5 minutes. Sessions last 30 days.
- The dashboard only opens on this machine. For access from elsewhere, use a VPN or an HTTPS proxy: without them, passwords travel unprotected.

## Data and privacy

Everything is stored in `data/` (with Docker, in the `dados` volume): WhatsApp session, conversations, with their images and audio, and knowledge. Anyone with that folder has access to your WhatsApp. The conversations it handles are sent to the chosen AI, Anthropic's or Google's, to generate replies and are kept until you delete them, one by one, from the dashboard. If someone picks a currency other than the dollar in **Usage**, ChatClerk gets the exchange rate from [Frankfurter](https://frankfurter.dev), without sending any of your data. Images sent from the dashboard lose hidden data, such as where the photo was taken. Account for this in your privacy policy (GDPR, LGPD or similar).

The AI runs with no tools: it can't access files, the terminal or the internet. Even so, treat everything in **Knowledge** as public, since a persistent customer may be able to extract it.

## Development

```sh
npm test
npm run check
```

`npm run dev` replaces `npm start` while you code: open <http://localhost:5173>. The dashboard updates in place and the server restarts on its own, reconnecting to WhatsApp each time. Add shadcn/ui components with `npx shadcn@latest add <name> -c web`.

| File | Role |
|---|---|
| `src/assistant.ts` | Rules: when to reply, stay quiet and hand off |
| `src/responder.ts` | Prompt and choice of AI |
| `src/claude.ts`, `src/gemini.ts` | Call to each AI |
| `src/models.ts` | Models offered in the dashboard |
| `src/whatsapp.ts` | WhatsApp connection (Baileys) |
| `src/dashboard.ts` | Dashboard server |
| `src/auth.ts` | Accounts, passwords and sessions |
| `web/` | Dashboard (React, Tailwind, shadcn/ui) |
| `src/database.ts` | SQLite |

## License

[AGPL-3.0](LICENSE). Anyone offering a modified version as a service must publish its source code.
