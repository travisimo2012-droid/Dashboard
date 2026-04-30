# CLAUDE.md

Notes for Claude (and humans using Cowork) when customizing this dashboard for a new client. Written so a future session can land here cold and ship a change in one sitting.

## What this app is

A leadership dashboard. One page, five widgets, one Express backend. The backend is the only thing that holds credentials — the React app talks to it over `/api/*` and never sees a key.

```
Browser (React)  ──/api/...──▶  Express  ──▶  Gmail / Slack / HubSpot / Google Sheets
                                       └──▶  Anthropic (Claude) + Gemini  (AI Assistant)
```

**Dev vs. prod.** In dev (`npm run dev`) the React app is served by Vite on :5173 and proxies `/api` to Express on :8787. In prod (`npm start`) Express serves both — the built client from `/client/dist` and the API — on a single port. Same code, different transport. This means production is one deployable service.

## Repo map

```
/client                  React + Vite frontend
  /src
    App.jsx              Shell, header, theme tokens, mounts <Dashboard/>
    Dashboard.jsx        CSS grid laying out the 5 widgets
    /widgets
      TeamMessages.jsx   GET /api/messages   (Gmail + Slack merged)
      SalesLeads.jsx     GET /api/leads      (HubSpot)
      ProjectsAtRisk.jsx GET /api/projects   (Sheets)
      Financials.jsx     GET /api/financials (Sheets)
      AIAssistant.jsx    POST /api/ai/chat   (Claude, with Gemini-backed tools)
    main.jsx             Vite entry
    styles.css           Dark/neutral theme tokens
  vite.config.js         Dev proxy: /api → http://localhost:${PORT}
  package.json

/server                  Express backend
  index.js               Boot, CORS, mounts routers below
  /routes
    gmail.js             /api/messages/gmail  — list threads
    slack.js             /api/messages/slack  — list recent messages
    hubspot.js           /api/leads           — un-responded contacts/deals
    sheets.js            /api/projects, /api/financials
    ai.js                /api/ai/chat         — Claude + tool loop
  package.json

.env                     Real credentials (git-ignored)
.env.example             Template, every key documented
README.md                Human-facing setup + handoff notes
```

## Where to make changes

- **Add a new widget** → create `/client/src/widgets/<Name>.jsx`, import + place it in `Dashboard.jsx`'s grid, and add a server route in `/server/routes/<source>.js` mounted from `server/index.js`.
- **Swap a data source** (e.g. Salesforce instead of HubSpot) → keep the route path (`/api/leads`) and the response shape; only `server/routes/hubspot.js` should change. Widgets stay untouched.
- **Tweak the AI assistant's behavior** → `server/routes/ai.js`. The system prompt, the tool list it can call, and the Gemini summarizer all live there.
- **Add a tool the assistant can call** → in `server/routes/ai.js`, append to the `tools` array and add a handler in `executeTool()`. The pattern: tool calls a backend endpoint internally, runs the result through Gemini for compression, returns text to Claude.
- **Theme/branding** → `client/src/styles.css` (CSS variables at the top) and the header in `App.jsx`.

## Conventions worth knowing

- **One env file at the root.** Both client and server read from `/.env`. The client only sees `VITE_`-prefixed values (none right now — the client doesn't need any).
- **All widgets follow the same shape.** They have a `loading`, `error`, and `data` state, and render a `<WidgetCard>` chrome. Reuse the pattern when adding new ones.
- **Error envelopes.** Every API route returns either `{ data: ... }` or `{ error: "human-readable message" }`. Widgets surface the `error` string directly.
- **Loading state is required.** The spec calls for it — every widget renders a skeleton or "Loading…" while fetching.
- **Don't put secrets in the client.** If you find yourself reaching for `import.meta.env.SOMETHING_KEY`, stop — proxy it through the server instead.

## How the AI assistant works

`/server/routes/ai.js` runs a small tool-use loop on Gemini:

1. User message lands in `/api/ai/chat`.
2. We call Gemini 2.5 Flash with a system prompt and the five tool declarations (`search_gmail`, `search_slack`, `lookup_leads`, `read_financials`, `read_projects`).
3. If Gemini returns `functionCalls`, we execute them in parallel. Each tool returns raw JSON (truncated to 20K chars) that goes back into Gemini's chat.
4. Loop (max 6 hops) until Gemini returns plain text. That's the reply.

Why Gemini-only: original brief specified low-cost LLM. Gemini Flash is ~20x cheaper than Claude Sonnet per token and handles the tool-use pattern fine for this scope. One model, one API key, one bill.

Team Messages widget *also* uses Gemini Flash via `rankImportantMessages()` in the same file — re-ranks the merged Gmail+Slack feed by exec-relevance and returns top 5.

## Local dev

```bash
npm run install:all   # installs both client + server
npm run dev           # boots both, server :8787, client :5173
```

When the user says "I just changed the .env" — remind them to restart `npm run dev`. Env is only read at boot.

## Common customization requests

- _"Show only the last 24 hours in Team Messages."_ → `since` filter is already a query param on `/api/messages`. The widget passes 24h by default; bump or expose in the UI.
- _"Add a Stripe widget."_ → new route `server/routes/stripe.js`, new widget `client/src/widgets/Stripe.jsx`, drop into `Dashboard.jsx`.
- _"The AI should be able to send email."_ → add a `send_gmail` tool in `ai.js` and a `POST /api/messages/gmail/send` route. Heads up: this changes the OAuth scope from `gmail.readonly` to `gmail.send` — the user will need to re-grant.

## What NOT to do

- Don't call third-party APIs from the React app. Always proxy through `/server/routes/*`.
- Don't store credentials in code or in committed files. `.env` only.
- Don't change the model string (`gemini-2.5-flash`) without a reason — it's the cheap-but-capable balance the project picked.
- Don't add `node_modules/`, `.env`, or `dist/` to git. `.gitignore` covers these.
