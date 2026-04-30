// Slack — recent messages from the channels listed in SLACK_CHANNEL_IDS.
//
// Bot token is enough for channel history; user token is only needed if you
// later want full-workspace search.

import { Router } from 'express';
import { WebClient } from '@slack/web-api';

const router = Router();

let _client;
function getClient() {
  if (_client) return _client;
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) {
    throw new Error('Slack not configured — set SLACK_BOT_TOKEN in .env');
  }
  _client = new WebClient(token);
  return _client;
}

// User cache — Slack returns user IDs, not names. One lookup per session.
const userCache = new Map();
async function resolveUser(client, userId) {
  if (!userId) return 'unknown';
  if (userCache.has(userId)) return userCache.get(userId);
  try {
    const r = await client.users.info({ user: userId });
    const name = r.user?.real_name || r.user?.name || userId;
    userCache.set(userId, name);
    return name;
  } catch {
    return userId;
  }
}

function scoreUrgency(text = '') {
  const lower = text.toLowerCase();
  let score = 25;
  if (/<!channel>|<!here>|<!everyone>/.test(text)) score += 35;
  if (/\burgent\b|\basap\b|\bblocker\b|\boutage\b/.test(lower)) score += 30;
  if (/\?\s*$/.test(text.trim())) score += 10;
  if (/\b(today|now|eod)\b/.test(lower)) score += 10;
  return Math.min(100, score);
}

export async function fetchSlackMessages({ sinceMs, perChannel = 5 } = {}) {
  const channelIds = (process.env.SLACK_CHANNEL_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (channelIds.length === 0) {
    throw new Error(
      'Slack not configured — set SLACK_CHANNEL_IDS (comma-separated) in .env'
    );
  }

  const client = getClient();
  const oldest = sinceMs ? (sinceMs / 1000).toFixed(6) : undefined;

  const all = await Promise.all(
    channelIds.map(async (channel) => {
      const r = await client.conversations.history({
        channel,
        limit: perChannel,
        oldest,
      });
      const channelMeta = await client.conversations
        .info({ channel })
        .then((x) => x.channel)
        .catch(() => ({ name: channel }));

      return Promise.all(
        (r.messages || [])
          .filter((m) => m.type === 'message' && !m.subtype)
          .map(async (m) => {
            const author = await resolveUser(client, m.user);
            const text = m.text || '';
            const ts = Math.floor(Number(m.ts) * 1000);
            return {
              source: 'slack',
              id: `${channel}:${m.ts}`,
              subject: `#${channelMeta.name}`,
              from: author,
              snippet: text.slice(0, 280),
              timestamp: ts,
              url: `https://slack.com/app_redirect?channel=${channel}&message_ts=${m.ts}`,
              urgency: scoreUrgency(text),
              unread: false,
            };
          })
      );
    })
  );

  return all.flat();
}

router.get('/', async (_req, res) => {
  try {
    const items = await fetchSlackMessages({});
    res.json({ data: items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
