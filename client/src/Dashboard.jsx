import React from 'react';
import TeamMessages from './widgets/TeamMessages.jsx';
import SalesLeads from './widgets/SalesLeads.jsx';
import ProjectsAtRisk from './widgets/ProjectsAtRisk.jsx';
import Financials from './widgets/Financials.jsx';
import AIAssistant from './widgets/AIAssistant.jsx';

// Layout: 4 small cards on top, AI Assistant takes the rest. AI is the
// largest widget per spec.
export default function Dashboard() {
  return (
    <div className="dashboard-grid">
      <div className="messages"><TeamMessages /></div>
      <div className="leads"><SalesLeads /></div>
      <div className="projects"><ProjectsAtRisk /></div>
      <div className="financials"><Financials /></div>
      <div className="ai"><AIAssistant /></div>
    </div>
  );
}
