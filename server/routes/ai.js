// AI Assistant — single-model architecture using Gemini 2.5 Flash for both
// reasoning and tool execution. Cheaper and simpler than the previous
// Claude+Gemini split. Gemini reads raw tool output directly and reasons
// over it; no separate summarization step.
//
// POST /api/ai/chat
//   body: { messages: [{ role: 'user'|'assistant', content: string }, ...] }
//   -> { reply: string, traces: [{ tool, query, result }, ...] }

import { Router } from 'express';
import { GoogleGenerativeAI } from '@google/generative-ai';

import { fetchGmailThreads } from './gmail.js';
import { fetchSlackMessages } from './slack.js';
import { fetchUnrespondedLeads } from './hubspot.js';
import { fetchProjects, fetchFinancials } from './sheets.js';

const router = Router();

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
// Lite model is ~3x faster than flash and quality is fine for the
// "rank these emails" task. Override with GEMINI_RANK_MODEL if needed.
const GEMINI_RANK_MODEL = process.env.GEMINI_RANK_MODEL || 'gemini-2.5-flash-lite';

// Truncate raw tool output before handing it to Gemini. Gemini Flash has a
// 1M-token context but we don't need to use it all — keeps each turn fast.
const TOOL_OUTPUT_CHAR_CAP = 20_000;

let _gemini;
function gemini() {
  if (_gemini) return _gemini;
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Set GEMINI_API_KEY in .env');
  }
  _gemini = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  return _gemini;
}

// Pick the N most important items from a flat list of Gmail+Slack messages,
// thinking like a chief of staff for a small-business exec. Used by the
// Team Messages widget to surface signal instead of the firehose.
export async function rankImportantMessages(items, max = 5) {
  if (!items || items.length === 0) return [];
  if (items.length <= max) return items;

  const prompt = `You are the chief of staff for a small business CEO/COO/CFO.
Below is a list of recent emails and Slack messages. Pick the ${max} items the
executive should see RIGHT NOW, in descending order of importance.

What "important" means:
- Direct asks from real people (clients, employees, partners) needing a response
- Time-sensitive: deadlines, expirations, urgent requests
- Money: contracts, invoices, payments, deals, large transactions
- Operational issues: outages, blockers, missed SLAs
- Sensitive personnel/HR matters

What is NOT important (deprioritize hard):
- Newsletters, marketing emails, "tips" emails, promotional content
- Automated platform notifications (LinkedIn, YouTube, Skool, social)
- Routine receipts and confirmations (Zelle, payment confirmations, calendar invites)
- Job-board pings, "you got hired" auto-notifications, generic Upwork updates
- Anything from a noreply@ address that isn't acting on something the exec asked for

Respond with ONLY a JSON array of 0-based indexes, no other text. Example:
[3,7,1,12,9]

Items:
${items
  .map(
    (m, i) =>
      `[${i}] ${m.source.toUpperCase()} | from: ${m.from || '?'} | subject: ${m.subject || ''} | preview: ${(m.snippet || '').slice(0, 240)}`
  )
  .join('\n')}
`;

  try {
    const model = gemini().getGenerativeModel({ model: GEMINI_RANK_MODEL });
    const r = await model.generateContent(prompt);
    const text = r.response.text();
    const match = text.match(/\[[\d,\s]+\]/);
    if (!match) return items.slice(0, max);
    const indexes = JSON.parse(match[0]);
    const ranked = indexes.map((i) => items[i]).filter(Boolean);
    return ranked.slice(0, max);
  } catch (err) {
    console.error('[rankImportantMessages]', err.message);
    return items.slice(0, max);
  }
}

// ---------------------------------------------------------------------------
// Chat tool definitions (Gemini function-calling format)
// ---------------------------------------------------------------------------

const tools = [
  {
    functionDeclarations: [
      {
        name: 'search_gmail',
        description:
          'Fetch recent Gmail threads (last N hours, default 168 = 1 week). Returns the raw thread metadata so you can read it directly.',
        parameters: {
          type: 'OBJECT',
          properties: {
            sinceHours: {
              type: 'NUMBER',
              description: 'How far back to look in hours. Default 168 (one week).',
            },
          },
        },
      },
      {
        name: 'search_slack',
        description:
          'Fetch recent Slack messages from the configured channels. Returns raw message data.',
        parameters: {
          type: 'OBJECT',
          properties: {
            sinceHours: {
              type: 'NUMBER',
              description: 'How far back to look. Default 72.',
            },
          },
        },
      },
      {
        name: 'lookup_leads',
        description: 'Look up un-responded HubSpot leads. Returns the raw lead list.',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'read_projects',
        description:
          'Read the Projects-at-Risk Google Sheet. Returns flagged projects.',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'read_financials',
        description:
          'Read the Financials Google Sheets — recent revenue and upcoming payments.',
        parameters: { type: 'OBJECT', properties: {} },
      },
    ],
  },
];

async function executeTool(name, args, traces) {
  let raw;
  try {
    switch (name) {
      case 'search_gmail':
        raw = await fetchGmailThreads({
          sinceMs:
            Date.now() - (Number(args.sinceHours) || 168) * 3600 * 1000,
          max: 30,
        });
        break;
      case 'search_slack':
        raw = await fetchSlackMessages({
          sinceMs:
            Date.now() - (Number(args.sinceHours) || 72) * 3600 * 1000,
          perChannel: 25,
        });
        break;
      case 'lookup_leads':
        raw = await fetchUnrespondedLeads({ limit: 50 });
        break;
      case 'read_projects':
        raw = await fetchProjects();
        break;
      case 'read_financials':
        raw = await fetchFinancials();
        break;
      default: {
        const msg = `Unknown tool: ${name}`;
        traces.push({ tool: name, query: '', result: msg });
        return { error: msg };
      }
    }
  } catch (err) {
    const msg = `Tool ${name} failed: ${err.message}`;
    traces.push({ tool: name, query: '', result: msg });
    return { error: msg };
  }

  const json = JSON.stringify(raw);
  const truncated = json.length > TOOL_OUTPUT_CHAR_CAP;
  const data = truncated ? json.slice(0, TOOL_OUTPUT_CHAR_CAP) : json;
  const count = Array.isArray(raw) ? raw.length : raw ? 1 : 0;

  traces.push({
    tool: name,
    query: JSON.stringify(args),
    result: `returned ${count} item(s)${truncated ? ' (truncated)' : ''}`,
  });

  return { data };
}

// ---------------------------------------------------------------------------
// System prompt — sets the assistant's voice and rules
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are the on-call analyst for a small business
leadership team (CEO/COO/CFO). You have tools that let you read their Gmail,
Slack, HubSpot leads, and Google Sheets (projects + financials).

Style:
- Be terse. Bullet lists are fine. Quote names, dollar amounts, and dates
  exactly as they appear in the source.
- When the user asks something that requires data, call the right tool. Don't
  guess from prior knowledge.
- Each tool returns raw JSON data — read it carefully and extract what's
  relevant to the user's question.
- After gathering data, give a direct answer first, then optionally a short
  recommendation (1–2 sentences) if useful.
- If a tool fails (missing credentials, etc.), tell the user which env var to
  set — don't pretend the data is empty.`;

// ---------------------------------------------------------------------------
// Chat route
// ---------------------------------------------------------------------------

router.post('/chat', async (req, res) => {
  const userMessages = Array.isArray(req.body?.messages) ? req.body.messages : null;
  if (!userMessages || userMessages.length === 0) {
    return res.status(400).json({ error: 'Body must include messages: [...]' });
  }

  // Convert client message history to Gemini format. Gemini uses 'model'
  // for assistant turns and wraps content in `parts: [{ text }]`.
  const valid = userMessages.filter(
    (m) => m.role === 'user' || m.role === 'assistant'
  );
  if (valid.length === 0) {
    return res.status(400).json({ error: 'No user messages.' });
  }
  const latest = valid[valid.length - 1];
  if (latest.role !== 'user') {
    return res.status(400).json({ error: 'Last message must be from user.' });
  }
  const history = valid.slice(0, -1).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const traces = [];

  try {
    const model = gemini().getGenerativeModel({
      model: GEMINI_MODEL,
      systemInstruction: SYSTEM_PROMPT,
      tools,
    });

    const chat = model.startChat({ history });
    let result = await chat.sendMessage(latest.content);

    // Tool-use loop. Cap at 6 hops to prevent runaways.
    for (let i = 0; i < 6; i++) {
      const response = result.response;
      const calls = response.functionCalls?.() || [];

      if (calls.length === 0) {
        const text = response.text();
        return res.json({ reply: text || '(empty reply)', traces });
      }

      // Execute each tool call in parallel and feed all responses back.
      const fnResponses = await Promise.all(
        calls.map(async (fc) => ({
          functionResponse: {
            name: fc.name,
            response: await executeTool(fc.name, fc.args || {}, traces),
          },
        }))
      );

      result = await chat.sendMessage(fnResponses);
    }

    res.json({
      reply: '(Stopped after 6 tool calls — ask again with a narrower question.)',
      traces,
    });
  } catch (err) {
    console.error('[ai/chat]', err);
    const msg = err?.message || 'Internal error';
    if (msg.includes('429') || /quota|rate.?limit/i.test(msg)) {
      const retry = msg.match(/retry in ([\d.]+)\s*s/i);
      const wait = retry ? Math.ceil(Number(retry[1])) : 60;
      return res.status(429).json({
        error: `Gemini rate-limited the request. Try again in about ${wait} seconds, or check that your API key is bound to the paid project.`,
        traces,
      });
    }
    if (/not.?found|model:|is not supported/i.test(msg)) {
      return res.status(500).json({
        error: `Model not available — check GEMINI_MODEL (${GEMINI_MODEL}) in .env. ${msg}`,
        traces,
      });
    }
    res.status(500).json({ error: msg, traces });
  }
});

export default router;
