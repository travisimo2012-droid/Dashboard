import React from 'react';
import Dashboard from './Dashboard.jsx';

export default function App() {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="app">
      <header className="app-header">
        <h1>Leadership Dashboard</h1>
        <span className="meta">{today}</span>
      </header>
      <main className="app-main">
        <Dashboard />
      </main>
    </div>
  );
}
