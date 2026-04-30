import React, { useEffect, useState } from 'react';

function WidgetCard({ title, count, children }) {
  return (
    <div className="card">
      <div className="card-header">
        <h2>{title}</h2>
        {count != null && <span className="count">{count}</span>}
      </div>
      <div className="card-body">{children}</div>
    </div>
  );
}

function Skeleton({ rows = 4 }) {
  return (
    <div className="skeleton">
      {Array.from({ length: rows }).map((_, i) => (
        <React.Fragment key={i}>
          <div className="skeleton-row medium" />
          <div className="skeleton-row short" />
        </React.Fragment>
      ))}
    </div>
  );
}

export default function ProjectsAtRisk() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/projects')
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (body.error) setError(body.error);
        else setData(body.data || []);
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <WidgetCard title="Projects at Risk" count={data?.length}>
      {loading && <Skeleton rows={4} />}
      {!loading && error && <div className="error-state">{error}</div>}
      {!loading && !error && data?.length === 0 && (
        <div className="empty-state">All projects are on track.</div>
      )}
      {!loading && !error && data?.length > 0 && data.map((p, i) => (
        <div key={i} className="list-item">
          <div className="row1">
            <span className="title">{p.name}</span>
            <span className="meta">{p.dueDate || '—'}</span>
          </div>
          <div className="row1">
            <span className="meta">
              {p.owner || 'Unassigned'}
            </span>
            <span>
              {p.flags.budget   && <span className="tag urgent" style={{marginLeft:4}}>budget</span>}
              {p.flags.quality  && <span className="tag warn"   style={{marginLeft:4}}>quality</span>}
              {p.flags.timeline && <span className="tag urgent" style={{marginLeft:4}}>timeline</span>}
            </span>
          </div>
          {p.notes && <div className="snippet">{p.notes}</div>}
        </div>
      ))}
    </WidgetCard>
  );
}
