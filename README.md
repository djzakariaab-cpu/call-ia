# Call-IA

**An AI call center for any business.** Call-IA creates AI phone agents that answer and place calls, book appointments, take restaurant orders, and capture leads. Agents speak English, French, Spanish, German, Italian and Portuguese; the dashboard is in English and French.

**Live demo, no signup:** https://call-ia.com/demo?lang=en

## Features

- **Agent Studio:** describe the agent you want in plain language and Claude writes it. Fine-tune it the same way, pick a voice and a model, attach a knowledge base, then test it with a call.
- **Outbound campaigns:** call a whole contact list with scheduling, retries and lead capture.
- **Inbound agents:** answer calls, book appointments, and take restaurant reservations and orders.
- **Call history:** recordings, transcripts, summaries and analytics.
- **Teams:** each organization's data is kept separate, with roles and usage limits.
- **Abuse protection:** signup and SMS limits, a country allowlist for calls, signed webhooks, and email and phone verification.

## How it works

```
React dashboard ──> Flask API ──> ElevenLabs agent ──> Twilio ──> phone
                       │    ▲            │
                       │    └── live tools and call results
                       └──> Claude (writes and edits agents)
```

| Part | Built with |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Python, Flask, SQLAlchemy, Waitress |
| Voice | ElevenLabs Agents |
| Phone and SMS | Twilio |
| Agent builder | Claude (Anthropic API) |

## Run it locally

You need Python 3.10+, Node.js 20+, and your own ElevenLabs, Twilio and Anthropic accounts.

```bash
# Backend settings
cd backend
cp .env.example .env          # then fill in your own keys
pip install -r requirements.txt

# Frontend
cd ../frontend
cp .env.example .env          # optional: agents for the /demo page
npm install
npm run build

# Start (serves the API and the site on http://localhost:5000)
cd ../backend
python serve.py
```

The account registered with `OWNER_EMAIL` becomes the platform owner. Calls and verification texts only go to Canada, the US and France until you change `CALL_ALLOWED_REGIONS` and `SMS_ALLOWED_REGIONS`; set `DEFAULT_TIMEZONE` for your region. Placing calls costs money on your ElevenLabs and Twilio accounts.

### Tests

They use temporary databases.

```bash
cd backend
PYTHONPATH=. python tests/test_security.py
```

## Security

No keys or customer data are stored in this repository. Secrets are read from `.env`, which Git ignores. To report a vulnerability, email contact@call-ia.com instead of opening a public issue.

## Calling rules

Laws on AI calls, consent, recording and do-not-call lists differ by country and usually follow the person you call. You are responsible for respecting them.

## License

Copyright (c) 2026 Call-IA. Licensed under the [GNU AGPL v3](LICENSE): you may use, change and share this code, but if you run a modified version as an online service you must publish your changes under the same license.
