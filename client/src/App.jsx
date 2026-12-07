import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { setUser, setAuthToken, clearUser } from './store/authSlice';
import { purgePersistedState } from './store';
import { useDocumentMeta } from './hooks/useDocumentMeta';
import HeroPreview, { AskDBIcon } from './components/HeroPreview';

const AuthPage = lazy(() => import('./AuthPage'));
const WorkspacePage = lazy(() => import('./WorkspacePage'));
import { 
  ChevronDown, 
  ChevronRight,
  Database,
  ShieldCheck,
  BarChart3,
  Sparkles,
  BookOpen,
  Layers,
  Users,
  Code2
} from 'lucide-react';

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
  const [openMenu, setOpenMenu] = useState(null);
  const navRef = useRef(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleClickOutside = (e) => {
      if (navRef.current && !navRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const routeMetaKey =
    currentPage === 'workspace'
      ? 'workspace'
      : currentPage === 'auth'
        ? authMode === 'login'
          ? 'login'
          : 'signup'
        : 'landing';
  useDocumentMeta(routeMetaKey);

  const handleAuthSuccess = useCallback((userData) => {
    if (userData) {
      dispatch(setUser(userData));
    }
    setCurrentPage('workspace');
    window.location.hash = '#workspace';
  }, [dispatch]);

  // Keep hash synced when Redux rehydrates a logged-in user
  useEffect(() => {
    if (user) {
      const currentHash = window.location.hash;
      if (!currentHash.startsWith('#workspace')) {
        window.location.hash = '#workspace';
      }
    }
  }, [user]);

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
          Promise.resolve().then(() => handleAuthSuccess(parsedUser));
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
          } catch { /* ignore storage errors */ }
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
  }, [dispatch, handleAuthSuccess]);

  const navigateToAuth = (mode) => {
    setAuthMode(mode);
    setCurrentPage('auth');
    window.location.hash = `#${mode}`;
  };

  const navigateToWorkspace = () => {
    setCurrentPage('workspace');
    window.location.hash = '#workspace';
  };

  const handleLogout = async () => {
    try {
      let token = reduxToken || null;
      if (!token) {
        try {
          token = localStorage.getItem('askdb_token');
        } catch { /* ignore storage errors */ }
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

  const effectivePage = user ? 'workspace' : currentPage;

  if (effectivePage === 'workspace') {
    return (
      <Suspense fallback={<div className="flex h-screen w-screen items-center justify-center bg-white text-sm font-medium text-slate-500">Loading workspace...</div>}>
        <WorkspacePage user={user} onLogout={handleLogout} />
      </Suspense>
    );
  }

  if (effectivePage === 'auth') {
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
        className="pointer-events-none absolute top-0 right-0 z-0 h-[85vh] w-[75vw] [background:radial-gradient(circle_at_72%_32%,rgba(99,102,241,0.065)_0%,rgba(168,85,247,0.035)_42%,rgba(255,255,255,0)_72%)]" 
        aria-hidden="true" 
      />

      {/* Navigation Bar */}
      <header className="relative z-20 w-full py-5 sm:py-6 shrink-0">
        <div className="mx-auto flex w-full max-w-[1440px] px-5 sm:px-8 lg:px-12 xl:px-16 items-center justify-between">
          <div className="flex items-center gap-2.5 cursor-pointer select-none no-underline" onClick={navigateToHome}>
            <AskDBIcon size={29} />
            <span className="text-[20px] sm:text-[21px] font-extrabold tracking-[-0.03em] text-slate-900">AskDB</span>
          </div>

          <nav ref={navRef} aria-label="Primary navigation" className="hidden md:flex items-center gap-8 lg:gap-9 relative">
            <button 
              onClick={() => {
                setOpenMenu(null);
                navigateToWorkspace();
              }}
              className="text-[14.5px] font-medium text-slate-600 transition-colors hover:text-slate-900 cursor-pointer bg-transparent border-none p-0"
            >
              Workspace
            </button>

            {/* Product Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openMenu === 'product'}
                aria-haspopup="true"
                onClick={() => setOpenMenu((prev) => (prev === 'product' ? null : 'product'))}
                className={`group flex items-center gap-1.5 text-[14.5px] font-medium transition-colors cursor-pointer bg-transparent border-none p-0 ${
                  openMenu === 'product' ? 'text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Product</span>
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-200 ${
                    openMenu === 'product' ? 'rotate-180 text-indigo-600' : 'text-slate-400 group-hover:text-slate-600'
                  }`}
                />
              </button>

              {openMenu === 'product' && (
                <div className="absolute left-0 top-full mt-3 w-[320px] rounded-2xl border border-slate-200/80 bg-white p-2 shadow-[0_20px_44px_-12px_rgba(15,23,42,0.14)] z-50 animate-hero-fade-up">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100/80 text-purple-700">
                      <Sparkles size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Natural Language to SQL</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Convert plain English questions into validated SQL queries.</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100/80 text-indigo-700">
                      <Layers size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Schema Explorer</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Inspect tables, columns, and foreign-key relationships.</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100/80 text-emerald-700">
                      <ShieldCheck size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Read-Only Query Safety</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">AST-validated SELECT execution protects production data.</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100/80 text-purple-700">
                      <BarChart3 size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Interactive Charts</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Visualize SQL results instantly with tables and charts.</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Solution Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openMenu === 'solution'}
                aria-haspopup="true"
                onClick={() => setOpenMenu((prev) => (prev === 'solution' ? null : 'solution'))}
                className={`flex items-center gap-1.5 text-[14.5px] font-medium transition-colors cursor-pointer bg-transparent border-none p-0 ${
                  openMenu === 'solution' ? 'text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Solution</span>
              </button>

              {openMenu === 'solution' && (
                <div className="absolute left-0 top-full mt-3 w-[310px] rounded-2xl border border-slate-200/80 bg-white p-2 shadow-[0_20px_44px_-12px_rgba(15,23,42,0.14)] z-50 animate-hero-fade-up">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100/80 text-indigo-700">
                      <Users size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Data &amp; Product Teams</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Self-serve database answers without waiting on ad-hoc SQL.</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100/80 text-purple-700">
                      <Code2 size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Engineering Teams</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Inspect schemas, validate joins, and share query insights fast.</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToWorkspace();
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                      <Database size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Multi-Database Support</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Connect PostgreSQL, MySQL, SQLite, and Supabase in seconds.</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Resources Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openMenu === 'resources'}
                aria-haspopup="true"
                onClick={() => setOpenMenu((prev) => (prev === 'resources' ? null : 'resources'))}
                className={`group flex items-center gap-1.5 text-[14.5px] font-medium transition-colors cursor-pointer bg-transparent border-none p-0 ${
                  openMenu === 'resources' ? 'text-indigo-600' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Resources</span>
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-200 ${
                    openMenu === 'resources' ? 'rotate-180 text-indigo-600' : 'text-slate-400 group-hover:text-slate-600'
                  }`}
                />
              </button>

              {openMenu === 'resources' && (
                <div className="absolute right-0 top-full mt-3 w-[300px] rounded-2xl border border-slate-200/80 bg-white p-2 shadow-[0_20px_44px_-12px_rgba(15,23,42,0.14)] z-50 animate-hero-fade-up">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100/80 text-purple-700">
                      <BookOpen size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Quickstart Guide</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Connect your first PostgreSQL or MySQL database in 60s.</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      navigateToAuth('signup');
                    }}
                    className="w-full flex items-start gap-3 rounded-xl p-2.5 text-left hover:bg-purple-50/70 transition-colors cursor-pointer"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100/80 text-emerald-700">
                      <ShieldCheck size={15} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-slate-900">Read-Only Architecture</div>
                      <div className="text-[11.5px] text-slate-500 leading-snug">Learn how AskDB validates every generated SQL statement.</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </nav>

          <div className="flex items-center gap-4 sm:gap-5">
            <button 
              onClick={() => navigateToAuth('login')} 
              className="rounded-lg px-2.5 py-1.5 text-[14.5px] font-medium text-slate-700 transition-colors hover:text-indigo-600 hover:bg-slate-50 cursor-pointer bg-transparent border-none"
            >
              Login
            </button>
            <button 
              onClick={() => navigateToAuth('signup')} 
              className="rounded-[10px] bg-indigo-600 px-4 sm:px-[22px] py-[9px] text-[14px] font-semibold text-white shadow-[0_2px_10px_rgba(79,70,229,0.24)] transition-all duration-200 hover:bg-indigo-700 hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgba(79,70,229,0.34)] active:translate-y-0 cursor-pointer"
            >
              Sign up
            </button>
          </div>
        </div>
      </header>

      {/* Main Hero Container - Vertically Centered, Aligned Across All Breakpoints */}
      <main className="relative z-10 w-full max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 xl:px-16 py-6 lg:py-4 flex-1 flex flex-col justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-[1fr_1.35fr] xl:grid-cols-[2fr_3fr] items-center gap-10 lg:gap-10 xl:gap-14">
          {/* Left Column: Heading, Subtitle & Primary CTA */}
          <div className="text-left max-lg:text-center max-lg:flex max-lg:flex-col max-lg:items-center lg:pb-8 xl:pb-10 animate-hero-fade-up">
            <h1 className="text-[36px] sm:text-[44px] lg:text-[44px] xl:text-[52px] font-extrabold leading-[1.12] tracking-[-0.035em] text-slate-900 mb-5">
              Talk to Your Database<br />
              in Plain English
            </h1>
            <p className="text-[16px] sm:text-[17px] xl:text-[17.5px] font-normal leading-[1.6] text-slate-500 max-w-[500px] mb-8 max-lg:max-w-[580px]">
              An AI agent that converts natural language questions into validated SQL, executes them on your database, and returns clear, actionable insights.
            </p>
            <div className="flex items-center gap-4">
              <button 
                onClick={() => navigateToAuth('signup')}
                className="group inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-7 py-3.5 text-[15.5px] font-semibold text-white shadow-[0_12px_28px_-4px_rgba(79,70,229,0.42),0_4px_10px_-2px_rgba(79,70,229,0.18)] transition-all duration-200 hover:bg-indigo-700 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_-4px_rgba(79,70,229,0.50),0_6px_14px_-2px_rgba(79,70,229,0.26)] active:translate-y-0 cursor-pointer"
              >
                <span>Get Started Free</span>
                <ChevronRight size={18} className="transition-transform duration-200 group-hover:translate-x-0.5 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Right Column: Interactive Product Interface Preview */}
          <HeroPreview />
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
