import React, { useState } from 'react';
import { 
  ChevronDown, 
  ChevronRight, 
  Check, 
  Copy, 
  CheckCheck,
  User
} from 'lucide-react';
import './App.css';

// SVG Brand Logo - Stylized C-ring with center dot matching reference image
const AskDBIcon = ({ size = 26 }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 28 28" 
    fill="none" 
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="askdbGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ec4899" />
        <stop offset="45%" stopColor="#a855f7" />
        <stop offset="100%" stopColor="#6366f1" />
      </linearGradient>
    </defs>
    {/* Outer thick C-ring with opening on the right */}
    <path
      d="M23 8.8 A 11.5 11.5 0 1 0 23 19.2 L 18 19.2 A 6.5 6.5 0 1 1 18 8.8 Z"
      fill="url(#askdbGrad)"
    />
    {/* Center dot */}
    <circle cx="14" cy="14" r="3.2" fill="url(#askdbGrad)" />
  </svg>
);

// Sidebar Icons matching reference image
const ChatIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const ConnectionsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9.5" y="3" width="5" height="4" rx="1" />
    <rect x="3.5" y="17" width="5" height="4" rx="1" />
    <rect x="15.5" y="17" width="5" height="4" rx="1" />
    <path d="M12 7v5" />
    <path d="M6 17v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3" />
  </svg>
);

const SchemaIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18" />
    <path d="M9 12h12" />
  </svg>
);

const HistoryIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l4 2" />
  </svg>
);

// AI Avatar Database Cylinder Icon
const DatabaseCylinderIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5" />
    <path d="M4 11v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V11" />
  </svg>
);

// PostgreSQL Line Art Elephant Icon (exact Slonik matching reference image)
const PostgresIcon = () => (
  <svg width="22" height="22" viewBox="0 0 29 29" fill="none" stroke="#0284c7" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {/* Left Ear */}
    <path d="M7 2C4 3 1 6 1 11c0 5 2 9 6 10" />
    {/* Right Ear */}
    <path d="M22 2c3 1 6 4 6 9 0 5-2 9-6 10" />
    {/* Head Top */}
    <path d="M7 2c4-1 11-1 15 0" />
    {/* Forehead to Left Cheek */}
    <path d="M10 2c0 4-1 9-1 13 0 2 1 4 3 5" />
    {/* Forehead to Right Cheek */}
    <path d="M19 2c0 4 1 9 1 13 0 2-1 4-3 5" />
    {/* Trunk down and curl */}
    <path d="M14 20v5.5c0 1.2 1 2 2 2s2-.8 2-2V20" />
    {/* Tusk / detail */}
    <path d="M20 8c2 0 4 2 4 4s-2 3-4 3" />
  </svg>
);

// MySQL Leaping Dolphin Outline Icon (exact Sakila silhouette matching reference image)
const MySQLIcon = () => (
  <svg width="22" height="22" viewBox="0 0 28 28" fill="none" stroke="#0284c7" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {/* Dolphin body diving/curving from top-left snout to bottom-right tail */}
    <path d="M2 3c2-2 6-3 10-1.5 5 1.8 8 5 9.5 9 1.5 4 1.5 7.5 1 11.5l1.5 3-3-1.5c-1.5-2-3-3-4.5-3.5-2-.5-4 0-6 1.5l-3-2c1.5-2 1.5-5 1.5-7.5 0-3-1-5.5-2.5-7.5L2 3z" />
    {/* Flipper fin */}
    <path d="M7 16c2.5.5 5 1 6.5 1.5" />
  </svg>
);

// SQLite Purple Database Cylinder Icon (matching reference image)
const SQLiteIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5" />
    <path d="M4 11v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V11" />
  </svg>
);

export default function App() {
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState('Chat');

  const sqlCode = `SELECT department, AVG(salary) AS average_salary
FROM employees
GROUP BY department
ORDER BY average_salary DESC
LIMIT 1;`;

  const handleCopy = () => {
    navigator.clipboard.writeText(sqlCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="page-wrapper">
      {/* Background ambient lighting glow */}
      <div className="ambient-glow" aria-hidden="true" />

      {/* Navigation Bar */}
      <header className="navbar-container">
        <div className="navbar-inner">
          <div className="brand-logo">
            <AskDBIcon size={30} />
            <span className="brand-name">AskDB</span>
          </div>

          <nav className="nav-menu">
            <div className="nav-item has-dropdown">
              <span>Product</span>
              <ChevronDown size={14} className="dropdown-arrow" />
            </div>
            <div className="nav-item">
              <span>Solution</span>
            </div>
            <div className="nav-item has-dropdown">
              <span>Resources</span>
              <ChevronDown size={14} className="dropdown-arrow" />
            </div>
          </nav>

          <div className="nav-actions">
            <a href="#login" className="login-link">Login</a>
            <button className="signup-btn">Sign up</button>
          </div>
        </div>
      </header>

      {/* Main Hero Container - Vertically Centered */}
      <main className="hero-section">
        <div className="hero-grid">
          {/* Left Column: Heading, Subtitle & Primary CTA */}
          <div className="hero-left">
            <h1 className="hero-title">
              Talk to Your Database<br />
              in Plain English
            </h1>
            <p className="hero-description">
              An AI agent that converts natural language questions into validated SQL, executes them on your database, and returns clear, actionable insights.
            </p>
            <div className="hero-cta-wrapper">
              <button className="cta-primary-btn">
                <span>Get Started Free</span>
                <ChevronRight size={18} className="cta-chevron" strokeWidth={2.5} />
              </button>
            </div>
          </div>

          {/* Right Column: Layered UI Preview Mockup */}
          <div className="hero-right">
            <div className="mockup-stage">
              {/* Main App Card */}
              <div className="dashboard-card">
                {/* Mockup Sidebar */}
                <aside className="mockup-sidebar">
                  {/* Attached logo in front of AskDB */}
                  <div className="sidebar-brand">
                    <AskDBIcon size={22} />
                    <span>AskDB</span>
                  </div>
                  <nav className="sidebar-nav">
                    <button 
                      className={`sidebar-link ${activeTab === 'Chat' ? 'active' : ''}`}
                      onClick={() => setActiveTab('Chat')}
                    >
                      <ChatIcon />
                      <span>Chat</span>
                    </button>
                    <button 
                      className={`sidebar-link ${activeTab === 'Connections' ? 'active' : ''}`}
                      onClick={() => setActiveTab('Connections')}
                    >
                      <ConnectionsIcon />
                      <span>Connections</span>
                    </button>
                    <button 
                      className={`sidebar-link ${activeTab === 'Schema' ? 'active' : ''}`}
                      onClick={() => setActiveTab('Schema')}
                    >
                      <SchemaIcon />
                      <span className="multiline-nav-label">
                        <span>Schema</span>
                        <span>Explorer</span>
                      </span>
                    </button>
                    <button 
                      className={`sidebar-link ${activeTab === 'History' ? 'active' : ''}`}
                      onClick={() => setActiveTab('History')}
                    >
                      <HistoryIcon />
                      <span>Query History</span>
                    </button>
                  </nav>
                </aside>

                {/* Mockup Content Area */}
                <div className="mockup-content">
                  <header className="content-header">
                    <div className="content-header-titles">
                      <h2 className="content-title">Ask your data</h2>
                      <p className="content-subtitle">Get insights from your database using natural language</p>
                    </div>
                    {/* Removed '(PostgreSQL)' - now just 'company_db' */}
                    <div className="db-selector-pill">
                      <span className="status-dot-green"></span>
                      <span className="db-pill-name">company_db</span>
                      <ChevronDown size={12} className="db-pill-chevron" />
                    </div>
                  </header>

                  <div className="chat-thread">
                    {/* User Prompt */}
                    <div className="chat-msg user-msg">
                      <div className="msg-bubble user-bubble">
                        Which department has the highest<br />average salary?
                      </div>
                      <div className="user-avatar">
                        <User size={14} color="#7c3aed" />
                      </div>
                    </div>

                    {/* AI Response */}
                    <div className="chat-msg ai-msg">
                      <div className="ai-avatar">
                        <DatabaseCylinderIcon />
                      </div>
                      <div className="ai-body">
                        <div className="ai-caption">Here's the result:</div>
                        <div className="result-table-card">
                          <table className="result-table">
                            <thead>
                              <tr>
                                <th className="col-dept">department</th>
                                <th className="col-salary">average_salary</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td className="cell-dept">Engineering</td>
                                <td className="cell-salary">128,450</td>
                              </tr>
                              <tr>
                                <td className="cell-dept">Product</td>
                                <td className="cell-salary">118,200</td>
                              </tr>
                              <tr>
                                <td className="cell-dept">Sales</td>
                                <td className="cell-salary">105,760</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Overlapping Card 1: Generated SQL (Bottom Left Corner) */}
              <div className="floating-card sql-card">
                <div className="sql-card-header">
                  <div className="sql-badge-title">
                    <span className="sql-brackets-icon">&lt;/&gt;</span>
                    <span>Generated SQL</span>
                  </div>
                  <button 
                    onClick={handleCopy} 
                    className="copy-sql-btn"
                    title="Copy SQL"
                  >
                    {copied ? <CheckCheck size={14} color="#22c55e" /> : <Copy size={14} />}
                  </button>
                </div>
                <div className="sql-inner-box">
                  <pre className="sql-code-block">
                    <code>
                      <span className="kw">SELECT</span> department, <span className="kw">AVG</span>(salary) <span className="kw">AS</span> average_salary{'\n'}
                      <span className="kw">FROM</span> employees{'\n'}
                      <span className="kw">GROUP BY</span> department{'\n'}
                      <span className="kw">ORDER BY</span> average_salary <span className="kw">DESC</span>{'\n'}
                      <span className="kw">LIMIT</span> 1;
                    </code>
                  </pre>
                </div>
              </div>

              {/* Overlapping Card 2: Database Compatibility Pills (Bottom Right Corner) */}
              <div className="floating-card db-card">
                <div className="db-item">
                  <PostgresIcon />
                  <span className="db-name">PostgreSQL</span>
                  <span className="check-badge">
                    <Check size={9} strokeWidth={3.5} color="#ffffff" />
                  </span>
                </div>
                <div className="db-item">
                  <MySQLIcon />
                  <span className="db-name">MySQL</span>
                  <span className="check-badge">
                    <Check size={9} strokeWidth={3.5} color="#ffffff" />
                  </span>
                </div>
                <div className="db-item">
                  <SQLiteIcon />
                  <span className="db-name">SQLite</span>
                  <span className="check-badge">
                    <Check size={9} strokeWidth={3.5} color="#ffffff" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Bottom Social Proof / Trust Section */}
      <footer className="social-proof-bar">
        <div className="proof-group">
          {/* Replaces 'Backed by Y Combinator' with 'Power by AI' */}
          <div className="power-by-ai-badge">
            <div className="ai-icon-box">
              <span className="ai-tag-text">AI</span>
            </div>
            <span className="power-text">Power by AI</span>
          </div>

          <div className="trusted-text">
            Trusted by Data-Driven Teams
          </div>
        </div>
      </footer>
    </div>
  );
}
