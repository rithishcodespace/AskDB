import React, { useState, useEffect, lazy, Suspense } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { setUser, setAuthToken, clearUser } from './store/authSlice';
import { purgePersistedState } from './store';
import { useDocumentMeta } from './hooks/useDocumentMeta';
import postgresLogo from './assets/postgres-exact-tight.png';
import mysqlLogo from './assets/mysql-exact-tight.png';

const AuthPage = lazy(() => import('./AuthPage'));
const WorkspacePage = lazy(() => import('./WorkspacePage'));
import { 
  ChevronDown, 
  ChevronRight, 
  Check, 
  Copy, 
  CheckCheck,
  User
} from 'lucide-react';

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
        <stop offset="50%" stopColor="#a855f7" />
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

// PostgreSQL Line Art Elephant Icon (matching exact reference)
const PostgresIcon = ({ size = 19 }) => (
  <img 
    src={postgresLogo} 
    alt="PostgreSQL database icon" 
    width={size}
    height={size}
    decoding="async"
    style={{ width: size, height: size }} 
    className="object-contain select-none pointer-events-none shrink-0" 
  />
);

// MySQL Leaping Dolphin Outline Icon (matching exact reference)
const MySQLIcon = ({ size = 19 }) => (
  <img 
    src={mysqlLogo} 
    alt="MySQL database icon" 
    width={size}
    height={size}
    decoding="async"
    style={{ width: size, height: size }} 
    className="object-contain select-none pointer-events-none shrink-0" 
  />
);

// SQLite Purple Database Cylinder Icon (matching reference image)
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

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

function getPersistedUserSnapshot() {
  try {
    const saved = localStorage.getItem('askdb_user');
    if (saved) return JSON.parse(saved);
    const persistRoot = localStorage.getItem('persist:root');
    if (persistRoot) {
      const parsedRoot = JSON.parse(persistRoot);
      if (parsedRoot?.auth) {
        const parsedAuth = JSON.parse(parsedRoot.auth);
        if (parsedAuth?.user) return parsedAuth.user;
      }
    }
  } catch {
    // Ignore corrupted storage
  }
  return null;
}

export default function App() {
  const user = useSelector((state) => state.auth.user);
  const reduxToken = useSelector((state) => state.auth.token);
  const dispatch = useDispatch();

  const [currentPage, setCurrentPage] = useState(() => {
    const hash = window.location.hash;
    const savedUser = getPersistedUserSnapshot();

    // If user is already logged in (via askdb_user or redux-persist), retain them in workspace
    // across page refreshes, tab close/reopen, or accidental #login/#signup hash.
    if (savedUser) return 'workspace';
    if (hash.startsWith('#login') || hash.startsWith('#signup')) return 'auth';
    return 'landing';
  });
  const [authMode, setAuthMode] = useState(() => {
    return window.location.hash.startsWith('#login') ? 'login' : 'signup';
  });

  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState('Chat');

  const routeMetaKey =
    currentPage === 'workspace'
      ? 'workspace'
      : currentPage === 'auth'
        ? authMode === 'login'
          ? 'login'
          : 'signup'
        : 'landing';
  useDocumentMeta(routeMetaKey);

  // Keep currentPage in 'workspace' whenever Redux rehydrates a logged-in user
  useEffect(() => {
    if (user && currentPage !== 'workspace') {
      setCurrentPage('workspace');
      const currentHash = window.location.hash;
      if (!currentHash.startsWith('#workspace')) {
        window.location.hash = '#workspace';
      }
    }
  }, [user, currentPage]);

  useEffect(() => {
    // Check if redirected with google_user or error in URL search/hash
    const fullUrl = window.location.href;
    if (fullUrl.includes('google_user=')) {
      try {
        const urlObj = new URL(fullUrl);
        const searchParams = new URLSearchParams(urlObj.search || urlObj.hash.substring(urlObj.hash.indexOf('?')));
        const googleUserStr = searchParams.get('google_user');
        const googleTokenStr = searchParams.get('google_token');
        if (googleTokenStr) {
          dispatch(setAuthToken(decodeURIComponent(googleTokenStr)));
        }
        if (googleUserStr) {
          const parsedUser = JSON.parse(decodeURIComponent(googleUserStr));
          handleAuthSuccess(parsedUser);
          window.history.replaceState(null, '', window.location.pathname + '#workspace');
          return;
        }
      } catch (err) {
        console.error('Error parsing google_user from URL:', err);
      }
    }

    // Sync session with backend /api/auth/me (using HTTP-only cookie AND Bearer JWT fallback)
    const syncBackendSession = async () => {
      try {
        let token = reduxToken || null;
        if (!token) {
          try {
            token = localStorage.getItem('askdb_token');
          } catch {}
        }

        const headers = {};
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const res = await fetch(`${API_URL}/api/auth/me`, {
          credentials: 'include',
          headers
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.success && data?.user) {
            dispatch(setUser(data.user));
            setCurrentPage('workspace');
            const currentHash = window.location.hash;
            if (!currentHash.startsWith('#workspace')) {
              window.location.hash = '#workspace';
            }
          }
        } else if (res.status === 401) {
          // Only clear if there was a stored user/token that is now invalid/expired
          const hasStoredUser = Boolean(getPersistedUserSnapshot() || token);
          if (hasStoredUser) {
            dispatch(clearUser());
            await purgePersistedState();
            setCurrentPage('landing');
            if (window.location.hash.startsWith('#workspace')) {
              window.location.hash = '';
            }
          }
        }
      } catch {
        // Fallback to local storage / redux-persist state if backend is temporarily unreachable
      }
    };
    syncBackendSession();

    const handleHashChange = () => {
      const hash = window.location.hash;
      const currentUser = getPersistedUserSnapshot();

      if (currentUser) {
        if (hash.startsWith('#login') || hash.startsWith('#signup') || hash === '' || hash === '#') {
          setCurrentPage('workspace');
          window.location.hash = '#workspace';
          return;
        }
        if (hash.startsWith('#workspace')) {
          setCurrentPage('workspace');
          return;
        }
      }

      if (hash.startsWith('#workspace')) {
        setCurrentPage('landing');
        window.location.hash = '';
      } else if (hash.startsWith('#login')) {
        setAuthMode('login');
        setCurrentPage('auth');
      } else if (hash.startsWith('#signup')) {
        setAuthMode('signup');
        setCurrentPage('auth');
      } else if (hash === '' || hash === '#') {
        setCurrentPage('landing');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [dispatch]);

  const navigateToAuth = (mode) => {
    setAuthMode(mode);
    setCurrentPage('auth');
    window.location.hash = `#${mode}`;
  };

  const navigateToWorkspace = () => {
    setCurrentPage('workspace');
    window.location.hash = '#workspace';
  };

  const handleAuthSuccess = (userData) => {
    if (userData) {
      dispatch(setUser(userData));
    }
    setCurrentPage('workspace');
    window.location.hash = '#workspace';
  };

  const handleLogout = async () => {
    try {
      let token = reduxToken || null;
      if (!token) {
        try {
          token = localStorage.getItem('askdb_token');
        } catch {}
      }
      await fetch(`${API_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
    } catch (e) {
      console.warn('Logout request failed:', e);
    }
    dispatch(clearUser());
    await purgePersistedState();
    setCurrentPage('landing');
    window.location.hash = '';
    window.history.pushState(null, '', window.location.pathname);
  };

  const navigateToHome = () => {
    setCurrentPage('landing');
    window.history.pushState(null, '', window.location.pathname);
  };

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

  if (currentPage === 'workspace') {
    return (
      <Suspense fallback={<div className="flex h-screen w-screen items-center justify-center bg-white text-sm font-medium text-slate-500">Loading workspace...</div>}>
        <WorkspacePage user={user} onLogout={handleLogout} />
      </Suspense>
    );
  }

  if (currentPage === 'auth') {
    return (
      <Suspense fallback={<div className="flex min-h-screen w-full items-center justify-center bg-white text-sm font-medium text-slate-500">Loading...</div>}>
        <AuthPage 
          initialMode={authMode} 
          onBackToHome={navigateToHome} 
          onAuthSuccess={handleAuthSuccess} 
        />
      </Suspense>
    );
  }

  return (
    <div className="relative min-h-screen min-h-[100dvh] w-full bg-white overflow-x-hidden flex flex-col justify-between font-sans">
      {/* Background ambient lighting glow */}
      <div 
        className="pointer-events-none absolute top-0 right-0 z-0 h-[85vh] w-[75vw] [background:radial-gradient(circle_at_72%_30%,rgba(99,102,241,0.05)_0%,rgba(217,70,239,0.03)_40%,rgba(255,255,255,0)_70%)]" 
        aria-hidden="true" 
      />

      {/* Navigation Bar */}
      <header className="relative z-20 w-full px-8 py-6 shrink-0">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between">
          <div className="flex items-center gap-2.5 cursor-pointer select-none no-underline" onClick={navigateToHome}>
            <AskDBIcon size={30} />
            <span className="text-[21px] font-extrabold tracking-[-0.03em] text-slate-900">AskDB</span>
          </div>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-9">
            <button 
              onClick={navigateToWorkspace}
              className="text-[14.5px] font-medium text-slate-600 transition-colors hover:text-slate-900 cursor-pointer bg-transparent border-none p-0"
            >
              Workspace
            </button>
            <div className="group flex items-center gap-1.5 text-[14.5px] font-medium text-slate-600 transition-colors hover:text-slate-900 cursor-pointer select-none">
              <span>Product</span>
              <ChevronDown size={14} className="text-slate-500 transition-transform group-hover:translate-y-0.5" />
            </div>
            <div className="flex items-center gap-1.5 text-[14.5px] font-medium text-slate-600 transition-colors hover:text-slate-900 cursor-pointer select-none">
              <span>Solution</span>
            </div>
            <div className="group flex items-center gap-1.5 text-[14.5px] font-medium text-slate-600 transition-colors hover:text-slate-900 cursor-pointer select-none">
              <span>Resources</span>
              <ChevronDown size={14} className="text-slate-500 transition-transform group-hover:translate-y-0.5" />
            </div>
          </nav>

          <div className="flex items-center gap-6">
            <button 
              onClick={() => navigateToAuth('login')} 
              className="text-[14.5px] font-medium text-slate-900 transition-colors hover:text-indigo-600 cursor-pointer bg-transparent border-none p-0"
            >
              Login
            </button>
            <button 
              onClick={() => navigateToAuth('signup')} 
              className="rounded-[10px] bg-indigo-600 px-[22px] py-[9px] text-[14px] font-semibold text-white shadow-[0_4px_12px_rgba(79,70,229,0.25)] transition-all hover:bg-indigo-700 hover:-translate-y-0.5 hover:shadow-[0_6px_16px_rgba(79,70,229,0.35)] cursor-pointer"
            >
              Sign up
            </button>
          </div>
        </div>
      </header>

      {/* Main Hero Container - Vertically Centered */}
      <main className="relative z-10 w-full max-w-[1260px] mx-auto px-8 py-4 flex-1 flex flex-col justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-[1fr_1.35fr] items-center gap-12">
          {/* Left Column: Heading, Subtitle & Primary CTA */}
          <div className="text-left max-lg:text-center max-lg:flex max-lg:flex-col max-lg:items-center">
            <h1 className="text-[52px] font-extrabold leading-[1.12] tracking-[-0.035em] text-slate-900 mb-[22px] max-md:text-[38px]">
              Talk to Your Database<br />
              in Plain English
            </h1>
            <p className="text-[17.5px] font-normal leading-[1.6] text-slate-500 max-w-[470px] mb-[34px] max-lg:max-w-[580px] max-md:text-[16px]">
              An AI agent that converts natural language questions into validated SQL, executes them on your database, and returns clear, actionable insights.
            </p>
            <div className="flex items-center gap-4">
              <button 
                onClick={() => navigateToAuth('signup')}
                className="group inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-7 py-3.5 text-[15.5px] font-semibold text-white shadow-[0_14px_30px_-4px_rgba(79,70,229,0.45),0_4px_10px_-2px_rgba(79,70,229,0.2)] transition-all hover:bg-indigo-700 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-4px_rgba(79,70,229,0.55),0_6px_14px_-2px_rgba(79,70,229,0.3)] cursor-pointer"
              >
                <span>Get Started Free</span>
                <ChevronRight size={18} className="transition-transform group-hover:translate-x-0.5 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Right Column: Layered UI Preview Mockup */}
          <div className="relative flex justify-end items-center max-lg:justify-center">
            <div className="relative w-full max-w-[670px] pl-5 max-lg:pl-0">
              {/* Main App Card */}
              <div className="grid grid-cols-[165px_1fr] min-h-[440px] w-full rounded-[22px] border border-slate-100 bg-white shadow-[0_25px_60px_-15px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.03)] max-md:grid-cols-1 max-md:min-h-0">
                {/* Mockup Sidebar */}
                <aside aria-label="Workspace preview navigation" className="bg-white border-r border-slate-100 p-5 flex flex-col rounded-l-[22px] max-md:hidden">
                  {/* Attached logo in front of AskDB */}
                  <div className="flex items-center gap-2 text-[18px] font-extrabold tracking-[-0.025em] text-slate-900 mb-5 pl-1">
                    <AskDBIcon size={22} />
                    <span>AskDB</span>
                  </div>
                  <nav className="flex flex-col gap-1.5">
                    <button 
                      className={`flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[13px] text-left transition-all cursor-pointer ${
                        activeTab === 'Chat' 
                          ? 'border-[1.5px] border-purple-300 bg-[#fbfaff] font-semibold text-purple-700' 
                          : 'border-[1.5px] border-transparent font-medium text-slate-800 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                      onClick={() => setActiveTab('Chat')}
                    >
                      <ChatIcon />
                      <span>Chat</span>
                    </button>
                    <button 
                      className={`flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[13px] text-left transition-all cursor-pointer ${
                        activeTab === 'Connections' 
                          ? 'border-[1.5px] border-purple-300 bg-[#fbfaff] font-semibold text-purple-700' 
                          : 'border-[1.5px] border-transparent font-medium text-slate-800 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                      onClick={() => setActiveTab('Connections')}
                    >
                      <ConnectionsIcon />
                      <span>Connections</span>
                    </button>
                    <button 
                      className={`flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[13px] text-left transition-all cursor-pointer ${
                        activeTab === 'Schema' 
                          ? 'border-[1.5px] border-purple-300 bg-[#fbfaff] font-semibold text-purple-700' 
                          : 'border-[1.5px] border-transparent font-medium text-slate-800 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                      onClick={() => setActiveTab('Schema')}
                    >
                      <SchemaIcon />
                      <span className="flex flex-col leading-[1.25]">
                        <span>Schema</span>
                        <span>Explorer</span>
                      </span>
                    </button>
                    <button 
                      className={`flex items-center gap-2.5 rounded-[9px] px-3 py-2 text-[13px] text-left transition-all cursor-pointer ${
                        activeTab === 'History' 
                          ? 'border-[1.5px] border-purple-300 bg-[#fbfaff] font-semibold text-purple-700' 
                          : 'border-[1.5px] border-transparent font-medium text-slate-800 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                      onClick={() => setActiveTab('History')}
                    >
                      <HistoryIcon />
                      <span>Query History</span>
                    </button>
                  </nav>
                </aside>

                {/* Mockup Content Area */}
                <div className="bg-white p-6 pb-[75px] flex flex-col rounded-r-[22px] max-md:pb-6">
                  <header className="flex justify-between items-start mb-3.5">
                    <div className="flex flex-col gap-0.5">
                      <h2 className="text-[17px] font-bold tracking-[-0.02em] text-slate-900 m-0">Ask your data</h2>
                      <p className="text-[11.5px] font-normal text-slate-500 m-0">Get insights from your database using natural language</p>
                    </div>
                    {/* Database selector pill - only company_db with green dot */}
                    <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11.5px] font-medium text-slate-800 select-none cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                      <span className="h-[7px] w-[7px] rounded-full bg-emerald-500 shadow-[0_0_0_2px_rgba(34,197,94,0.2)]"></span>
                      <span>company_db</span>
                      <ChevronDown size={12} className="text-slate-500" />
                    </div>
                  </header>

                  <div className="flex flex-col gap-2.5">
                    {/* User Prompt */}
                    <div className="flex items-start justify-end gap-2.5">
                      <div className="rounded-[14px_14px_3px_14px] bg-[#f1edff] px-[14px] py-2 text-[12px] font-medium leading-[1.45] text-indigo-950 text-left max-w-[270px]">
                        Which department has the highest<br />average salary?
                      </div>
                      <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-purple-200 bg-white">
                        <User size={14} color="#7c3aed" />
                      </div>
                    </div>

                    {/* AI Response */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-purple-700 mt-0.5 shadow-[0_2px_6px_rgba(109,40,217,0.3)]">
                        <DatabaseCylinderIcon />
                      </div>
                      <div className="flex-1">
                        <div className="text-[12px] font-semibold text-slate-900 mb-1.5">Here's the result:</div>
                        <div className="rounded-lg border border-slate-100 bg-white overflow-hidden">
                          <table className="w-full border-collapse text-[11px]">
                            <thead>
                              <tr>
                                <th className="bg-slate-100 px-3 py-1.5 text-left font-semibold text-slate-800 border-b border-slate-100">department</th>
                                <th className="bg-slate-100 px-3 py-1.5 text-right font-semibold text-slate-800 border-b border-slate-100 [font-feature-settings:'tnum']">average_salary</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td className="px-3 py-1 text-slate-800 border-b border-slate-50">Engineering</td>
                                <td className="px-3 py-1 text-slate-800 border-b border-slate-50 text-right [font-feature-settings:'tnum']">128,450</td>
                              </tr>
                              <tr>
                                <td className="px-3 py-1 text-slate-800 border-b border-slate-50">Product</td>
                                <td className="px-3 py-1 text-slate-800 border-b border-slate-50 text-right [font-feature-settings:'tnum']">118,200</td>
                              </tr>
                              <tr>
                                <td className="px-3 py-1 text-slate-800">Sales</td>
                                <td className="px-3 py-1 text-slate-800 text-right [font-feature-settings:'tnum']">105,760</td>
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
              <div className="absolute -bottom-[24px] -left-[20px] z-10 w-[330px] box-border rounded-2xl border border-purple-100 bg-white p-3 shadow-[0_20px_40px_-10px_rgba(79,70,229,0.12),0_4px_12px_-2px_rgba(0,0,0,0.04)] transition-all hover:-translate-y-0.5 hover:shadow-[0_24px_45px_-10px_rgba(79,70,229,0.16),0_6px_16px_-2px_rgba(0,0,0,0.06)] max-md:relative max-md:bottom-auto max-md:left-auto max-md:w-full max-md:mt-4">
                <div className="flex items-center justify-between px-0.5">
                  <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-900">
                    <span className="font-mono text-[13px] font-bold text-purple-700">&lt;/&gt;</span>
                    <span>Generated SQL</span>
                  </div>
                  <button 
                    onClick={handleCopy} 
                    className="rounded p-1 text-slate-400 transition-all hover:bg-purple-50 hover:text-indigo-600 cursor-pointer"
                    title="Copy SQL"
                  >
                    {copied ? <CheckCheck size={14} color="#22c55e" /> : <Copy size={14} />}
                  </button>
                </div>
                <div className="mt-2 w-full box-border overflow-hidden rounded-[10px] bg-[#f1edff] px-3 py-2.5">
                  <pre className="m-0 font-mono text-[9.5px] leading-[1.55] text-slate-800 whitespace-pre box-border overflow-x-hidden">
                    <code>
                      <span className="font-bold text-purple-700">SELECT</span> department, <span className="font-bold text-purple-700">AVG</span>(salary) <span className="font-bold text-purple-700">AS</span> average_salary{'\n'}
                      <span className="font-bold text-purple-700">FROM</span> employees{'\n'}
                      <span className="font-bold text-purple-700">GROUP BY</span> department{'\n'}
                      <span className="font-bold text-purple-700">ORDER BY</span> average_salary <span className="font-bold text-purple-700">DESC</span>{'\n'}
                      <span className="font-bold text-purple-700">LIMIT</span> 1;
                    </code>
                  </pre>
                </div>
              </div>

              {/* Overlapping Card 2: Database Compatibility Pills (Bottom Right Corner) */}
              <div className="absolute -bottom-[16px] -right-[8px] z-10 flex items-center gap-3.5 rounded-xl border border-slate-100 bg-white px-3.5 py-1.5 shadow-[0_20px_40px_-10px_rgba(15,23,42,0.1),0_4px_12px_-2px_rgba(0,0,0,0.04)] transition-all hover:-translate-y-0.5 hover:shadow-[0_24px_45px_-10px_rgba(15,23,42,0.13),0_6px_16px_-2px_rgba(0,0,0,0.05)] max-md:relative max-md:bottom-auto max-md:right-auto max-md:w-full max-md:justify-around max-md:mt-3">
                <div className="flex items-center gap-1.5">
                  <PostgresIcon size={18} />
                  <span className="text-[11.5px] font-semibold text-slate-800">PostgreSQL</span>
                  <span className="flex h-[13.5px] w-[13.5px] shrink-0 items-center justify-center rounded-full bg-emerald-500">
                    <Check size={8} strokeWidth={3.5} color="#ffffff" />
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <MySQLIcon size={18} />
                  <span className="text-[11.5px] font-semibold text-slate-800">MySQL</span>
                  <span className="flex h-[13.5px] w-[13.5px] shrink-0 items-center justify-center rounded-full bg-emerald-500">
                    <Check size={8} strokeWidth={3.5} color="#ffffff" />
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <SQLiteIcon size={18} />
                  <span className="text-[11.5px] font-semibold text-slate-800">SQLite</span>
                  <span className="flex h-[13.5px] w-[13.5px] shrink-0 items-center justify-center rounded-full bg-emerald-500">
                    <Check size={8} strokeWidth={3.5} color="#ffffff" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Bottom Social Proof / Trust Section */}
      <footer className="relative z-10 w-full px-8 pt-5 pb-8 shrink-0 flex justify-center items-center">
        <div className="inline-flex items-center gap-9 max-md:flex-col max-md:gap-3">
          {/* Replaces 'Backed by Y Combinator' with 'Power by AI' */}
          <div className="inline-flex items-center gap-2 select-none cursor-pointer transition-transform hover:scale-[1.02]">
            <div className="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] bg-[#ff5722] shadow-[0_2px_4px_rgba(255,87,34,0.25)]">
              <span className="text-[11px] font-extrabold text-white leading-none tracking-[-0.3px]">AI</span>
            </div>
            <span className="text-[14.5px] font-bold text-[#ff5722] tracking-[-0.01em]">Power by AI</span>
          </div>

          <div className="text-[14.5px] font-medium text-slate-500">
            Trusted by Data-Driven Teams
          </div>
        </div>
      </footer>
    </div>
  );
}
