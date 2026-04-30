import React, { useEffect, useRef, useState } from 'react';

// AI Assistant — chat panel. The user types a question, we POST the full
// conversation to /api/ai/chat. The backend runs the Claude tool-use loop
// (with Gemini-summarized tool results) and returns the final reply.

const SUGGESTIONS = [
  'What needs my attention today?',
  'Summarize the projects at risk and recommend a triage order.',
  'Which sales leads are oldest and still un-responded?',
  'Are any upcoming payments larger than $10k?',
];

export default function AIAssistant() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [traces, setTraces] = useState([]);
  const logRef = useRef(null);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, pending]);

  async function send(text) {
    const trimmed = text.trim();
    if (!trimmed || pending) return;
    const next = [...messages, { role: 'user', content: trimmed }];
    setMessages(next);
    setInput('');
    setPending(true);
    setTraces([]);

    try {
      // Anthropic only accepts user/assistant roles — strip out any error
      // bubbles from prior failed turns so they don't poison the next call.
      const validMessages = next.filter(
        (m) => m.role === 'user' || m.role === 'assistant'
      );
      const r = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: validMessages }),
      });
      const body = await r.json();
      if (body.error) {
        setMessages((m) => [...m, { role: 'error', content: body.error }]);
      } else {
        setMessages((m) => [...m, { role: 'assistant', content: body.reply || '(empty reply)' }]);
        if (Array.isArray(body.traces)) setTraces(body.traces);
      }
    } catch (e) {
      setMessages((m) => [...m, { role: 'error', content: e.message }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="card ai-card">
      <div className="card-header">
        <h2>AI Assistant</h2>
        <span className="count">gemini-2.5-flash</span>
      </div>
      <div className="card-body">
        <div className="chat-log" ref={logRef}>
          {messages.length === 0 && (
            <div className="empty-state" style={{ paddingTop: 12 }}>
              Ask anything — I can search Gmail, Slack, HubSpot leads, the projects sheet, and the financials sheet.
              <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    style={{
                      background: 'transparent',
                      color: 'var(--accent)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 6,
                      padding: '6px 10px',
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`chat-msg ${m.role}`}>
              {m.content}
            </div>
          ))}
          {pending && <div className="chat-msg thinking">Thinking…</div>}
        </div>

        {traces.length > 0 && (
          <div className="chat-traces">
            {traces.map((t, i) => (
              <div key={i} className="trace">
                ↳ <strong>{t.tool}</strong>: {t.query}
              </div>
            ))}
          </div>
        )}

        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            type="text"
            placeholder="Ask the assistant…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={pending}
          />
          <button type="submit" disabled={pending || !input.trim()}>
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
