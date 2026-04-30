# Leadership Dashboard

A single-screen dashboard for the leadership team (CEO / COO / CFO). Pulls live data from Gmail, Slack, HubSpot, and Google Sheets, and includes an AI assistant chat panel that can search and summarize across all of them.

## What's in the box

Five widgets, arranged on one page:

1. **Team Messages** — recent Gmail threads + Slack messages, sorted by urgency and recency.
2. **New Sales Leads** — HubSpot contacts/deals that haven't been responded to.
3. **Projects at Risk** — pulled from a Google Sheet, flagged when budget / quality / timeline is off track.
4. **Financials** — revenue and upcoming payments from a Google Sheet.
5. **AI Assistant** — chat panel powered by Claude. Asks Claude to plan, then uses Gemini-powered tools to fetch and summarize data from any of the connected sources.

## Tech stack

- **Frontend:** React + Vite (`/client`)
- **Backend:** Node.js + Express (`/server`) — keeps every API key on the server side; the browser never sees credentials.
- **AI:** Gemini `gemini-2.5-flash` — drives both the assistant's reasoning and the Team Messages ranking. Single-model setup chosen for cost (~20x cheaper per token than Claude Sonnet) and simplicity.

## Quick start

```bash
# 1. Install everything
npm run install:all

# 2. Set up credentials
cp .env.example .env
#   then open .env and fill in the values

# 3. Run server + client together
npm run dev
```

- Server runs on http://localhost:8787
- Client runs on http://localhost:5173 and proxies `/api/*` to the server.

## Project layout

```
/client                React + Vite app
  /src
    /widgets           One file per dashboard card
    Dashboard.jsx      Grid layout for the five widgets
    App.jsx            App shell, header, theming
/server                Express API
  index.js             Boot, CORS, route mounting
  /routes
    gmail.js           Gmail thread fetch
    slack.js           Slack channel/search fetch
    hubspot.js         HubSpot leads fetch
    sheets.js          Google Sheets — projects + financials
    ai.js              Claude chat + Gemini-powered tools
.env                   Real credentials (git-ignored)
.env.example           Template — commit this, not .env
CLAUDE.md              Notes for Cowork / Claude when customizing
```

## Credentials & client handoff

Every key lives in a single `.env` file at the project root. To hand the dashboard off to a new client:

1. **Copy the template.** `cp .env.example .env`.
2. **Fill the values, top to bottom.** `.env.example` has comments for every key — what it's for, where to get it, and what scopes / sharing it needs.
3. **Restart the server** (`npm run dev`) so the new values are picked up — the server only reads `.env` at boot.
4. **Smoke-test each widget.** Open the dashboard and confirm each card loads. If a widget shows a credential error, the message will tell you which env var to check.
5. **Don't commit `.env`.** It's already in `.gitignore`. Hand the values to the client out-of-band (password manager, 1Password vault, etc.).

### Per-source credential checklist

| Source | What you need | Where to get it |
|---|---|---|
| Gemini | API key (paid tier recommended) | https://aistudio.google.com/app/apikey |
| Gmail | OAuth client + refresh token | Google Cloud Console → OAuth → grant `gmail.readonly` |
| Slack | Bot token (and user token for search) | https://api.slack.com/apps → install to workspace |
| HubSpot | Private App access token | Settings → Integrations → Private Apps |
| Google Sheets | Service account JSON, shared on the sheets | Google Cloud Console → IAM → Service Accounts |

Read access is enough for every source — the dashboard doesn't write anywhere.

## Production / deployment

In production, the Express server serves *both* the API and the built React app from a single URL — one service, one deploy. Any host that runs Node.js works (Render, Railway, Fly.io, Heroku, a plain Linux VM).

Recommended: **Render** (free tier is enough for a small leadership team).

1. Push this repo to GitHub.
2. In Render, create a new **Web Service**, point it at the repo.
3. Settings:
   - Build Command: `npm run build`
   - Start Command: `npm start`
   - Environment: Node 20+
4. In the **Environment Variables** tab, paste every key from your `.env` file (Render's UI has an "Add from .env" bulk paste option).
5. Deploy. Render hands you a public URL like `your-dashboard.onrender.com`.

Updates after the first deploy: push to the connected branch on GitHub, Render auto-redeploys. Same flow whether you change code by hand or via Cowork.

Other notes:
- `CLIENT_ORIGIN` only matters in dev — in production the client is same-origin with the API, so CORS is a no-op.
- Rotate the API keys when you change clients — never reuse one customer's keys for another.

## Troubleshooting

- **Widget stuck loading:** open the browser devtools network tab — the failing `/api/...` call has the error message in its response body.
- **`401` from Gmail:** the refresh token has been revoked. Re-grant in OAuth Playground.
- **`403` from Sheets:** the service account email isn't shared on the sheet. Open the sheet → Share → paste the service account email (it's in the JSON key under `client_email`).
- **AI assistant errors:** check `ANTHROPIC_API_KEY` and `GEMINI_API_KEY`. The assistant streams errors back into the chat panel.
