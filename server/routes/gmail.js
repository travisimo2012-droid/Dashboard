// Gmail — recent threads from the leadership user's inbox.
//
// Auth: OAuth2 with a long-lived refresh token. The user grants once, we
// store the refresh token in .env, and the server uses it to mint short-lived
// access tokens on demand.

import { Router } from 'express';
import { google } from 'googleapis';

const router = Router();

function getOAuthClient() {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_OAUTH_REDIRECT_URI,
    GMAIL_REFRESH_TOKEN,
  } = process.env;

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GMAIL_REFRESH_TOKEN) {
    throw new Error(
      'Gmail not configured — set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN in .env'
    );
  }

  const oauth2 = new google.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_OAUTH_REDIRECT_URI
  );
  oauth2.setCredentials({ refresh_token: GMAIL_REFRESH_TOKEN });
  return oauth2;
}

// Heuristic urgency score (0–100). Cheap to compute, no model needed.
// Real urgency is fed back through the AI Assistant when the user asks.
function scoreUrgency({ subject = '', snippet = '', labels = [] }) {
  const text = `${subject} ${snippet}`.toLowerCase();
  let score = 30;
  if (labels.includes('IMPORTANT')) score += 30;
  if (labels.includes('STARRED')) score += 15;
  if (/\burgent\b|\basap\b|\bemergency\b/i.test(text)) score += 30;
  if (/\b(today|by eod|deadline)\b/i.test(text)) score += 15;
  if (/\?$/.test(subject.trim())) score += 5;
  return Math.min(100, score);
}

function decodeHeader(headers, name) {
  const h = headers.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value || '';
}

export async function fetchGmailThreads({ sinceMs, max = 50 } = {}) {
  const auth = getOAuthClient();
  const gmail = google.gmail({ version: 'v1', auth });
  const userId = process.env.GMAIL_USER_EMAIL || 'me';

  // Two query modes:
  //   - sinceMs given (chat tool): time-window search of inbox
  //   - sinceMs absent (Team Messages widget): all UNREAD inbox threads,
  //     because "unread" is a much better signal of what needs attention
  //     than "recent."
  let q;
  if (sinceMs) {
    const days = Math.max(
      1,
      Math.ceil((Date.now() - sinceMs) / (24 * 3600 * 1000))
    );
    q = `in:inbox -category:promotions -category:social newer_than:${days}d`;
  } else {
    // Cap at 3 weeks back — anything unread older than that is almost
    // certainly never going to be read (newsletters, dead threads).
    q = 'in:inbox is:unread newer_than:21d -category:promotions -category:social';
  }

  const list = await gmail.users.threads.list({
    userId,
    maxResults: max,
    q,
  });

  const threads = list.data.threads || [];
  const detailed = await Promise.all(
    threads.map(async (t) => {
      const full = await gmail.users.threads.get({
        userId,
        id: t.id,
        format: 'metadata',
        metadataHeaders: ['From', 'Subject', 'Date'],
      });
      const lastMsg = full.data.messages?.[full.data.messages.length - 1];
      const headers = lastMsg?.payload?.headers || [];
      const subject = decodeHeader(headers, 'Subject');
      const from = decodeHeader(headers, 'From');
      const dateStr = decodeHeader(headers, 'Date');
      const timestamp = dateStr ? new Date(dateStr).getTime() : Date.now();
      const snippet = full.data.messages
        ?.map((m) => m.snippet)
        .filter(Boolean)
        .slice(-1)[0] || '';
      const labels = lastMsg?.labelIds || [];

      return {
        source: 'gmail',
        id: t.id,
        subject: subject || '(no subject)',
        from,
        snippet,
        timestamp,
        url: `https://mail.google.com/mail/u/0/#inbox/${t.id}`,
        urgency: scoreUrgency({ subject, snippet, labels }),
        unread: labels.includes('UNREAD'),
      };
    })
  );

  return detailed;
}

router.get('/', async (_req, res) => {
  try {
    const items = await fetchGmailThreads({});
    res.json({ data: items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
