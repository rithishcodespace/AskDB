import React, { useState, useEffect, useRef } from 'react';
import {
  Menu,
  MessageSquare,
  Layers,
  History,
  ChevronDown,
  ChevronRight,
  Bell,
  LogOut,
  Plus,
  Check,
  Copy,
  CheckCheck,
  Search,
  Table2,
  Key,
  RefreshCw,
  ExternalLink,
  Sparkles,
  Send,
  X,
  SlidersHorizontal,
  ShieldCheck,
  User,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import postgresLogo from './assets/postgres-exact-tight.png';
import mysqlLogo from './assets/mysql-exact-tight.png';

// Stylized AskDB C-Ring Gradient Logo matching Landing Page & Auth Page
const AskDBIcon = ({ size = 28 }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 28 28" 
    fill="none" 
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="wsAskdbGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ec4899" />
        <stop offset="50%" stopColor="#a855f7" />
        <stop offset="100%" stopColor="#6366f1" />
      </linearGradient>
    </defs>
    <path
      d="M23 8.8 A 11.5 11.5 0 1 0 23 19.2 L 18 19.2 A 6.5 6.5 0 1 1 18 8.8 Z"
      fill="url(#wsAskdbGrad)"
    />
    <circle cx="14" cy="14" r="3.2" fill="url(#wsAskdbGrad)" />
  </svg>
);

// SQLite Icon
const SQLiteIcon = ({ size = 20 }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="#7c3aed" 
    strokeWidth="2" 
    strokeLinecap="round" 
    strokeLinejoin="round"
  >
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5" />
    <path d="M4 11v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V11" />
  </svg>
);

// Database Stack Discs Icon for Connections menu matching screenshot
const DbDiscsIcon = ({ size = 18 }) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="currentColor" 
    strokeWidth="2" 
    strokeLinecap="round" 
    strokeLinejoin="round"
  >
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M3 5v6c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
    <path d="M3 12v6c0 1.66 4.03 3 9 3s9-1.34 9-3V12" />
  </svg>
);

export default function WorkspacePage({ onLogout }) {
  // Navigation & Layout states - with URL hash support for direct testing & bookmarking
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    return !window.location.hash.includes('sidebar=collapsed');
  });
  const [activeTab, setActiveTab] = useState(() => {
    const hash = window.location.hash;
    if (hash.includes('connections')) return 'connections';
    if (hash.includes('schema')) return 'schema';
    if (hash.includes('history')) return 'history';
    return 'chat';
  });
  const [userMenuOpen, setUserMenuOpen] = useState(() => {
    return window.location.hash.includes('usermenu=open');
  });
  const [notificationsOpen, setNotificationsOpen] = useState(() => {
    return window.location.hash.includes('notifications=open');
  });
  const [dbDropdownOpen, setDbDropdownOpen] = useState(false);

  // Refs for click-outside detection
  const userMenuRef = useRef(null);
  const dbDropdownRef = useRef(null);

  // Close User Menu on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
    };
    if (userMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [userMenuOpen]);

  // Close Database Dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dbDropdownRef.current && !dbDropdownRef.current.contains(event.target)) {
        setDbDropdownOpen(false);
      }
    };
    if (dbDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [dbDropdownOpen]);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setDbDropdownOpen(false);
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Connected Database State (null by default; or object when connected)
  const [connectedDb, setConnectedDb] = useState(() => {
    if (window.location.hash.includes('connected=true')) {
      return {
        name: 'company_db',
        type: 'PostgreSQL',
        host: 'db.askdb.internal:5432',
        tables: 14,
        rows: '42,850'
      };
    }
    return null;
  });

  // Notifications State
  const [notifications, setNotifications] = useState([
    {
      id: 1,
      title: 'Welcome to AskDB Workspace',
      desc: 'Connect your PostgreSQL or MySQL database to query in plain English.',
      time: 'Just now',
      unread: true
    },
    {
      id: 2,
      title: 'AI Model Ready',
      desc: 'SQL generator v2.4 initialized with schema validation.',
      time: '5m ago',
      unread: true
    }
  ]);

  // Demo Connections Form State
  const [selectedDbType, setSelectedDbType] = useState('postgresql');
  const [dbConfig, setDbConfig] = useState({
    host: 'localhost',
    port: '5432',
    database: 'company_db',
    username: 'postgres',
    password: '••••••••'
  });
  const [connecting, setConnecting] = useState(false);

  // Chat & Query State - initially empty to match screenshot perfectly!
  const [inputQuestion, setInputQuestion] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [copiedId, setCopiedId] = useState(null);

  // Tab configurations
  const navItems = [
    { id: 'chat', label: 'Chat', icon: MessageSquare, hasBadge: false },
    { id: 'connections', label: 'Connections', icon: DbDiscsIcon, hasBadge: true },
    { id: 'schema', label: 'Schema Explorer', icon: Layers, hasBadge: false },
    { id: 'history', label: 'Query History', icon: History, hasBadge: false },
  ];

  const getTabTitle = (id) => {
    switch (id) {
      case 'chat': return 'Chat';
      case 'connections': return 'Connections';
      case 'schema': return 'Schema Explorer';
      case 'history': return 'Query History';
      default: return 'Chat';
    }
  };

  const handleCopy = (id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleConnectDemo = (dbType = 'postgresql') => {
    setConnecting(true);
    setTimeout(() => {
      if (dbType === 'postgresql') {
        setConnectedDb({
          name: 'company_db',
          type: 'PostgreSQL',
          host: 'db.askdb.internal:5432',
          tables: 14,
          rows: '42,850'
        });
      } else if (dbType === 'mysql') {
        setConnectedDb({
          name: 'ecommerce_store',
          type: 'MySQL',
          host: 'mysql.askdb.internal:3306',
          tables: 18,
          rows: '124,100'
        });
      } else {
        setConnectedDb({
          name: 'analytics_local',
          type: 'SQLite',
          host: 'local-file.sqlite',
          tables: 8,
          rows: '18,500'
        });
      }
      setConnecting(false);
      setNotifications(prev => [
        {
          id: Date.now(),
          title: `Connected to ${dbType === 'postgresql' ? 'company_db (PostgreSQL)' : 'database'}`,
          desc: '14 tables discovered and schema mapped.',
          time: 'Just now',
          unread: true
        },
        ...prev
      ]);
      // Return to chat so user can query
      setActiveTab('chat');
    }, 600);
  };

  const handleDisconnect = () => {
    setConnectedDb(null);
    setDbDropdownOpen(false);
    setNotifications(prev => [
      {
        id: Date.now(),
        title: 'Database Disconnected',
        desc: 'Database session closed successfully.',
        time: 'Just now',
        unread: false
      },
      ...prev
    ]);
  };

  const handleSendQuestion = (e) => {
    e.preventDefault();
    if (!inputQuestion.trim()) return;

    const qLower = inputQuestion.toLowerCase();
    let sql = `SELECT department, AVG(salary) AS average_salary\nFROM employees\nGROUP BY department\nORDER BY average_salary DESC\nLIMIT 3;`;
    let cols = ['department', 'average_salary'];
    let rows = [
      ['Engineering', '128,450'],
      ['Product', '118,200'],
      ['Sales', '105,760']
    ];

    if (qLower.includes('customer') || qLower.includes('revenue')) {
      sql = `SELECT company, country, SUM(total_amount) AS revenue\nFROM customers c\nJOIN orders o ON c.id = o.customer_id\nGROUP BY company, country\nORDER BY revenue DESC\nLIMIT 3;`;
      cols = ['company', 'country', 'revenue'];
      rows = [
        ['Acme Corp', 'United States', '$482,900'],
        ['Globex Inc', 'Germany', '$340,120'],
        ['Soylent Corp', 'United Kingdom', '$289,450']
      ];
    } else if (qLower.includes('count') || qLower.includes('employee')) {
      sql = `SELECT department, COUNT(*) AS employee_count\nFROM employees\nGROUP BY department\nORDER BY employee_count DESC;`;
      cols = ['department', 'employee_count'];
      rows = [
        ['Engineering', '52'],
        ['Sales', '38'],
        ['Product', '24']
      ];
    }

    const newQuery = {
      id: Date.now().toString(),
      question: inputQuestion,
      sql,
      time: '14ms',
      columns: cols,
      rows
    };

    setChatHistory(prev => [...prev, newQuery]);
    setInputQuestion('');
  };

  const unreadCount = notifications.filter(n => n.unread).length;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white font-sans text-slate-800 antialiased selection:bg-purple-100 selection:text-purple-900">
      
      {/* ======================================================== */}
      {/* 1. LEFT SIDEBAR                                          */}
      {/* ======================================================== */}
      <aside 
        className={`fixed inset-y-0 left-0 z-30 flex flex-col justify-between border-r border-slate-200/80 bg-white transition-all duration-300 ease-in-out lg:static ${
          sidebarOpen 
            ? 'w-[260px] translate-x-0' 
            : '-translate-x-full lg:w-0 lg:border-r-0 lg:overflow-hidden'
        }`}
      >
        <div className="flex flex-col flex-1 min-w-[260px]">
          {/* Sidebar Top: Logo Header */}
          <div className="flex h-[68px] items-center gap-2.5 px-6 border-b border-slate-100 select-none">
            <AskDBIcon size={28} />
            <div className="flex flex-col">
              <span className="text-[19px] font-extrabold tracking-[-0.03em] text-slate-900 leading-none">
                AskDB
              </span>
              <span className="text-[8.5px] font-bold tracking-[0.16em] text-indigo-500 uppercase mt-1">
                AI DATABASE ASSISTANT
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="flex flex-col gap-1.5 p-3.5 mt-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`group flex items-center justify-between rounded-xl px-3.5 py-2.5 text-[14px] font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#ede9fe] text-purple-700'
                      : 'text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon size={18} className={isActive ? 'text-purple-700' : 'text-slate-700'} />
                    <span>{item.label}</span>
                  </div>

                  {/* Blue indicator dot for Connections matching screenshot */}
                  {item.hasBadge && (
                    <span className="flex h-2 w-2 rounded-full bg-indigo-600" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Bottom: User Profile Card */}
        <div ref={userMenuRef} className="relative p-3.5 border-t border-slate-100 min-w-[260px]">
          <button
            onClick={() => setUserMenuOpen(!userMenuOpen)}
            className="w-full flex items-center justify-between p-2 rounded-2xl border border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/70 transition-all cursor-pointer group"
          >
            <div className="flex items-center gap-2.5">
              {/* Profile Avatar matching screenshot */}
              <div className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[#e8f5e9] text-emerald-800 font-bold text-[11px] border border-emerald-200 shadow-2xs overflow-hidden">
                <span className="text-emerald-700">
                  RS
                </span>
                <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white" />
              </div>
              <span className="text-[13.5px] font-bold text-slate-800 tracking-tight">
                Rithish S
              </span>
            </div>
            <ChevronDown 
              size={14} 
              className={`text-slate-400 transition-transform duration-200 ${userMenuOpen ? 'rotate-180 text-slate-700' : ''}`} 
            />
          </button>

          {/* User Popover Dropdown Menu (Logout + Notification) */}
          {userMenuOpen && (
            <div className="absolute bottom-[72px] left-3.5 right-3.5 z-50 rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_16px_36px_-6px_rgba(15,23,42,0.14)] animate-in fade-in slide-in-from-bottom-2 duration-150">
              <div className="px-3 py-2 border-b border-slate-100">
                <p className="text-[13px] font-bold text-slate-900 leading-tight">Rithish S</p>
                <p className="text-[11.5px] text-slate-500 truncate mt-0.5">rithish@askdb.ai</p>
              </div>

              <div className="py-1">
                {/* Notification Icon & Action */}
                <button
                  onClick={() => {
                    setNotificationsOpen(true);
                    setUserMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 text-[13px] font-medium text-slate-700 hover:bg-purple-50 hover:text-purple-700 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Bell size={15} className="text-slate-600 group-hover:text-purple-700" />
                    <span>Notifications</span>
                  </div>
                  {unreadCount > 0 && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Logout Button */}
              <div className="pt-1 border-t border-slate-100">
                <button
                  onClick={() => {
                    setUserMenuOpen(false);
                    if (onLogout) onLogout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut size={15} className="stroke-[2.2]" />
                  <span>Log out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Backdrop Overlay */}
      {sidebarOpen && (
        <div 
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-20 bg-slate-900/20 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* ======================================================== */}
      {/* 2. MAIN WORKSPACE CONTENT AREA                           */}
      {/* ======================================================== */}
      <div className="flex flex-1 flex-col overflow-hidden bg-white">
        
        {/* Top Navbar Header */}
        <header className="flex h-[68px] shrink-0 items-center justify-between border-b border-slate-200/80 bg-white px-6">
          
          {/* Left: Hamburger & Breadcrumb */}
          <div className="flex items-center gap-4">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            >
              <Menu size={19} className="text-slate-800" />
            </button>

            {/* Breadcrumb matching screenshot: Workspace / Chat */}
            <div className="flex items-center gap-2 text-[14px]">
              <span 
                className="font-normal text-slate-500 hover:text-slate-700 cursor-pointer" 
                onClick={() => setActiveTab('chat')}
              >
                Workspace
              </span>
              <span className="text-slate-400 font-light mx-0.5">/</span>
              <span className="font-bold text-slate-900">
                {getTabTitle(activeTab)}
              </span>
            </div>
          </div>

          {/* Right: + Connect Database (or Connected DB indicator) */}
          <div className="flex items-center gap-3">
            
            {/* If NOT connected: '+ Connect Database' Pill matching screenshot */}
            {!connectedDb ? (
              <button
                onClick={() => setActiveTab('connections')}
                className="inline-flex items-center gap-1.5 rounded-full border border-indigo-600 bg-white px-5 py-2 text-[13.5px] font-medium text-indigo-600 hover:bg-indigo-50/60 active:bg-indigo-100 transition-all cursor-pointer"
              >
                <Plus size={15} strokeWidth={2.2} />
                <span>Connect Database</span>
              </button>
            ) : (
              /* If CONNECTED: Show connected db name with live status */
              <div ref={dbDropdownRef} className="relative">
                <button
                  onClick={() => setDbDropdownOpen(!dbDropdownOpen)}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-[13px] font-semibold text-slate-800 shadow-2xs hover:border-slate-300 hover:bg-slate-50 transition-all cursor-pointer"
                >
                  <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  
                  {connectedDb.type === 'PostgreSQL' && (
                    <img src={postgresLogo} alt="PostgreSQL" className="h-[17px] w-[17px] object-contain" />
                  )}
                  {connectedDb.type === 'MySQL' && (
                    <img src={mysqlLogo} alt="MySQL" className="h-[17px] w-[17px] object-contain" />
                  )}
                  {connectedDb.type === 'SQLite' && (
                    <SQLiteIcon size={16} />
                  )}

                  <span>{connectedDb.name}</span>
                  <span className="text-[11.5px] font-normal text-slate-500">({connectedDb.type})</span>
                  <ChevronDown size={14} className="text-slate-400" />
                </button>

                {/* Dropdown for Connected DB */}
                {dbDropdownOpen && (
                  <div className="absolute right-0 top-11 z-50 w-64 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl animate-in fade-in zoom-in-95">
                    <div className="flex items-center gap-2 border-b border-slate-100 pb-2 mb-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <CheckCircle2 size={16} />
                      </div>
                      <div>
                        <p className="text-[13px] font-bold text-slate-900 leading-none">{connectedDb.name}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{connectedDb.host}</p>
                      </div>
                    </div>

                    <div className="space-y-1 text-[12px] text-slate-600 mb-3">
                      <div className="flex justify-between">
                        <span>Engine:</span>
                        <span className="font-semibold text-slate-800">{connectedDb.type}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Tables:</span>
                        <span className="font-semibold text-slate-800">{connectedDb.tables} tables</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Status:</span>
                        <span className="font-semibold text-emerald-600">Active (SSL Encrypted)</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1 border-t border-slate-100 pt-2">
                      <button
                        onClick={() => {
                          setActiveTab('schema');
                          setDbDropdownOpen(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                      >
                        Explore Schema Tables →
                      </button>
                      <button
                        onClick={() => {
                          setActiveTab('connections');
                          setDbDropdownOpen(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        Manage Connections
                      </button>
                      <button
                        onClick={handleDisconnect}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        Disconnect Database
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Notifications Slide-over Modal / Drawer */}
        {notificationsOpen && (
          <div className="fixed inset-y-0 right-0 z-50 w-full max-w-[340px] border-l border-slate-200 bg-white p-5 shadow-2xl animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Bell size={18} className="text-indigo-600" />
                <h3 className="text-[15px] font-bold text-slate-900">Notifications</h3>
              </div>
              <button
                onClick={() => setNotificationsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-3">
              {notifications.map((item) => (
                <div 
                  key={item.id}
                  className={`p-3 rounded-xl border text-[12.5px] transition-all ${
                    item.unread 
                      ? 'border-indigo-100 bg-indigo-50/50' 
                      : 'border-slate-100 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <p className="font-bold text-slate-900">{item.title}</p>
                    <span className="text-[10px] text-slate-400">{item.time}</span>
                  </div>
                  <p className="text-slate-600 mt-1 leading-snug">{item.desc}</p>
                </div>
              ))}
            </div>

            <button
              onClick={() => {
                setNotifications(prev => prev.map(n => ({ ...n, unread: false })));
              }}
              className="mt-4 w-full py-2 text-[12px] font-semibold text-indigo-600 hover:underline cursor-pointer"
            >
              Mark all as read
            </button>
          </div>
        )}

        {/* ======================================================== */}
        {/* 3. TAB CONTENT VIEWS                                     */}
        {/* ======================================================== */}
        <main className="flex-1 overflow-y-auto bg-white p-6 lg:p-8">

          {/* -------------------------------------------------------- */}
          {/* VIEW A: CHAT (Default view matching user's screenshot)    */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'chat' && (
            <div className="mx-auto flex h-full max-w-[960px] flex-col justify-between">
              
              {/* Message Feed Area */}
              <div className="flex-1 space-y-6 pb-6 overflow-y-auto">
                
                {/* Empty State when no messages yet: Clean canvas matching screenshot */}
                {chatHistory.length === 0 && (
                  <div className="flex flex-col items-center justify-center h-full min-h-[360px] text-center px-4">
                    <div className="w-14 h-14 rounded-2xl bg-purple-50 flex items-center justify-center text-purple-600 mb-4 shadow-xs">
                      <Sparkles size={28} />
                    </div>
                    <h3 className="text-[20px] font-extrabold text-slate-900 mb-2">
                      Ask your data in Plain English
                    </h3>
                    <p className="text-[14px] text-slate-500 max-w-[460px] mb-6 leading-relaxed">
                      {connectedDb 
                        ? `Connected to ${connectedDb.name}. Type any question below to generate validated SQL and explore insights.` 
                        : 'Connect your database or try our sample queries to see how AskDB translates natural language into verified SQL.'}
                    </p>

                    {/* Quick suggestion prompt chips */}
                    <div className="flex flex-wrap items-center justify-center gap-2.5 max-w-[560px]">
                      {[
                        'Which department has the highest average salary?',
                        'Top 5 customers by revenue',
                        'Count employees by department'
                      ].map((suggestion, idx) => (
                        <button
                          key={idx}
                          onClick={() => {
                            setInputQuestion(suggestion);
                          }}
                          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 shadow-2xs hover:border-purple-300 hover:bg-purple-50/40 hover:text-purple-700 transition-all cursor-pointer"
                        >
                          "{suggestion}"
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Conversation Blocks */}
                {chatHistory.map((item) => (
                  <div key={item.id} className="space-y-4">
                    
                    {/* User Question Bubble */}
                    <div className="flex justify-end">
                      <div className="flex items-start gap-2.5 max-w-[70%]">
                        <div className="rounded-2xl bg-[#ede9fe] px-4 py-3 text-[14px] font-medium text-purple-950 shadow-2xs">
                          {item.question}
                        </div>
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white font-bold text-[12px]">
                          RS
                        </div>
                      </div>
                    </div>

                    {/* AI Response Block with SQL & Result Table */}
                    <div className="flex items-start gap-3 max-w-[90%]">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-700 text-white shadow-xs">
                        <DbDiscsIcon size={16} />
                      </div>

                      <div className="flex-1 space-y-3">
                        <p className="text-[13.5px] font-medium text-slate-700">
                          Here's the result:
                        </p>

                        {/* Generated SQL snippet box */}
                        <div className="rounded-xl border border-purple-100 bg-[#f9f8ff] p-3 shadow-2xs">
                          <div className="flex items-center justify-between pb-2 mb-2 border-b border-purple-100/60">
                            <span className="font-mono text-[11px] font-bold text-purple-700 flex items-center gap-1.5">
                              <span>&lt;/&gt;</span>
                              <span>Generated SQL</span>
                              <span className="font-sans text-[10px] font-normal text-slate-400">({item.time})</span>
                            </span>
                            <button
                              onClick={() => handleCopy(item.id, item.sql)}
                              className="text-slate-400 hover:text-indigo-600 p-1 rounded transition-colors cursor-pointer"
                              title="Copy SQL"
                            >
                              {copiedId === item.id ? <CheckCheck size={14} className="text-emerald-500" /> : <Copy size={14} />}
                            </button>
                          </div>
                          <pre className="font-mono text-[11.5px] leading-relaxed text-slate-800 m-0 overflow-x-auto">
                            <code>{item.sql}</code>
                          </pre>
                        </div>

                        {/* Result Table Preview */}
                        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs">
                          <table className="w-full text-left text-[13px]">
                            <thead className="border-b border-slate-100 bg-[#f8fafc] text-[12px] font-bold text-slate-700">
                              <tr>
                                {item.columns.map((col, idx) => (
                                  <th key={idx} className="px-4 py-2.5 capitalize">{col.replace('_', ' ')}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-slate-800">
                              {item.rows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-slate-50/60 transition-colors">
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-4 py-2.5 font-medium">{cell}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                      </div>
                    </div>

                  </div>
                ))}

              </div>

              {/* Bottom Natural Language Query Input */}
              <div className="pt-2">
                <form 
                  onSubmit={handleSendQuestion}
                  className="relative flex items-center rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_4px_16px_-4px_rgba(15,23,42,0.06)] focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100 transition-all"
                >
                  <input
                    type="text"
                    value={inputQuestion}
                    onChange={(e) => setInputQuestion(e.target.value)}
                    placeholder={connectedDb ? `Ask anything about ${connectedDb.name}... (e.g. 'Show total revenue this quarter')` : "Ask your data in plain English..."}
                    className="w-full bg-transparent px-3 py-2 text-[14px] text-slate-800 placeholder-slate-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 active:scale-95 transition-all cursor-pointer"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </div>

            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* VIEW B: CONNECTIONS (Connect DB interface)                */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'connections' && (
            <div className="mx-auto max-w-[800px] space-y-6">
              <div>
                <h2 className="text-[24px] font-extrabold tracking-tight text-slate-900">
                  Database Connections
                </h2>
                <p className="text-[14px] text-slate-500 mt-1">
                  Connect your live database safely with read-only connection pooling and SSL encryption.
                </p>
              </div>

              {/* Quick Connect Demo Banner */}
              <div className="flex items-center justify-between rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-purple-50 to-white p-5 shadow-2xs">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[10.5px] font-bold text-white uppercase tracking-wider">
                    Quick Start
                  </span>
                  <h3 className="text-[16px] font-bold text-slate-900 mt-1.5">
                    Connect Ready-Made Demo Database (company_db)
                  </h3>
                  <p className="text-[13px] text-slate-600 mt-0.5">
                    Explore AskDB with a pre-populated PostgreSQL database containing 42,000+ records.
                  </p>
                </div>
                <button
                  onClick={() => handleConnectDemo('postgresql')}
                  disabled={connecting}
                  className="rounded-xl bg-indigo-600 px-5 py-2.5 text-[13.5px] font-semibold text-white shadow-md hover:bg-indigo-700 active:scale-95 transition-all cursor-pointer flex items-center gap-2"
                >
                  {connecting ? <RefreshCw size={15} className="animate-spin" /> : <Sparkles size={15} />}
                  <span>{connectedDb?.name === 'company_db' ? 'Connected ✓' : 'Connect Demo DB'}</span>
                </button>
              </div>

              {/* Supported Engines Selection */}
              <div className="grid grid-cols-3 gap-4">
                {[
                  { id: 'postgresql', name: 'PostgreSQL', port: '5432', logo: postgresLogo },
                  { id: 'mysql', name: 'MySQL', port: '3306', logo: mysqlLogo },
                  { id: 'sqlite', name: 'SQLite', port: 'File', isSqlite: true },
                ].map((engine) => (
                  <button
                    key={engine.id}
                    onClick={() => {
                      setSelectedDbType(engine.id);
                      setDbConfig(prev => ({ ...prev, port: engine.port }));
                    }}
                    className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 transition-all cursor-pointer ${
                      selectedDbType === engine.id
                        ? 'border-indigo-600 bg-indigo-50/30 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="h-10 w-10 flex items-center justify-center mb-2">
                      {engine.isSqlite ? (
                        <SQLiteIcon size={32} />
                      ) : (
                        <img src={engine.logo} alt={engine.name} className="h-8 w-8 object-contain" />
                      )}
                    </div>
                    <span className="text-[14px] font-bold text-slate-900">{engine.name}</span>
                    <span className="text-[11px] font-medium text-slate-400 mt-0.5">Port {engine.port}</span>
                  </button>
                ))}
              </div>

              {/* Connection Credentials Form */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
                <h4 className="text-[15px] font-bold text-slate-900">
                  Connection Configuration
                </h4>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[12px] font-semibold text-slate-700 block mb-1">Host / Server URL</label>
                    <input
                      type="text"
                      value={dbConfig.host}
                      onChange={(e) => setDbConfig({ ...dbConfig, host: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[13px] text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-semibold text-slate-700 block mb-1">Port</label>
                    <input
                      type="text"
                      value={dbConfig.port}
                      onChange={(e) => setDbConfig({ ...dbConfig, port: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[13px] text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-semibold text-slate-700 block mb-1">Database Name</label>
                    <input
                      type="text"
                      value={dbConfig.database}
                      onChange={(e) => setDbConfig({ ...dbConfig, database: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[13px] text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[12px] font-semibold text-slate-700 block mb-1">Username</label>
                    <input
                      type="text"
                      value={dbConfig.username}
                      onChange={(e) => setDbConfig({ ...dbConfig, username: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[13px] text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-2 text-[12px] text-emerald-600 font-medium">
                    <ShieldCheck size={16} />
                    <span>SSL Encrypted Connection</span>
                  </div>

                  <div className="flex items-center gap-3">
                    {connectedDb && (
                      <button
                        onClick={handleDisconnect}
                        className="rounded-xl border border-rose-200 px-4 py-2 text-[13px] font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                    <button
                      onClick={() => handleConnectDemo(selectedDbType)}
                      disabled={connecting}
                      className="rounded-xl bg-indigo-600 px-6 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-indigo-700 transition-colors cursor-pointer flex items-center gap-2"
                    >
                      {connecting ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                      <span>Save & Connect</span>
                    </button>
                  </div>
                </div>

              </div>

            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* VIEW C: SCHEMA EXPLORER                                  */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'schema' && (
            <div className="mx-auto max-w-[900px] space-y-6">
              <div>
                <h2 className="text-[24px] font-extrabold tracking-tight text-slate-900">
                  Schema Explorer
                </h2>
                <p className="text-[14px] text-slate-500 mt-1">
                  {connectedDb ? `Inspecting schema for ${connectedDb.name} (${connectedDb.type})` : 'Connect a database to inspect its tables and schemas.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    name: 'employees',
                    rows: '1,240 rows',
                    columns: [
                      { name: 'id', type: 'INT', isPk: true },
                      { name: 'name', type: 'VARCHAR(255)' },
                      { name: 'department', type: 'VARCHAR(100)' },
                      { name: 'salary', type: 'DECIMAL(10,2)' },
                      { name: 'hire_date', type: 'DATE' },
                    ]
                  },
                  {
                    name: 'departments',
                    rows: '12 rows',
                    columns: [
                      { name: 'id', type: 'INT', isPk: true },
                      { name: 'department_name', type: 'VARCHAR(100)' },
                      { name: 'budget', type: 'BIGINT' },
                      { name: 'head_id', type: 'INT' },
                    ]
                  },
                  {
                    name: 'sales',
                    rows: '28,450 rows',
                    columns: [
                      { name: 'id', type: 'INT', isPk: true },
                      { name: 'employee_id', type: 'INT' },
                      { name: 'amount', type: 'DECIMAL(12,2)' },
                      { name: 'region', type: 'VARCHAR(50)' },
                      { name: 'created_at', type: 'TIMESTAMP' },
                    ]
                  },
                  {
                    name: 'customers',
                    rows: '6,800 rows',
                    columns: [
                      { name: 'id', type: 'INT', isPk: true },
                      { name: 'company', type: 'VARCHAR(255)' },
                      { name: 'email', type: 'VARCHAR(255)' },
                      { name: 'country', type: 'VARCHAR(60)' },
                    ]
                  }
                ].map((tbl, idx) => (
                  <div key={idx} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <Table2 size={16} className="text-purple-600" />
                        <span className="font-bold text-[14px] text-slate-900">{tbl.name}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                        {tbl.rows}
                      </span>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      {tbl.columns.map((col, cIdx) => (
                        <div key={cIdx} className="flex items-center justify-between text-[12px] py-1 px-2 rounded-lg hover:bg-slate-50">
                          <div className="flex items-center gap-1.5">
                            {col.isPk ? (
                              <Key size={12} className="text-amber-500" />
                            ) : (
                              <span className="w-3" />
                            )}
                            <span className="font-mono text-slate-800">{col.name}</span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">{col.type}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* VIEW D: QUERY HISTORY                                    */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'history' && (
            <div className="mx-auto max-w-[850px] space-y-6">
              <div>
                <h2 className="text-[24px] font-extrabold tracking-tight text-slate-900">
                  Query History
                </h2>
                <p className="text-[14px] text-slate-500 mt-1">
                  Audit log of all queries executed through natural language translation.
                </p>
              </div>

              <div className="space-y-3">
                {[
                  {
                    prompt: 'Which department has the highest average salary?',
                    sql: 'SELECT department, AVG(salary) AS avg_sal FROM employees GROUP BY department ORDER BY avg_sal DESC LIMIT 1;',
                    time: '12m ago',
                    latency: '14ms',
                    status: 'Success'
                  },
                  {
                    prompt: 'Show all sales from South region in 2026',
                    sql: "SELECT * FROM sales WHERE region = 'South' AND created_at >= '2026-01-01';",
                    time: '1h ago',
                    latency: '22ms',
                    status: 'Success'
                  },
                  {
                    prompt: 'Count total active customer accounts',
                    sql: "SELECT COUNT(*) AS total_active FROM customers WHERE status = 'active';",
                    time: '3h ago',
                    latency: '8ms',
                    status: 'Success'
                  }
                ].map((item, idx) => (
                  <div key={idx} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[13.5px] font-bold text-slate-900">"{item.prompt}"</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                          {item.status} ({item.latency})
                        </span>
                        <span className="text-[11px] text-slate-400">{item.time}</span>
                      </div>
                    </div>
                    <pre className="font-mono text-[11.5px] bg-[#f8f7ff] text-purple-900 p-2.5 rounded-xl border border-purple-100/70 overflow-x-auto m-0">
                      <code>{item.sql}</code>
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}

        </main>

      </div>

    </div>
  );
}
