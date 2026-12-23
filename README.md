<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/01-logos/svg/chatclerk-logo-horizontal-white.svg">
    <img alt="ChatClerk" src="brand/01-logos/svg/chatclerk-logo.svg" width="320">
  </picture>
</h1>

**English** · [Português (Brasil)](README.pt-BR.md)

Open-source WhatsApp assistant that runs on your own machine, answers with Claude and calls a human when it doesn't know.

- Connects by QR code, like WhatsApp Web.
- Answers only from what you write in the dashboard.
- Notifies your team when information is missing or the customer asks for a person.
- Goes quiet when someone on your team replies, from the dashboard or the phone.
- Shows what Claude costs, in total and per conversation.
- Starts turned off, with a test mode for chosen numbers.

> [!WARNING]
> **ChatClerk does not use the official API.** This violates WhatsApp's terms, and the number may be banned. Use a separate number, never your company's main one, and don't send bulk messages. Not affiliated with WhatsApp, Meta or Anthropic.

> [!NOTE]
> The dashboard starts in Portuguese. Pick **English** in the selector at the top; alerts to your team follow that choice. The assistant always replies in the customer's language.

## Install

```sh
git clone https://github.com/dougbrunos/ChatClerk.git
cd ChatClerk
```

### With Docker

```sh
docker compose up -d --build
docker compose exec chatclerk claude auth login   # only if you don't use an API key
docker compose exec chatclerk cat data/password.txt
```

### Without Docker (Node 24 or newer)

```sh
npm ci
npm start
```

Open <http://localhost:3333> with any username and the password shown in the terminal (also in `data/password.txt`).

## Getting started

1. In **Knowledge**, fill in the topics about your company: hours, address, questions and answers. No Markdown needed; the dashboard writes the files.
2. In **Test**, chat with it without using WhatsApp.
3. Scan the QR code with your phone.
4. In **Settings**, start in **Test** mode with only your own number. Turn it on for everyone once you're happy with it.

If the number uses WhatsApp Business, turn off its automatic greeting and away messages: ChatClerk mistakes them for replies from your team and goes quiet.

## Upgrading from 0.1.0

File, variable and database names are now in English. On first start ChatClerk renames `dados/` to `data/` and converts the database; the old `.env` names still work. Stop the old version and back up `dados/` first: 0.1.0 can't open the converted data. If you wrote your own Docker setup, mount the volume at `/app/data`.

## Claude account

| | When to use |
|---|---|
| **API key** (`ANTHROPIC_API_KEY` in `.env`) | Serving customers in production |
| **Subscription** (Claude Code login) | Testing and personal use |

[Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance) expect individual use of subscriptions and ask for an API key for products and services. Serving customers with a subscription is a gray area at best, and that decision is up to whoever installs it. Claude Code itself handles the login; ChatClerk never reads or stores that credential.

## When the bot doesn't reply

- It is turned off, or the number isn't on the test list.
- Your team has the conversation. The pause lasts 12 hours, and **Return to bot** ends it early.
- The message arrived more than 10 minutes ago, while ChatClerk was offline.
- It has already replied 20 times in one hour in the same conversation. This prevents endless bot-to-bot chats.
- It is a group, status or channel.

## Data and privacy

Everything is stored in `data/` (with Docker, in the `dados` volume): WhatsApp session, conversations and knowledge. Anyone with that folder has access to your WhatsApp. The conversations it handles are sent to Anthropic to generate replies and are kept until you delete them. Account for this in your privacy policy (GDPR, LGPD or similar).

Claude runs with no tools: it can't access files, the terminal or the internet. Even so, treat everything in **Knowledge** as public, since a persistent customer may be able to extract it.

## Development

```sh
npm test
npm run check
```

`npm run dev` replaces `npm start` while you code: open <http://localhost:5173>. The dashboard updates in place and the server restarts on its own, reconnecting to WhatsApp each time. Add shadcn/ui components with `npx shadcn@latest add <name> -c web`.

| File | Role |
|---|---|
| `src/assistant.ts` | Rules: when to reply, stay quiet and hand off |
| `src/claude.ts` | Prompt and Claude call |
| `src/whatsapp.ts` | WhatsApp connection (Baileys) |
| `src/dashboard.ts` | Dashboard server |
| `web/` | Dashboard (React, Tailwind, shadcn/ui) |
| `src/database.ts` | SQLite |

## License

[AGPL-3.0](LICENSE). Anyone offering a modified version as a service must publish its source code.
