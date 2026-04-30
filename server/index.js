// Express server — mounts every /api route and reads credentials from /.env.
//
// Boots on PORT (default 8787). The Vite dev server proxies /api here.

// MUST be the first import — loads .env before any route module is evaluated,
// otherwise route-level `const X = process.env.X` reads stale/undefined values.
import './load-env.js';

import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import gmailRouter from './routes/gmail.js';
import slackRouter from './routes/slack.js';
import hubspotRouter from './routes/hubspot.js';
import sheetsRouter from './routes/sheets.js';
import aiRouter from './routes/ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = Number(process.env.PORT) || 8787;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: '1mb' }));

// Tiny request logger — handy when a widget says "stuck loading".
app.use((req, _res, next) => {
  if (req.path.startsWith('/api')) {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Team Messages widget pulls from both Gmail + Slack, then asks Gemini to
// pick the most important ones for an exec audience. Cached for 5 minutes
// because Gemini's free tier rate-limits aggressively.
const messagesCache = new Map(); // key -> { value, expiresAt }
const MESSAGES_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min — exec dashboards aren't real-time
// AI ranks the full set of recent messages; we don't artificially cap it
// because that would defeat the point of having an AI sift through volume.
const RANK_CANDIDATE_CAP = 60;

app.get('/api/messages', async (req, res) => {
  const { fetchGmailThreads } = await import('./routes/gmail.js');
  const { fetchSlackMessages } = await import('./routes/slack.js');
  const { rankImportantMessages } = await import('./routes/ai.js');

  // Slack window: how far back to scan channel history. Default 7 days
  // because Slack bots have no concept of "unread" — wider window
  // compensates by giving the AI more candidates to rank.
  const slackHours = Number(req.query.slackHours) || 24 * 7;
  const limit = Math.max(1, Math.min(20, Number(req.query.limit) || 5));
  const cacheKey = `unread|${slackHours}|${limit}`;

  const cached = messagesCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({ ...cached.value, cached: true });
  }

  const slackSinceMs = Date.now() - slackHours * 60 * 60 * 1000;
  const [gmail, slack] = await Promise.allSettled([
    // No sinceMs → fetchGmailThreads returns all UNREAD inbox threads.
    fetchGmailThreads({ max: 100 }),
    fetchSlackMessages({ sinceMs: slackSinceMs }),
  ]);

  const items = [];
  const errors = [];

  if (gmail.status === 'fulfilled') items.push(...gmail.value);
  else errors.push(`gmail: ${gmail.reason?.message || gmail.reason}`);

  if (slack.status === 'fulfilled') items.push(...slack.value);
  else errors.push(`slack: ${slack.reason?.message || slack.reason}`);

  items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  // Cap the candidate set so we never send a thousand-message firehose to
  // Gemini, which both costs more and blows up the prompt.
  const candidates = items.slice(0, RANK_CANDIDATE_CAP);

  let ranked;
  try {
    ranked = await rankImportantMessages(candidates, limit);
  } catch (err) {
    errors.push(`ai-rank: ${err.message}`);
    ranked = candidates.slice(0, limit);
  }

  const payload = {
    data: ranked,
    totalConsidered: items.length,
    errors: errors.length ? errors : undefined,
  };
  messagesCache.set(cacheKey, {
    value: payload,
    expiresAt: Date.now() + MESSAGES_CACHE_TTL_MS,
  });
  res.json(payload);
});

app.use('/api/messages/gmail', gmailRouter);
app.use('/api/messages/slack', slackRouter);
app.use('/api/leads', hubspotRouter);
app.use('/api', sheetsRouter); // mounts /api/projects + /api/financials
app.use('/api/ai', aiRouter);

// Anything else under /api → 404 with a JSON body so the widgets can show it.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown API route' });
});

// In production we serve the built React app from /client/dist alongside the
// API — one service, one URL, one deploy. In dev, /client/dist won't exist
// (Vite serves the client on :5173), so we just skip this block.
const clientDist = path.resolve(__dirname, '..', 'client', 'dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  // SPA fallback: any non-/api GET serves index.html so client-side routes
  // (if added later) don't 404 on refresh.
  app.get(/^\/(?!api).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  console.log(`Serving client from ${clientDist}`);
} else {
  console.log('No client/dist found — API-only mode (run `npm run dev` for the UI on :5173).');
}

// Generic error handler — every route should already JSON-ify its errors,
// but this catches anything that slips through.
app.use((err, _req, res, _next) => {
  console.error('[unhandled]', err);
  res.status(500).json({ error: err?.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
  console.log(`CORS origin: ${CLIENT_ORIGIN}`);
});
