import React, { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { clearUser } from './store/authSlice';
import { setConnectedConnection, clearConnectedConnection } from './store/connectionSlice';
import { setSchema, clearSchema, setLastCronDate } from './store/schemaSlice';
import { transformMcpTables, transformMcpRelationships } from './SchemaVisualizer';
import {
  Menu,
  MessageSquare,
  Layers,
  History,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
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
  AlertCircle,
  Eye,
  EyeOff,
  Info,
  Code2,
  FileText,
  Loader2
} from 'lucide-react';
import postgresLogo from './assets/postgres-exact-tight.png';
import mysqlLogo from './assets/mysql-exact-tight.png';
import SchemaVisualizer from './SchemaVisualizer';
import QueryChart from './components/visualization/QueryChart';
import { DotLottieReact } from '@lottiefiles/dotlottie-react';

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

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export default function WorkspacePage({ user, onLogout }) {
  const dispatch = useDispatch();
  const reduxUser = useSelector((state) => state.auth?.user);
  const activeUser = reduxUser || user;
  const displayName = activeUser?.name || (activeUser?.email ? activeUser.email.split('@')[0] : "User");
  const displayEmail = activeUser?.email || "";
  const displayPicture = activeUser?.picture || null;
  const userInitials = (() => {
    if (!displayName) return "U";
    const parts = displayName.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  })();
  const userFirstName = (() => {
    if (!displayName) return "User";
    return displayName.trim().split(/\s+/)[0];
  })();
  const workspaceHeaderTitle = `${userFirstName}'s Workspace`;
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

  // Check for prefers-reduced-motion accessibility preference
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (e) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);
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

  // Connected Database State stored in Redux (persisted & synced globally)
  const reduxConnectedDb = useSelector((state) => state.connection?.currentConnection);
  const connectedDb = reduxConnectedDb;

  const setConnectedDb = (conn) => {
    if (conn) {
      dispatch(setConnectedConnection(conn));
    } else {
      dispatch(clearConnectedConnection());
    }
  };

  // Connections List State (Loaded dynamically from GET /api/connections/my_connections - NO static data)
  const [connections, setConnections] = useState([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);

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

  useEffect(() => {
    if (connections && connections.length > 0) {
      const isDummy = reduxConnectedDb && (
        String(reduxConnectedDb.host || '').includes('example.com') ||
        String(reduxConnectedDb.host || '').includes('askdb.internal') ||
        reduxConnectedDb.id === 'conn-1'
      );
      if ((!reduxConnectedDb && window.location.hash.includes('connected=true')) || isDummy) {
        // Prefer real active user database connection over any demo/unreachable hosts
        const validConn = connections.find(c => c.host && !c.host.includes('example.com') && !c.host.includes('askdb.internal')) || connections[0];
        if (validConn) {
          dispatch(setConnectedConnection(validConn));
        }
      }
    }
  }, [reduxConnectedDb, connections, dispatch]);

  // ---------------------------------------------------------------------------
  // Daily 12:00 O'Clock Cron Job: Schema Updation for Currently Connected Database
  // ---------------------------------------------------------------------------
  const lastCronDate = useSelector((state) => state.schema?.lastCronDate);

  useEffect(() => {
    let cronTimerId = null;
    let checkIntervalId = null;

    const runSchemaUpdation = async () => {
      if (!reduxConnectedDb) return;
      const connId = reduxConnectedDb.dbId || String(reduxConnectedDb.id).replace(/^conn-/, '');
      if (!connId) return;

      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      try {
        const headers = { 'Content-Type': 'application/json' };
        const uId = activeUser?.id || reduxConnectedDb.userId || reduxConnectedDb.user_id;
        if (uId) headers['x-user-id'] = String(uId);

        const res = await fetch(`${API_URL}/api/schema/fetch_schema?connectionId=${connId}`, {
          method: 'GET',
          headers,
          credentials: 'include',
        });

        if (res.ok) {
          const json = await res.json();
          const rawTables = json?.data?.tables || json?.tables || [];
          const rawRels = json?.data?.relationships || json?.relationships || [];
          const parsedTables = transformMcpTables(rawTables) || [];
          const parsedRels = transformMcpRelationships(rawRels, parsedTables) || [];

          dispatch(setSchema({
            connectionId: connId,
            tables: parsedTables,
            relationships: parsedRels,
            rawTables,
            rawRels,
          }));

          dispatch(setLastCronDate(todayStr));

          setNotifications(prev => [
            {
              id: Date.now(),
              title: 'Daily Schema Updation (12:00 Cron)',
              desc: `Live schema for ${reduxConnectedDb.name || 'connected database'} synchronized successfully.`,
              time: '12:00',
              unread: true
            },
            ...prev
          ]);
        }
      } catch (err) {
        console.warn('[SchemaCron] Daily 12:00 schema updation notice:', err);
      }
    };

    const scheduleNext12OClock = () => {
      const now = new Date();
      let next12 = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
      if (now.getTime() >= next12.getTime()) {
        next12.setDate(next12.getDate() + 1);
      }
      const delayMs = next12.getTime() - now.getTime();

      cronTimerId = setTimeout(() => {
        runSchemaUpdation();
        scheduleNext12OClock();
      }, delayMs);
    };

    // 1. If 12:00 has arrived today and cron has not run yet today, run immediately:
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (now.getHours() >= 12 && lastCronDate !== todayStr && reduxConnectedDb) {
      runSchemaUpdation();
    }

    // 2. Schedule next exact 12:00:00 trigger
    scheduleNext12OClock();

    // 3. Heartbeat check every 60s in case machine wakes from sleep
    checkIntervalId = setInterval(() => {
      const current = new Date();
      const currentTodayStr = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
      if (current.getHours() >= 12 && lastCronDate !== currentTodayStr && reduxConnectedDb) {
        runSchemaUpdation();
      }
    }, 60000);

    return () => {
      if (cronTimerId) clearTimeout(cronTimerId);
      if (checkIntervalId) clearInterval(checkIntervalId);
    };
  }, [reduxConnectedDb, activeUser, lastCronDate, dispatch]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedConnection, setSelectedConnection] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(() => {
    return window.location.hash.includes('create=true');
  });
  const [showPassword, setShowPassword] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  // Create Connection Form State
  const [createMode, setCreateMode] = useState('string');
  const [createUri, setCreateUri] = useState('');
  const [createError, setCreateError] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [createManual, setCreateManual] = useState({
    engine: 'postgresql',
    name: '',
    host: 'localhost',
    port: '5432',
    database: '',
    filePath: '/var/data/analytics.sqlite',
    username: '',
    password: '',
    ssl: true,
    pooling: true
  });
  const [connectionName, setConnectionName] = useState('');

  // Fetch connections from backend API
  const fetchConnections = async () => {
    setConnectionsLoading(true);
    try {
      const headers = {};
      if (activeUser?.id) {
        headers['x-user-id'] = String(activeUser.id);
      }
      const res = await fetch(`${API_URL}/api/connections/my_connections`, {
        credentials: 'include',
        headers
      });
      if (res.status === 401) {
        if (onLogout) onLogout();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setConnections(Array.isArray(data?.connections) ? data.connections : []);
      }
    } catch (err) {
      console.warn('Failed to load connections from /api/connections/my_connections:', err);
    } finally {
      setConnectionsLoading(false);
    }
  };

  useEffect(() => {
    fetchConnections();
  }, [activeTab, activeUser?.id]);

  // Extract individual parameters from connection string
  const parseConnectionString = (rawUri) => {
    const uri = String(rawUri || '').trim();
    let type = 'PostgreSQL';
    let host = 'localhost';
    let port = '5432';
    let database = 'database';
    let username = 'postgres';
    let password = '';
    let ssl = true;

    if (uri.startsWith('mysql://')) {
      type = 'MySQL';
      port = '3306';
      username = 'root';
    } else if (uri.startsWith('sqlite:')) {
      type = 'SQLite';
      port = 'File';
      const clean = uri.replace(/^sqlite:\/\/\/?/, '');
      database = clean.split('/').pop() || 'analytics.sqlite';
      host = clean;
      username = 'local_user';
      password = '';
      ssl = false;
      return { type, host, port, database, database_name: database, username, password, ssl };
    } else {
      type = 'PostgreSQL';
      port = '5432';
      username = 'postgres';
    }

    try {
      const url = new URL(uri);
      if (url.hostname) host = url.hostname;
      if (url.port) port = url.port;
      if (url.pathname) database = url.pathname.replace(/^\//, '');
      if (url.username) username = decodeURIComponent(url.username);
      if (url.password) password = decodeURIComponent(url.password);
      if (url.searchParams.has('sslmode')) {
        ssl = url.searchParams.get('sslmode') !== 'disable';
      }
    } catch (err) {
      const match = uri.match(/^(?:(?:postgres(?:ql)?|mysql):\/\/)?(?:([^:@]+)(?::([^@]+))?@)?([^:\/\?]+)(?::(\d+))?(?:\/([^?]+))?/i);
      if (match) {
        if (match[1]) username = decodeURIComponent(match[1]);
        if (match[2]) password = decodeURIComponent(match[2]);
        if (match[3]) host = match[3];
        if (match[4]) port = match[4];
        if (match[5]) database = match[5];
      }
    }

    return { type, host, port, database, database_name: database, username, password, ssl };
  };

  const handleOpenDetails = (conn) => {
    if (!conn) return;
    let parsed = {};
    if (conn.uri) {
      parsed = parseConnectionString(conn.uri);
    }
    const details = {
      ...conn,
      name: conn.name || parsed.database || conn.database || conn.database_name || 'Database Connection',
      host: (conn.host && conn.host !== 'localhost') ? conn.host : (parsed.host || conn.host || 'localhost'),
      port: (conn.port && conn.port !== '5432') ? conn.port : (parsed.port || conn.port || (conn.type === 'PostgreSQL' ? '5432' : conn.type === 'MySQL' ? '3306' : 'File')),
      database: conn.database || conn.database_name || parsed.database || 'database',
      database_name: conn.database_name || conn.database || parsed.database || 'database',
      username: (conn.username && conn.username !== 'admin') ? conn.username : (parsed.username || conn.username || (conn.type === 'MySQL' ? 'root' : 'postgres')),
      password: conn.password || parsed.password || '••••••••••••'
    };
    setSelectedConnection(details);
    setShowPassword(false);
    setDetailsPooling(conn.connectionPooling ?? true);
  };

  // Strict Validation: Reject any db other than PostgreSQL, MySQL, SQLite
  const validateEngine = (strOrEngine) => {
    const trimmed = (strOrEngine || '').trim();
    if (!trimmed) {
      return { valid: false, error: 'Please enter a connection string or details.' };
    }

    // Check URI protocol
    const match = trimmed.match(/^([a-zA-Z0-9_+.-]+):\/\//);
    if (match) {
      const proto = match[1].toLowerCase();
      if (proto === 'postgresql' || proto === 'postgres') return { valid: true, type: 'PostgreSQL' };
      if (proto === 'mysql') return { valid: true, type: 'MySQL' };
      if (proto === 'sqlite' || proto === 'sqlite3') return { valid: true, type: 'SQLite' };
      
      // REJECT any other protocol
      return {
        valid: false,
        error: `Unsupported database "${proto}". AskDB only supports PostgreSQL, MySQL, and SQLite.`
      };
    }

    // Check manual engine type
    const lower = trimmed.toLowerCase();
    if (lower === 'postgresql' || lower === 'mysql' || lower === 'sqlite') {
      return { valid: true, type: lower === 'postgresql' ? 'PostgreSQL' : lower === 'mysql' ? 'MySQL' : 'SQLite' };
    }

    return {
      valid: false,
      error: `Unsupported database "${trimmed}". AskDB only supports PostgreSQL, MySQL, and SQLite.`
    };
  };

  // Generate clean connection string from user inputs
  const getConnectionString = (conn, isRevealed) => {
    if (!conn) return '';
    if (conn.uri && !isRevealed) {
      return conn.uri.replace(/(:\/\/[^:]+:)([^@]+)(@)/, '$1••••••••••••$3');
    }
    if (conn.uri && isRevealed) {
      return conn.uri;
    }
    const pwd = isRevealed ? (conn.password || 'password123') : '••••••••••••';
    if (conn.type === 'PostgreSQL') {
      const user = conn.username || conn.role || 'postgres';
      const host = conn.host || 'localhost';
      const port = conn.port || '5432';
      return `postgresql://${user}:${pwd}@${host}:${port}/${conn.database || conn.dbName || conn.database_name}`;
    }
    if (conn.type === 'MySQL') {
      const user = conn.username || conn.role || 'root';
      const host = conn.host || 'localhost';
      const port = conn.port || '3306';
      return `mysql://${user}:${pwd}@${host}:${port}/${conn.database || conn.dbName || conn.database_name}`;
    }
    if (conn.type === 'SQLite') {
      const path = conn.filePath || conn.host || `/var/data/${conn.database || conn.dbName}`;
      return `sqlite://${path.startsWith('/') ? path : '/' + path}`;
    }
    return '';
  };

  const handleConnectConnection = async (conn) => {
    if (!conn) return;
    const targetId = conn.dbId || String(conn.id).replace(/^conn-/, '');
    let activeData = {
      ...conn,
      name: conn.name || conn.database || conn.dbName,
      type: conn.type,
      host: conn.host || 'localhost',
      tables: conn.type === 'SQLite' ? 8 : 14,
      rows: '42,850'
    };

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (activeUser?.id) headers['x-user-id'] = String(activeUser.id);
      const res = await fetch(`${API_URL}/api/connections/${targetId}/connect`, {
        method: 'POST',
        headers,
        credentials: 'include'
      });
      if (res.status === 401) {
        if (onLogout) onLogout();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (data?.connection) {
          activeData = {
            ...activeData,
            ...data.connection,
            name: data.connection.name || activeData.name
          };
        }
      }
    } catch (err) {
      console.warn('API connect error:', err);
    }

    setConnectedDb(activeData);
    setSelectedConnection(null);
    setShowCreateModal(false);

    // Save db schema into Redux immediately upon connecting so we don't need to fetch it again and again
    try {
      const sHeaders = { 'Content-Type': 'application/json' };
      if (activeUser?.id) sHeaders['x-user-id'] = String(activeUser.id);
      fetch(`${API_URL}/api/schema/fetch_schema?connectionId=${targetId}`, {
        method: 'GET',
        headers: sHeaders,
        credentials: 'include'
      })
        .then(res => res.ok ? res.json() : null)
        .then(json => {
          if (json) {
            const rawTables = json?.data?.tables || json?.tables || [];
            const rawRels = json?.data?.relationships || json?.relationships || [];
            const parsedTables = transformMcpTables(rawTables) || [];
            const parsedRels = transformMcpRelationships(rawRels, parsedTables) || [];
            dispatch(setSchema({
              connectionId: targetId,
              tables: parsedTables,
              relationships: parsedRels,
              rawTables,
              rawRels,
            }));
          }
        })
        .catch(e => console.warn('Auto-schema fetch notice:', e.message));
    } catch (_) {}

    setNotifications(prev => [
      {
        id: Date.now(),
        title: `Connected to ${activeData.name} (${activeData.type})`,
        desc: 'Connection active. Ready to run plain English queries.',
        time: 'Just now',
        unread: true
      },
      ...prev
    ]);
  };

  const handleDeleteConnection = async (conn) => {
    if (!conn) return;
    const targetId = conn.dbId || String(conn.id).replace(/^conn-/, '');
    try {
      const headers = {};
      if (activeUser?.id) headers['x-user-id'] = String(activeUser.id);
      const res = await fetch(`${API_URL}/api/connections/${targetId}`, {
        method: 'DELETE',
        headers,
        credentials: 'include'
      });
      if (res.status === 401) {
        if (onLogout) onLogout();
        return;
      }
      if (res.ok) {
        dispatch(clearSchema(targetId));
        setConnections(prev => prev.filter(c => c.id !== conn.id && c.dbId !== conn.dbId));
        if (connectedDb && (connectedDb.id === conn.id || connectedDb.dbId === conn.dbId || connectedDb.name === conn.name)) {
          setConnectedDb(null);
        }
        setSelectedConnection(null);
        await fetchConnections();
      }
    } catch (err) {
      console.error('Failed to delete connection via API:', err);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError('');
    setCreateLoading(true);

    let payload = {};
    let finalConn = null;

    if (createMode === 'string') {
      const check = validateEngine(createUri);
      if (!check.valid) {
        setCreateError(check.error);
        setCreateLoading(false);
        return;
      }

      const parsed = parseConnectionString(createUri);
      const chosenName = connectionName.trim() || parsed.database || `${parsed.type} Connection`;

      payload = {
        name: chosenName,
        uri: createUri.trim(),
        type: parsed.type,
        host: parsed.host,
        port: parsed.port !== 'File' ? parseInt(parsed.port, 10) : null,
        database_name: parsed.database,
        username: parsed.username,
        password: parsed.password,
        ssl: parsed.ssl
      };

      finalConn = {
        id: `conn-${Date.now()}`,
        name: chosenName,
        dbName: parsed.database,
        type: parsed.type,
        database: parsed.database,
        database_name: parsed.database,
        username: parsed.username || 'admin',
        host: parsed.host || 'localhost',
        port: parsed.port || '5432',
        password: parsed.password || '••••••••••••',
        uri: createUri.trim(),
        ssl: parsed.ssl
      };
    } else {
      const check = validateEngine(createManual.engine);
      if (!check.valid) {
        setCreateError(check.error);
        setCreateLoading(false);
        return;
      }

      if (!createManual.database.trim()) {
        setCreateError('Database name is required.');
        setCreateLoading(false);
        return;
      }

      const chosenName = connectionName.trim() || createManual.name.trim() || createManual.database.trim();

      if (check.type === 'SQLite') {
        const filePath = (createManual.filePath || '').trim() || `/var/data/${createManual.database}`;
        payload = {
          name: chosenName,
          type: 'SQLite',
          database_name: createManual.database.trim(),
          host: filePath,
          filePath: filePath,
          port: null,
          username: '',
          password: '',
          ssl: false,
          pooling: false
        };

        finalConn = {
          id: `conn-${Date.now()}`,
          name: chosenName,
          dbName: createManual.database.trim(),
          type: 'SQLite',
          database: createManual.database.trim(),
          database_name: createManual.database.trim(),
          filePath: filePath,
          host: filePath,
          port: 'File',
          password: ''
        };
      } else {
        payload = {
          name: chosenName,
          type: check.type,
          host: createManual.host || 'localhost',
          port: parseInt(createManual.port || (check.type === 'PostgreSQL' ? '5432' : '3306'), 10),
          database_name: createManual.database.trim(),
          username: createManual.username || (check.type === 'PostgreSQL' ? 'postgres' : 'root'),
          password: createManual.password || '',
          ssl: createManual.ssl !== undefined ? createManual.ssl : true,
          pooling: createManual.pooling !== undefined ? createManual.pooling : true
        };

        finalConn = {
          id: `conn-${Date.now()}`,
          name: chosenName,
          dbName: createManual.database.trim(),
          type: check.type,
          database: createManual.database.trim(),
          database_name: createManual.database.trim(),
          username: createManual.username || (check.type === 'PostgreSQL' ? 'postgres' : 'root'),
          host: createManual.host || 'localhost',
          port: createManual.port || (check.type === 'PostgreSQL' ? '5432' : '3306'),
          password: createManual.password || 'password123'
        };
      }
    }

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (activeUser?.id) headers['x-user-id'] = String(activeUser.id);
      const res = await fetch(`${API_URL}/api/connections/create`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      if (res.status === 401) {
        if (onLogout) onLogout();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data?.message || data?.error || 'Database connection test failed. Could not establish connection.');
        return;
      }

      if (data?.connection) {
        finalConn = {
          ...finalConn,
          ...data.connection,
          id: data.connection.id || finalConn.id,
          dbId: data.connection.dbId,
          name: data.connection.name || finalConn.name,
          database: data.connection.database_name || finalConn.database
        };
      }

      await fetchConnections();
      await handleConnectConnection(finalConn);
      setConnectionName('');
      setCreateUri('');
      setShowCreateModal(false);
    } catch (err) {
      console.warn('API create connection error:', err);
      setCreateError(err.message || 'Network error while creating database connection.');
    } finally {
      setCreateLoading(false);
    }
  };

  // Chat & Query State
  const [inputQuestion, setInputQuestion] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [chatHistory, setChatHistory] = useState(() => {
    if (window.location.hash.includes('chat=demo') || window.location.hash.includes('chat=paginated')) {
      return [
        {
          id: 'demo-query-1',
          question: 'Top 5 customers by revenue',
          sql: `SELECT company, country, SUM(total_amount) AS revenue, COUNT(o.id) AS orders_count\nFROM customers c\nJOIN orders o ON c.id = o.customer_id\nGROUP BY company, country\nORDER BY revenue DESC;`,
          time: '14ms',
          columns: ['company', 'country', 'revenue', 'orders_count'],
          visualization: {
            enabled: true,
            chart_type: 'bar',
            title: 'Top Customers by Revenue',
            description: 'Comparison of total revenue across companies',
            x_axis: 'company',
            y_axis: ['revenue'],
            legend: false,
          },
          rows: [
            ['Acme Corp', 'United States', '$482,900', '142'],
            ['Globex Inc', 'Germany', '$340,120', '98'],
            ['Soylent Corp', 'United Kingdom', '$289,450', '85'],
            ['Initech Ltd', 'Canada', '$245,600', '74'],
            ['Umbrella Corp', 'Japan', '$210,300', '63'],
            ['Stark Industries', 'United States', '$195,800', '59'],
            ['Wayne Enterprises', 'United States', '$182,400', '51'],
            ['Cyberdyne Systems', 'Germany', '$164,200', '48'],
            ['Hooli Inc', 'United States', '$148,900', '42'],
            ['Massive Dynamic', 'United Kingdom', '$135,400', '39'],
            ['Pied Piper', 'United States', '$121,000', '35'],
            ['Dunder Mifflin', 'United States', '$98,500', '28']
          ]
        }
      ];
    }
    return [];
  });
  const [copiedId, setCopiedId] = useState(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (chatHistory.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatHistory]);

  // View mode per message ID: 'result' (default) or 'sql' (replaces current result with SQL query)
  const [chatViewModeMap, setChatViewModeMap] = useState(() => {
    if (window.location.hash.includes('view=sql') || window.location.hash.includes('sql=expanded')) {
      return { 'demo-query-1': 'sql' };
    }
    return {};
  });

  const getViewMode = (id) => chatViewModeMap[id] || 'result';
  const toggleViewMode = (id) => {
    setChatViewModeMap(prev => ({
      ...prev,
      [id]: prev[id] === 'sql' ? 'result' : 'sql'
    }));
  };

  // Pagination state per message ID (defaults to page 1)
  const [chatPageMap, setChatPageMap] = useState({});
  const getPage = (id) => chatPageMap[id] || 1;
  const setPage = (id, page) => {
    setChatPageMap(prev => ({
      ...prev,
      [id]: page
    }));
  };

  // Query History State with dynamic API fetching
  const [historyList, setHistoryList] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchHistory = async () => {
    setHistoryLoading(true);
    try {
      const headers = {};
      if (activeUser?.id) {
        headers['x-user-id'] = String(activeUser.id);
      }
      const res = await fetch(`${API_URL}/api/history/query_history`, {
        credentials: 'include',
        headers
      });
      if (res.status === 401) {
        if (onLogout) onLogout();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data?.history)
          ? data.history
          : Array.isArray(data?.data)
          ? data.data
          : [];

        const formatted = rawList.map((item) => {
          let columns = Array.isArray(item.columns) ? item.columns : [];
          if (columns.length === 0 && Array.isArray(item.result_columns)) {
            columns = item.result_columns;
          } else if (
            columns.length === 0 &&
            Array.isArray(item.result_preview) &&
            item.result_preview.length > 0 &&
            typeof item.result_preview[0] === 'object' &&
            !Array.isArray(item.result_preview[0])
          ) {
            columns = Object.keys(item.result_preview[0]);
          }

          let rows = Array.isArray(item.rows) ? item.rows : [];
          if (rows.length === 0 && Array.isArray(item.result_preview)) {
            if (item.result_preview.length > 0 && Array.isArray(item.result_preview[0])) {
              rows = item.result_preview;
            } else {
              rows = item.result_preview.map((obj) => {
                if (Array.isArray(obj)) return obj;
                if (!obj || typeof obj !== 'object') return [String(obj)];
                return columns.map((col) => {
                  const val = obj[col];
                  return val !== undefined && val !== null ? String(val) : '-';
                });
              });
            }
          }

          let textResult = item.textResult || item.text_result || null;
          if (!textResult && typeof item.result_preview === 'string') {
            textResult = item.result_preview;
          } else if (!textResult && typeof item.resultPreview === 'string') {
            textResult = item.resultPreview;
          }

          return {
            ...item,
            id: item.id ?? item.dbId,
            prompt: item.prompt || '',
            sql: item.sql || item.generated_sql || item.generatedSql || '',
            latency: item.latency || (item.execution_time_ms ? `${item.execution_time_ms}ms` : '0ms'),
            status: item.status || (item.execution_status === 'failed' ? 'Failed' : 'Success'),
            columns,
            rows,
            textResult
          };
        });

        setHistoryList(formatted);
      }
    } catch (err) {
      console.warn('Failed to load query history from /api/history/query_history:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'history') {
      fetchHistory();
    }
  }, [activeTab, activeUser?.id]);

  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(4);
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState({});
  const [expandedSqlIds, setExpandedSqlIds] = useState({});
  const [copiedResultId, setCopiedResultId] = useState(null);

  const toggleHistoryItem = (id) => {
    setExpandedHistoryIds(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const toggleExpandSql = (id) => {
    setExpandedSqlIds(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const handleCopyResultText = (id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedResultId(id);
    setTimeout(() => setCopiedResultId(null), 2000);
  };

  const formatResultAsText = (item) => {
    if (!item) return '';
    if (typeof item.textResult === 'string' && item.textResult.trim()) return item.textResult;
    if (typeof item.text_result === 'string' && item.text_result.trim()) return item.text_result;
    if (typeof item.text === 'string' && item.text.trim()) return item.text;
    if (typeof item.response === 'string' && item.response.trim()) return item.response;
    if (typeof item.answer === 'string' && item.answer.trim()) return item.answer;
    if (typeof item.rows === 'string' && item.rows.trim()) return item.rows;
    if (typeof item.result_preview === 'string' && item.result_preview.trim()) return item.result_preview;
    if (typeof item.resultPreview === 'string' && item.resultPreview.trim()) return item.resultPreview;
    if (item.result_preview && typeof item.result_preview === 'object' && !Array.isArray(item.result_preview)) {
      if (item.result_preview.text) return String(item.result_preview.text);
      if (item.result_preview.message) return String(item.result_preview.message);
      return JSON.stringify(item.result_preview, null, 2);
    }
    return '';
  };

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

  const executeQuestion = async (text) => {
    if (!text || !text.trim() || isGenerating) return;
    const cleanText = text.trim();
    setIsGenerating(true);

    const tempId = `query-${Date.now()}`;
    const pendingQuery = {
      id: tempId,
      question: cleanText,
      isLoading: true, // Key flag for generation wait animation
      time: 'Generating...',
      sql: null,
      columns: [],
      rows: [],
      textResult: null,
      visualization: null,
    };

    // 1. Immediately render user question and generation animation in UI!
    setChatHistory((prev) => [...prev, pendingQuery]);

    setTimeout(() => {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 40);

    let sql = null;
    let cols = [];
    let rows = [];
    let latency = '14ms';
    let textResult = null;
    let vizConfig = null;

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (activeUser?.id) headers['x-user-id'] = String(activeUser.id);
      const res = await fetch(`${API_URL}/api/chat/query`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          prompt: cleanText,
          connectionId: connectedDb?.id || connectedDb?.dbId || null
        })
      });
      if (res.status === 401) {
        if (onLogout) onLogout();
        setIsGenerating(false);
        return;
      }
      if (res.ok) {
        const json = await res.json();
        if (json?.data) {
          if (json.data.sql) sql = json.data.sql;
          if (Array.isArray(json.data.columns)) cols = json.data.columns;
          if (Array.isArray(json.data.rows)) rows = json.data.rows;
          if (json.data.textResult || json.data.text_result) {
            textResult = json.data.textResult || json.data.text_result;
          } else if (typeof json.data.text === 'string') {
            textResult = json.data.text;
          } else if (typeof json.data.response === 'string') {
            textResult = json.data.response;
          } else if (typeof json.data.message === 'string') {
            textResult = json.data.message;
          } else if (typeof json.data.answer === 'string') {
            textResult = json.data.answer;
          } else if (typeof json.data.rows === 'string') {
            textResult = json.data.rows;
          }
          if (json.data.visualization) vizConfig = json.data.visualization;
          if (json.data.executionTimeMs) latency = `${json.data.executionTimeMs}ms`;
        }
      } else {
        const errorJson = await res.json().catch(() => ({}));
        if (errorJson.blocked || res.status === 400) {
          sql = null;
          cols = [];
          rows = [];
          textResult = errorJson.message || errorJson.data?.message || 'Query blocked by safety guardrails.';
        } else {
          textResult = errorJson.message || 'Failed to process query.';
        }
        if (errorJson.executionTimeMs) latency = `${errorJson.executionTimeMs}ms`;
      }
    } catch (e) {
      textResult = 'Network or connection error. Please try again.';
    } finally {
      setIsGenerating(false);
    }

    // 2. Update the pending query with the final response
    setChatHistory((prev) =>
      prev.map((item) =>
        item.id === tempId
          ? {
              ...item,
              isLoading: false,
              sql,
              time: latency,
              columns: cols,
              rows,
              textResult,
              visualization: vizConfig,
            }
          : item
      )
    );

    // 3. Add to query history list
    setHistoryList((prev) => [
      {
        id: `hist-${Date.now()}`,
        prompt: cleanText,
        sql,
        time: 'Just now',
        latency,
        status: sql || (Array.isArray(rows) && rows.length > 0) ? 'Success' : (textResult ? 'Notice' : 'Failed'),
        columns: cols,
        rows,
        textResult,
        text_result: textResult,
      },
      ...prev,
    ]);

    setTimeout(() => {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const handleSendQuestion = (e) => {
    e.preventDefault();
    if (!inputQuestion.trim() || isGenerating) return;
    const q = inputQuestion;
    setInputQuestion('');
    executeQuestion(q);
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
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Profile Avatar matching screenshot */}
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e8f5e9] text-emerald-800 font-bold text-[11px] border border-emerald-200 shadow-2xs overflow-hidden">
                {displayPicture ? (
                  <img src={displayPicture} alt={displayName} className="h-full w-full object-cover" />
                ) : (
                  <span className="text-emerald-700">
                    {userInitials}
                  </span>
                )}
                <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white" />
              </div>
              <span className="text-[13.5px] font-bold text-slate-800 tracking-tight truncate max-w-[130px]">
                {displayName}
              </span>
            </div>
            <ChevronDown 
              size={14} 
              className={`text-slate-400 transition-transform duration-200 shrink-0 ${userMenuOpen ? 'rotate-180 text-slate-700' : ''}`} 
            />
          </button>

          {/* User Popover Dropdown Menu (Logout + Notification) */}
          {userMenuOpen && (
            <div className="absolute bottom-[72px] left-3.5 right-3.5 z-50 rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_16px_36px_-6px_rgba(15,23,42,0.14)] animate-in fade-in slide-in-from-bottom-2 duration-150">
              <div className="px-3 py-2 border-b border-slate-100">
                <p className="text-[13px] font-bold text-slate-900 leading-tight truncate">{displayName}</p>
                <p className="text-[11.5px] text-slate-500 truncate mt-0.5">{displayEmail}</p>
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

            {/* Workspace Title: {username}'s Workspace */}
            <div className="flex items-center gap-2 text-[14px]">
              <span 
                className="font-normal text-slate-500 hover:text-slate-700 cursor-pointer transition-colors" 
                onClick={() => setActiveTab('chat')}
                title="Go to default workspace view"
              >
                {workspaceHeaderTitle}
              </span>
            </div>
          </div>

          {/* Right: + Connect Database (or Connected DB indicator) */}
          <div className="flex items-center gap-3">
            {!connectedDb && (activeTab === 'chat' || activeTab === 'schema') && (
              <button
                onClick={() => setActiveTab('connections')}
                className="inline-flex items-center gap-1.5 rounded-full border border-indigo-600 bg-white px-5 py-2 text-[13.5px] font-medium text-indigo-600 hover:bg-indigo-50/60 active:bg-indigo-100 transition-all cursor-pointer"
              >
                <Plus size={15} strokeWidth={2.2} />
                <span>Connect Database</span>
              </button>
            )}

            {connectedDb && (activeTab === 'chat' || activeTab === 'schema' || activeTab === 'history') && (
              /* If CONNECTED: Show connected db name with live status (on Chat, Schema, and Query History) */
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

                  <span>{connectedDb.name || connectedDb.database_name || connectedDb.database}</span>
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
                        <p className="text-[13px] font-bold text-slate-900 leading-none">{connectedDb.name || connectedDb.database_name || connectedDb.database}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{connectedDb.host || 'Connected'}</p>
                      </div>
                    </div>

                    <div className="space-y-1 text-[12px] text-slate-600 mb-3">
                      <div className="flex justify-between">
                        <span>Engine:</span>
                        <span className="font-semibold text-slate-800">{connectedDb.type}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Tables:</span>
                        <span className="font-semibold text-slate-800">{connectedDb.tables || 14} tables</span>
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
        <main className={`flex-1 bg-white relative flex flex-col min-w-0 ${activeTab === 'chat' ? 'overflow-hidden p-0' : 'overflow-y-auto p-6 lg:p-8'}`}>

          {/* -------------------------------------------------------- */}
          {/* VIEW A: CHAT (Default view matching user's screenshot)    */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'chat' && (
            <div className="flex-1 flex flex-col h-full w-full overflow-hidden">
              
              {/* Message Feed Area: Full-width container so scrollbar sits at laptop right edge (like ChatGPT) */}
              <div className="flex-1 overflow-y-auto w-full">
                <div className={`mx-auto max-w-[960px] px-4 sm:px-6 lg:px-8 pt-6 pb-6 space-y-6 min-h-full flex flex-col ${chatHistory.length === 0 ? 'justify-center' : 'justify-start'}`}>

                  {/* Empty State when no messages yet: Clean canvas with Purple Lottie Animation */}
                  {chatHistory.length === 0 && (
                    <div className="flex flex-col items-center justify-center text-center px-4 py-8">
                    {/* AskDB Purple Chatbot Lottie Animation */}
                    <div 
                      className="w-[190px] h-[160px] sm:w-[240px] sm:h-[195px] flex items-center justify-center mb-3 mx-auto"
                      aria-label="AskDB AI Assistant animation"
                    >
                      <DotLottieReact
                        src="/animations/askdb-chatbot-purple.json"
                        autoplay={!prefersReducedMotion}
                        loop={!prefersReducedMotion}
                        speed={0.8}
                        className="w-full h-full object-contain pointer-events-none"
                      />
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
                          disabled={isGenerating}
                          onClick={() => {
                            if (isGenerating) return;
                            setInputQuestion('');
                            executeQuestion(suggestion);
                          }}
                          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 shadow-2xs hover:border-purple-300 hover:bg-purple-50/40 hover:text-purple-700 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                    
                    {/* User Question Bubble with Dynamic Profile Picture */}
                    <div className="flex justify-end">
                      <div className="flex items-start gap-2.5 max-w-[70%]">
                        <div className="rounded-2xl bg-[#ede9fe] px-4 py-3 text-[14px] font-medium text-purple-950 shadow-2xs">
                          {item.question}
                        </div>
                        {displayPicture ? (
                          <div className="relative h-8 w-8 shrink-0">
                            <img
                              src={displayPicture}
                              alt={displayName}
                              className="h-8 w-8 rounded-full object-cover border border-purple-200 shadow-2xs"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                                if (e.currentTarget.nextSibling) {
                                  e.currentTarget.nextSibling.style.display = 'flex';
                                }
                              }}
                            />
                            <div
                              style={{ display: 'none' }}
                              className="h-8 w-8 rounded-full bg-indigo-600 text-white font-bold text-[12px] items-center justify-center shadow-2xs"
                            >
                              {userInitials}
                            </div>
                          </div>
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white font-bold text-[12px] shadow-2xs">
                            {userInitials}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* AI Response Block: Swaps between Result Table and SQL Query */}
                    <div className="flex items-start gap-3 max-w-[92%]">
                      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-700 text-white shadow-xs ${item.isLoading ? 'ring-4 ring-purple-100 animate-pulse' : ''}`}>
                        <DbDiscsIcon size={16} />
                      </div>

                      <div className="flex-1 space-y-3">
                        {item.isLoading ? (
                          /* ChatGPT-style Thinking & Generation Wait Animation */
                          <div className="rounded-2xl border border-purple-100/90 bg-gradient-to-r from-purple-50/70 via-slate-50/40 to-purple-50/30 p-4 shadow-2xs space-y-3 transition-all animate-in fade-in duration-300">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-100 text-purple-700 text-[11.5px] font-bold">
                                  <Sparkles size={12} className="text-purple-600 animate-spin" style={{ animationDuration: '3s' }} />
                                  <span>Thinking & generating...</span>
                                </span>
                                <span className="text-[12px] text-slate-400 font-medium hidden sm:inline">
                                  Retrieving schema & validating SQL
                                </span>
                              </div>

                              {/* ChatGPT 3-dot bouncing wave typing indicator */}
                              <div className="flex items-center gap-1 px-1.5 py-0.5">
                                <span className="h-2 w-2 rounded-full bg-purple-600 animate-bounce [animation-delay:-0.3s]"></span>
                                <span className="h-2 w-2 rounded-full bg-purple-600 animate-bounce [animation-delay:-0.15s]"></span>
                                <span className="h-2 w-2 rounded-full bg-purple-600 animate-bounce"></span>
                              </div>
                            </div>

                            {/* Shimmer skeleton lines simulating incoming response */}
                            <div className="space-y-2 pt-1">
                              <div className="h-3.5 bg-gradient-to-r from-purple-200/50 via-slate-200/60 to-purple-200/50 rounded-full w-4/5 animate-pulse"></div>
                              <div className="h-3 bg-gradient-to-r from-purple-100/60 via-slate-100 to-purple-100/60 rounded-full w-3/5 animate-pulse [animation-delay:0.2s]"></div>
                              <div className="h-3 bg-gradient-to-r from-purple-100/40 via-slate-100/60 to-purple-100/40 rounded-full w-2/5 animate-pulse [animation-delay:0.4s]"></div>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Header Row: Title & Action Button */}
                            {getViewMode(item.id) === 'result' ? (
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-[13.5px] font-semibold text-slate-800">
                              Here's the result:
                            </p>

                            {/* Button to replace result with SQL Query */}
                            {item.sql && (
                              <button
                                type="button"
                                onClick={() => toggleViewMode(item.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/90 hover:bg-purple-100 text-purple-700 px-3 py-1.5 text-[12px] font-semibold transition-all shadow-2xs cursor-pointer active:scale-95"
                                title="Replace result view with generated SQL query"
                              >
                                <Code2 size={13} className="text-purple-600" />
                                <span>View SQL Query</span>
                                <span className="rounded bg-purple-200/60 px-1.5 py-0.2 font-mono text-[10.5px] text-purple-800 font-medium">
                                  {item.time || '14ms'}
                                </span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <p className="text-[13.5px] font-semibold text-slate-800">
                                Generated SQL Query:
                              </p>
                              <span className="rounded-full bg-purple-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-purple-700">
                                {item.time || '14ms'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              {/* Copy SQL Button */}
                              <button
                                type="button"
                                onClick={() => handleCopy(item.id, item.sql)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1.5 text-[11.5px] font-semibold transition-all shadow-2xs cursor-pointer active:scale-95"
                                title="Copy SQL"
                              >
                                {copiedId === item.id ? (
                                  <>
                                    <CheckCheck size={12} className="text-emerald-500" />
                                    <span className="text-emerald-600">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={12} />
                                    <span>Copy SQL</span>
                                  </>
                                )}
                              </button>

                              {/* Button to switch back to Result */}
                              <button
                                type="button"
                                onClick={() => toggleViewMode(item.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 px-3 py-1.5 text-[12px] font-semibold transition-all shadow-2xs cursor-pointer active:scale-95"
                                title="Switch back to result"
                              >
                                <Table2 size={13} className="text-purple-600" />
                                <span>View Result</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* CONTENT: Either Result (Table or Text) OR SQL Query (replaces result) */}
                        {getViewMode(item.id) === 'result' ? (
                          (() => {
                            const hasColumns = Array.isArray(item.columns) && item.columns.length > 0;
                            const hasRows = Array.isArray(item.rows) && item.rows.length > 0;
                            const isTable = hasColumns && hasRows;
                            const textContent = item.textResult || item.text_result || item.text || item.response || item.answer || (typeof item.rows === 'string' ? item.rows : null);

                            if (isTable) {
                              const pageSize = 8;
                              const currentPage = getPage(item.id);
                              const totalRows = item.rows.length;
                              const totalPages = Math.ceil(totalRows / pageSize);
                              const startIdx = (currentPage - 1) * pageSize;
                              const endIdx = Math.min(startIdx + pageSize, totalRows);
                              const paginatedRows = item.rows.slice(startIdx, endIdx);

                              return (
                                <div className="space-y-3.5">
                                  {/* AI-Generated Natural Language Explanation */}
                                  {textContent && typeof textContent === 'string' && textContent.trim() && (
                                    <div className="rounded-xl border border-purple-100 bg-[#fbfaff] p-3.5 text-[13px] text-slate-800 leading-relaxed font-sans shadow-2xs">
                                      <div className="whitespace-pre-wrap">{textContent}</div>
                                    </div>
                                  )}

                                  {/* Dynamic Apache ECharts Visualization */}
                                  {item.visualization && item.visualization.enabled && (
                                    <QueryChart
                                      data={{ columns: item.columns, rows: item.rows }}
                                      spec={item.visualization}
                                    />
                                  )}

                                  {/* Tabular SQL Results */}
                                  <div className="space-y-1.5">
                                    <div className="w-full overflow-x-auto rounded-xl border border-slate-200/80 bg-white shadow-2xs transition-all">
                                      <table className="min-w-full text-left text-[13px] border-collapse">
                                      <thead className="border-b border-slate-100 bg-[#f8fafc] text-[12px] font-bold text-slate-700">
                                        <tr>
                                          {item.columns.map((col, idx) => (
                                            <th key={idx} className="px-4 py-3 capitalize whitespace-nowrap border-r border-slate-100 last:border-r-0 select-text">
                                              {col.replace(/_/g, ' ')}
                                            </th>
                                          ))}
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 text-slate-800">
                                        {paginatedRows.map((row, rIdx) => (
                                          <tr key={rIdx} className="hover:bg-slate-50/60 transition-colors">
                                            {row.map((cell, cIdx) => (
                                              <td
                                                key={cIdx}
                                                className="px-4 py-3 font-medium whitespace-nowrap max-w-[320px] truncate border-r border-slate-50 last:border-r-0 select-text"
                                                title={cell !== null && cell !== undefined ? String(cell) : ''}
                                              >
                                                {cell !== null && cell !== undefined ? String(cell) : <span className="text-slate-400 italic">NULL</span>}
                                              </td>
                                            ))}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>

                                    {/* Pagination footer bar */}
                                    {totalRows > pageSize && (
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#f8fafc]/80 px-4 py-2.5 text-[12px] text-slate-500">
                                        <div>
                                          Showing <span className="font-bold text-slate-700">{startIdx + 1}</span> to <span className="font-bold text-slate-700">{endIdx}</span> of <span className="font-bold text-slate-700">{totalRows}</span> results
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            disabled={currentPage <= 1}
                                            onClick={() => setPage(item.id, currentPage - 1)}
                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all active:scale-95"
                                          >
                                            <ChevronLeft size={13} />
                                            <span>Previous</span>
                                          </button>

                                          <div className="flex items-center gap-1">
                                            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                                              <button
                                                key={pageNum}
                                                type="button"
                                                onClick={() => setPage(item.id, pageNum)}
                                                className={`h-7 min-w-[28px] px-2 rounded-lg text-[11.5px] font-bold transition-all cursor-pointer ${
                                                  pageNum === currentPage
                                                    ? 'bg-purple-600 text-white shadow-2xs'
                                                    : 'text-slate-600 hover:bg-slate-200/60'
                                                }`}
                                              >
                                                {pageNum}
                                              </button>
                                            ))}
                                          </div>

                                          <button
                                            type="button"
                                            disabled={currentPage >= totalPages}
                                            onClick={() => setPage(item.id, currentPage + 1)}
                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all active:scale-95"
                                          >
                                            <span>Next</span>
                                            <ChevronRight size={13} />
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                  {item.columns.length > 5 && (
                                    <p className="text-[11px] text-slate-400 px-1">
                                      Scroll horizontally to view all {item.columns.length} columns.
                                    </p>
                                  )}
                                  </div>
                                </div>
                              );
                            } else if (textContent) {
                              /* Clean Text Result View */
                              return (
                                <div className="rounded-xl border border-purple-100 bg-[#fbfaff] p-4 text-[13px] text-slate-800 shadow-2xs leading-relaxed select-text">
                                  <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-purple-100/60">
                                    <span className="font-mono text-[11px] font-bold text-purple-700 flex items-center gap-1.5">
                                      <FileText size={12} className="text-purple-600" />
                                      <span>Response</span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyResultText(item.id, textContent)}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-purple-700 px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
                                      title="Copy Output"
                                    >
                                      {copiedResultId === item.id ? (
                                        <>
                                          <CheckCheck size={11} className="text-emerald-500" />
                                          <span className="text-emerald-600">Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy size={11} />
                                          <span>Copy</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <div className="whitespace-pre-wrap leading-relaxed text-slate-800 font-sans text-[13px]">
                                    {textContent}
                                  </div>
                                </div>
                              );
                            } else {
                              return (
                                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-center text-[12px] text-slate-500">
                                  No records or text response returned.
                                </div>
                              );
                            }
                          })()
                        ) : (
                          /* SQL Query Card that REPLACES the result table */
                          <div className="overflow-hidden rounded-xl border border-purple-200/80 bg-[#fbfaff] shadow-2xs transition-all">
                            <div className="flex items-center justify-between border-b border-purple-100 bg-purple-50/60 px-4 py-2.5">
                              <span className="font-mono text-[11.5px] font-bold text-purple-700 flex items-center gap-1.5">
                                <span className="font-mono text-[11px]">&lt;/&gt;</span>
                                <span>Validated SQL Statement</span>
                                <span className="font-sans text-[10.5px] font-normal text-slate-400">({item.time})</span>
                              </span>
                              <span className="text-[11px] font-medium text-emerald-600 flex items-center gap-1">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                                Syntax verified
                              </span>
                            </div>

                            <div className="flex p-4 font-mono text-[12px] leading-relaxed text-slate-800 overflow-x-auto max-h-[420px] overflow-y-auto">
                              {/* Line numbers */}
                              <div className="select-none pr-4 text-right text-purple-300 font-mono text-[12px] border-r border-purple-100/70 leading-relaxed shrink-0">
                                {item.sql.split('\n').map((_, i) => (
                                  <div key={i}>{i + 1}</div>
                                ))}
                              </div>
                              {/* SQL Statement */}
                              <pre className="pl-4 m-0 overflow-x-auto font-mono text-[12.5px] leading-relaxed text-purple-950 whitespace-pre">
                                <code>{item.sql}</code>
                              </pre>
                            </div>

                            <div className="flex items-center justify-between border-t border-purple-100 bg-purple-50/30 px-4 py-2.5 text-[12px] text-slate-500">
                              <span>Ready to run in PostgreSQL, MySQL, or SQLite</span>
                              <button
                                type="button"
                                onClick={() => toggleViewMode(item.id)}
                                className="text-purple-700 hover:text-purple-900 font-semibold cursor-pointer hover:underline flex items-center gap-1"
                              >
                                <Table2 size={13} />
                                <span>Switch back to result →</span>
                              </button>
                            </div>
                          </div>
                        )}
                        </>
                      )}
                      </div>
                    </div>

                  </div>
                ))}

                  {/* Invisible scroll target anchor */}
                  <div ref={chatEndRef} />
                </div>
              </div>

              {/* Bottom Natural Language Query Input pinned at bottom with centered max-w-[960px] */}
              <div className="w-full shrink-0 bg-white px-4 sm:px-6 lg:px-8 pb-6 pt-2">
                <div className="mx-auto max-w-[960px]">
                  <form 
                    onSubmit={handleSendQuestion}
                    className="relative flex items-center rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_4px_16px_-4px_rgba(15,23,42,0.06)] focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100 transition-all"
                  >
                    <input
                      type="text"
                      disabled={isGenerating}
                      value={inputQuestion}
                      onChange={(e) => setInputQuestion(e.target.value)}
                      placeholder={
                        isGenerating
                          ? 'AskDB is analyzing your question & generating response...'
                          : connectedDb
                            ? `Ask anything about ${connectedDb.name}... (e.g. 'Show total revenue this quarter')`
                            : 'Ask your data in plain English...'
                      }
                      className="w-full bg-transparent px-3 py-2 text-[14px] text-slate-800 placeholder-slate-400 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                    <button
                      type="submit"
                      disabled={isGenerating || !inputQuestion.trim()}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      title={isGenerating ? 'Generating response...' : 'Send question'}
                    >
                      {isGenerating ? (
                        <Loader2 size={15} className="animate-spin text-white" />
                      ) : (
                        <Send size={15} />
                      )}
                    </button>
                  </form>
                </div>
              </div>

            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* VIEW B: CONNECTIONS (Image 1 & Image 2 implementation)   */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'connections' && (
            <div className="w-full max-w-[1400px] mx-auto space-y-7">
              
              {/* Page Title & Subtitle */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2 border-b border-slate-100">
                <div>
                  <h2 className="text-[22px] font-extrabold tracking-tight text-slate-900 leading-none">
                    Your connections
                  </h2>
                  <p className="text-[13px] text-slate-500 mt-1">
                    Manage, inspect, and connect databases to your AskDB workspace.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 border border-purple-100/80 px-3.5 py-1 text-[12.5px] font-semibold text-purple-700">
                    <span className="h-2 w-2 rounded-full bg-purple-600" />
                    <span>{connections.length} {connections.length === 1 ? 'Connection' : 'Connections'}</span>
                  </span>
                </div>
              </div>

              {/* Action Bar matching Image 1: Search on left, Create connection on right */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                
                {/* Search input with comfortable responsive width */}
                <div className="relative w-full sm:max-w-md">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search for an organization or database..."
                    className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-[13.5px] text-slate-800 placeholder-slate-400 shadow-2xs focus:border-indigo-500 focus:outline-none transition-colors"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* + Create connection button */}
                <button
                  onClick={() => {
                    setCreateError('');
                    setShowCreateModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-700 active:bg-purple-800 px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:shadow transition-all cursor-pointer shrink-0"
                >
                  <Plus size={17} strokeWidth={2.4} />
                  <span>Create connection</span>
                </button>
              </div>

              {/* Connections Content: Loading, Empty, or Active Grid */}
              {connectionsLoading && connections.length === 0 ? (
                <div className="py-20 flex flex-col items-center justify-center">
                  <div className="h-8 w-8 animate-spin rounded-full border-3 border-purple-600 border-t-transparent mb-3" />
                  <p className="text-[14px] text-slate-500 font-medium">Loading your database connections...</p>
                </div>
              ) : connections.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center -mt-6 sm:-mt-10 pb-8 mx-auto">
                  <div 
                    className="w-[320px] h-[320px] sm:w-[400px] sm:h-[400px] flex items-center justify-center mx-auto"
                    aria-label="No database connections illustration"
                  >
                    <DotLottieReact
                      src="/animations/Empty Box.lottie"
                      autoplay={!prefersReducedMotion}
                      loop={!prefersReducedMotion}
                      renderConfig={{
                        autoResize: true,
                        devicePixelRatio: typeof window !== 'undefined' ? Math.max(window.devicePixelRatio || 1, 2) : 2
                      }}
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  </div>
                  <h3 className="text-[20px] sm:text-[22px] font-bold text-slate-900 -mt-3 sm:-mt-4 tracking-tight">
                    No connections yet
                  </h3>
                  <p className="text-[14px] text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
                    Connect your first database to start exploring schemas, running queries, and getting insights using AI.
                  </p>
                </div>
              ) : (
                <>
                  {/* Connections Grid: 1 col on mobile, 2 cols on tablet, 3 cols on desktop */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-2">
                    {connections
                      .filter(c => 
                        (c.name || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
                        (c.database || c.database_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                        (c.type || '').toLowerCase().includes(searchQuery.toLowerCase())
                      )
                      .map((conn) => {
                        const isCurrent = connectedDb && (
                          (conn.id && connectedDb.id === conn.id) ||
                          (conn.dbId && connectedDb.dbId === conn.dbId) ||
                          (conn.dbId && String(connectedDb.id).replace(/^conn-/, '') === String(conn.dbId)) ||
                          (conn.id && String(conn.id).replace(/^conn-/, '') === String(connectedDb.dbId)) ||
                          (conn.name && connectedDb.name === conn.name)
                        );
                        return (
                          <div
                            key={conn.id || conn.dbId}
                            onClick={() => handleOpenDetails(conn)}
                            className={`group flex items-center justify-between p-5 rounded-2xl border transition-all cursor-pointer ${
                              isCurrent
                                ? 'border-purple-300 bg-purple-50/70 shadow-sm hover:border-purple-400 ring-2 ring-purple-200/60'
                                : 'border-slate-200/90 bg-white hover:border-indigo-300 hover:shadow-md'
                            }`}
                          >
                            <div className="flex items-center gap-4 min-w-0">
                              {/* Engine Icon */}
                              <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border shadow-2xs group-hover:scale-105 transition-transform ${
                                isCurrent ? 'bg-purple-100/70 border-purple-200' : 'bg-slate-50 border-slate-200/70'
                              }`}>
                                {conn.type === 'PostgreSQL' && (
                                  <img src={postgresLogo} alt="PostgreSQL" className="h-7 w-7 object-contain" />
                                )}
                                {conn.type === 'MySQL' && (
                                  <img src={mysqlLogo} alt="MySQL" className="h-7 w-7 object-contain" />
                                )}
                                {conn.type === 'SQLite' && (
                                  <SQLiteIcon size={26} />
                                )}
                              </div>

                              {/* Info Text */}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h4 className={`text-[15px] font-bold transition-colors truncate ${
                                    isCurrent ? 'text-purple-950 group-hover:text-purple-700' : 'text-slate-900 group-hover:text-indigo-600'
                                  }`}>
                                    {conn.name || conn.database_name || conn.database}
                                  </h4>
                                </div>
                                <p className="text-[12.5px] text-slate-500 mt-0.5 truncate">
                                  {conn.type === 'SQLite' ? (conn.filePath || conn.host || conn.database) : `${conn.type} · ${conn.database || conn.database_name}`}
                                </p>
                              </div>
                            </div>

                            {/* Status Badge */}
                            <div className="shrink-0 ml-3">
                              {isCurrent ? (
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-purple-200 bg-purple-100/90 px-3 py-1 text-[11.5px] font-bold text-purple-700 shadow-2xs">
                                  <span className="h-1.5 w-1.5 rounded-full bg-purple-600 animate-pulse" />
                                  <span>Connected</span>
                                </span>
                              ) : (
                                <span 
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenDetails(conn);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-[11.5px] font-semibold text-slate-600 group-hover:bg-purple-50 group-hover:text-purple-600 transition-colors shadow-2xs"
                                >
                                  <span>Details →</span>
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>

                  {/* Empty Search Result (Only shown when active search yields no matching connections) */}
                  {searchQuery.trim() !== '' && connections.filter(c => (c.name || '').toLowerCase().includes(searchQuery.toLowerCase()) || (c.database || c.database_name || '').toLowerCase().includes(searchQuery.toLowerCase())).length === 0 && (
                    <div className="py-16 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50 mt-4">
                      <Database size={32} className="mx-auto text-slate-400 mb-2.5" />
                      <p className="text-[15px] font-bold text-slate-700">No connections match "{searchQuery}"</p>
                      <p className="text-[13px] text-slate-500 mt-1">Try searching with a different keyword or create a new database connection.</p>
                    </div>
                  )}
                </>
              )}

              {/* ======================================================== */}
              {/* CONNECTION DETAILS MODAL: Shows ONLY user input fields   */}
              {/* ======================================================== */}
              {selectedConnection && (
                <div 
                  className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-2xs p-4 animate-in fade-in duration-150"
                  onClick={() => setSelectedConnection(null)}
                >
                  <div 
                    className="w-full max-w-[560px] rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-150"
                    onClick={(e) => e.stopPropagation()}
                  >
                    
                    {/* Header */}
                    <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 border border-slate-200 shadow-2xs">
                          {selectedConnection.type === 'PostgreSQL' && (
                            <img src={postgresLogo} alt="PostgreSQL" className="h-6 w-6 object-contain" />
                          )}
                          {selectedConnection.type === 'MySQL' && (
                            <img src={mysqlLogo} alt="MySQL" className="h-6 w-6 object-contain" />
                          )}
                          {selectedConnection.type === 'SQLite' && (
                            <SQLiteIcon size={22} />
                          )}
                        </div>
                        <div>
                          <h3 className="text-[17px] font-bold text-slate-900 leading-tight">
                            {selectedConnection.name || selectedConnection.database}
                          </h3>
                          <span className="text-[12px] font-medium text-slate-500">
                            {selectedConnection.type} Database Connection
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => setSelectedConnection(null)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
                        title="Close modal"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    {/* Inputs Provided by User */}
                    {selectedConnection.type === 'SQLite' ? (
                      /* SQLite: Database Name & File Path */
                      <div className="space-y-4 mb-5">
                        <div>
                          <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider block mb-1.5">
                            Database Name
                          </label>
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[13px] font-medium text-slate-800">
                            {selectedConnection.database}
                          </div>
                        </div>

                        <div>
                          <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider block mb-1.5">
                            File Path
                          </label>
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[13px] font-mono text-slate-800 break-all">
                            {selectedConnection.filePath || selectedConnection.host || '/var/data/analytics.sqlite'}
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* PostgreSQL & MySQL: Host, Port, Database, Username, Password */
                      <div className="space-y-3.5 mb-5">
                        <div className="grid grid-cols-3 gap-3">
                          <div className="col-span-2">
                            <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                              Host / Endpoint
                            </label>
                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[13px] font-mono text-slate-800 truncate" title={selectedConnection.host}>
                              {selectedConnection.host || 'localhost'}
                            </div>
                          </div>
                          <div>
                            <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                              Port
                            </label>
                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[13px] font-mono text-slate-800">
                              {selectedConnection.port || (selectedConnection.type === 'PostgreSQL' ? '5432' : '3306')}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                              Database Name
                            </label>
                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[13px] font-medium text-slate-800">
                              {selectedConnection.database}
                            </div>
                          </div>
                          <div>
                            <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider block mb-1">
                              Username / Role
                            </label>
                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[13px] font-medium text-slate-800">
                              {selectedConnection.username || selectedConnection.role || 'postgres'}
                            </div>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider">
                              Password
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowPassword(!showPassword)}
                              className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-purple-700 hover:text-purple-900 transition-colors cursor-pointer"
                            >
                              {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                              <span>{showPassword ? 'Hide' : 'Show'}</span>
                            </button>
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[13px] font-mono text-slate-800">
                            {showPassword ? (selectedConnection.password || 'password123') : '••••••••••••'}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Connection String with Copy */}
                    <div className="mb-6">
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11.5px] font-bold text-slate-600 uppercase tracking-wider">
                          Connection String
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(getConnectionString(selectedConnection, true));
                            setCopiedSnippet(true);
                            setTimeout(() => setCopiedSnippet(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-purple-700 hover:text-purple-900 transition-colors cursor-pointer"
                        >
                          {copiedSnippet ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                          <span>{copiedSnippet ? 'Copied!' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="rounded-xl border border-purple-100 bg-[#fbfaff] p-3">
                        <p className="font-mono text-[11.5px] leading-relaxed text-purple-950 break-all select-all m-0">
                          {getConnectionString(selectedConnection, showPassword)}
                        </p>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-between gap-2.5 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleDeleteConnection(selectedConnection)}
                        className="rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 px-3.5 py-2 text-[13px] font-semibold transition-colors cursor-pointer"
                      >
                        Delete Connection
                      </button>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedConnection(null)}
                          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          Close
                        </button>

                        {connectedDb && (
                          (selectedConnection.id && connectedDb.id === selectedConnection.id) ||
                          (selectedConnection.dbId && connectedDb.dbId === selectedConnection.dbId) ||
                          (selectedConnection.dbId && String(connectedDb.id).replace(/^conn-/, '') === String(selectedConnection.dbId)) ||
                          (selectedConnection.id && String(selectedConnection.id).replace(/^conn-/, '') === String(connectedDb.dbId)) ||
                          connectedDb.name === selectedConnection.dbName ||
                          connectedDb.name === selectedConnection.name
                        ) ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleDisconnect();
                              setSelectedConnection(null);
                            }}
                            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-[13px] font-semibold text-rose-600 hover:bg-rose-100 transition-all cursor-pointer"
                          >
                            Disconnect
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleConnectConnection(selectedConnection)}
                            className="rounded-xl bg-purple-600 hover:bg-purple-700 px-5 py-2 text-[13px] font-semibold text-white shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                          >
                            <Check size={14} />
                            <span>Connect</span>
                          </button>
                        )}
                      </div>
                    </div>

                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* CREATE CONNECTION MODAL (Both String & Manual Entry)     */}
              {/* ======================================================== */}
              {showCreateModal && (
                <div 
                  className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-2xs p-4 animate-in fade-in duration-150"
                  onClick={() => setShowCreateModal(false)}
                >
                  <div 
                    className="w-full max-w-[620px] rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-150"
                    onClick={(e) => e.stopPropagation()}
                  >
                    
                    {/* Modal Title */}
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                      <div>
                        <h3 className="text-[17px] font-extrabold text-slate-900">
                          Create Database Connection
                        </h3>
                        <p className="text-[12.5px] text-slate-500 mt-0.5">
                          Connect PostgreSQL, MySQL, or SQLite via connection string or manual parameters.
                        </p>
                      </div>
                      <button
                        onClick={() => setShowCreateModal(false)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    {/* Tabs: Connection string vs Manual entry */}
                    <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl mb-4">
                      <button
                        type="button"
                        onClick={() => {
                          setCreateMode('string');
                          setCreateError('');
                        }}
                        className={`flex-1 py-1.5 text-[13px] font-bold rounded-lg transition-all cursor-pointer ${
                          createMode === 'string' 
                            ? 'bg-white text-slate-900 shadow-xs' 
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Connection String
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreateMode('manual');
                          setCreateError('');
                        }}
                        className={`flex-1 py-1.5 text-[13px] font-bold rounded-lg transition-all cursor-pointer ${
                          createMode === 'manual' 
                            ? 'bg-white text-slate-900 shadow-xs' 
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Manual Entry
                      </button>
                    </div>

                    {/* Rejection / Validation Error Alert */}
                    {createError && (
                      <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-rose-800 text-[12.5px] flex items-start gap-2.5">
                        <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold text-rose-900">Connection Rejected</p>
                          <p className="mt-0.5 text-rose-700 leading-snug">{createError}</p>
                        </div>
                      </div>
                    )}

                    <form onSubmit={handleCreateSubmit}>
                      
                      {/* TAB 1: Connection string */}
                      {createMode === 'string' && (
                        <div className="space-y-3 mb-5">
                          <div>
                            <label className="text-[12.5px] font-semibold text-slate-700 block mb-1.5">
                              Connection Name
                            </label>
                            <input
                              type="text"
                              value={connectionName}
                              onChange={(e) => setConnectionName(e.target.value)}
                              placeholder="e.g. Production Analytics"
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[12.5px] text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none transition-colors"
                            />
                          </div>

                          <div>
                            <label className="text-[12.5px] font-semibold text-slate-700 block mb-1.5">
                              URI Connection String
                            </label>
                            <textarea
                              rows={3}
                              value={createUri}
                              onChange={(e) => {
                                setCreateUri(e.target.value);
                                if (createError) setCreateError('');
                              }}
                              placeholder="postgresql://user:password@host:5432/dbname?sslmode=require"
                              className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] p-3 font-mono text-[12.5px] text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none transition-colors"
                            />
                          </div>

                          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-[12px] text-slate-600 space-y-1">
                            <p className="font-semibold text-slate-800">Supported URI formats:</p>
                            <p className="font-mono text-[11px] text-indigo-700">postgresql://user:password@host:5432/dbname</p>
                            <p className="font-mono text-[11px] text-indigo-700">mysql://user:password@host:3306/dbname</p>
                            <p className="font-mono text-[11px] text-indigo-700">sqlite:///path/to/database.db</p>
                          </div>
                        </div>
                      )}

                      {/* TAB 2: Manual entry */}
                      {createMode === 'manual' && (
                        <div className="space-y-3 mb-5">
                          <div>
                            <label className="text-[12.5px] font-semibold text-slate-700 block mb-1.5">
                              Connection Name
                            </label>
                            <input
                              type="text"
                              value={connectionName}
                              onChange={(e) => setConnectionName(e.target.value)}
                              placeholder="e.g. Production Analytics"
                              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[12.5px] text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none transition-colors"
                            />
                          </div>

                          {/* Engine Selector */}
                          <div>
                            <label className="text-[12.5px] font-semibold text-slate-700 block mb-1.5">
                              Database Engine
                            </label>
                            <select
                              value={createManual.engine}
                              onChange={(e) => {
                                const selected = e.target.value;
                                setCreateManual({
                                  ...createManual,
                                  engine: selected,
                                  port: selected === 'postgresql' ? '5432' : selected === 'mysql' ? '3306' : 'File'
                                });
                                setCreateError('');
                              }}
                              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] text-slate-800 focus:border-indigo-500 focus:outline-none cursor-pointer"
                            >
                              <option value="postgresql">PostgreSQL</option>
                              <option value="mysql">MySQL</option>
                              <option value="sqlite">SQLite</option>
                            </select>
                          </div>

                          {/* IF SQLITE: ONLY Database name and File path! */}
                          {createManual.engine === 'sqlite' ? (
                            <div className="space-y-3">
                              <div>
                                <label className="text-[12px] font-semibold text-slate-700 block mb-1">
                                  Database Name
                                </label>
                                <input
                                  type="text"
                                  value={createManual.database}
                                  onChange={(e) => setCreateManual({ ...createManual, database: e.target.value })}
                                  placeholder="e.g. analytics.sqlite"
                                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[12.5px] focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-[12px] font-semibold text-slate-700 block mb-1">
                                  File Path
                                </label>
                                <input
                                  type="text"
                                  value={createManual.filePath}
                                  onChange={(e) => setCreateManual({ ...createManual, filePath: e.target.value })}
                                  placeholder="e.g. /var/data/analytics.sqlite or ./database.sqlite"
                                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-[12.5px] font-mono focus:border-indigo-500 focus:outline-none"
                                />
                                <span className="text-[11px] text-slate-400 mt-1 block">
                                  Path to your SQLite database file on disk.
                                </span>
                              </div>
                            </div>
                          ) : (
                            /* IF POSTGRESQL OR MYSQL: Show Host, Port, Database, User, Password */
                            <>
                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="text-[12px] font-semibold text-slate-700 block mb-1">Host / Endpoint</label>
                                  <input
                                    type="text"
                                    value={createManual.host}
                                    onChange={(e) => setCreateManual({ ...createManual, host: e.target.value })}
                                    placeholder="localhost or cloud url"
                                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-[12.5px] focus:border-indigo-500 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="text-[12px] font-semibold text-slate-700 block mb-1">Port</label>
                                  <input
                                    type="text"
                                    value={createManual.port}
                                    onChange={(e) => setCreateManual({ ...createManual, port: e.target.value })}
                                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-[12.5px] focus:border-indigo-500 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="text-[12px] font-semibold text-slate-700 block mb-1">Database Name</label>
                                  <input
                                    type="text"
                                    value={createManual.database}
                                    onChange={(e) => setCreateManual({ ...createManual, database: e.target.value })}
                                    placeholder="e.g. production_db"
                                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-[12.5px] focus:border-indigo-500 focus:outline-none"
                                  />
                                </div>
                                <div>
                                  <label className="text-[12px] font-semibold text-slate-700 block mb-1">Username / Role</label>
                                  <input
                                    type="text"
                                    value={createManual.username}
                                    onChange={(e) => setCreateManual({ ...createManual, username: e.target.value })}
                                    placeholder="e.g. postgres"
                                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-[12.5px] focus:border-indigo-500 focus:outline-none"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="text-[12px] font-semibold text-slate-700 block mb-1">Password</label>
                                <input
                                  type="password"
                                  value={createManual.password}
                                  onChange={(e) => setCreateManual({ ...createManual, password: e.target.value })}
                                  placeholder="••••••••••••"
                                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-[12.5px] focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      {/* Modal Footer */}
                      <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setShowCreateModal(false)}
                          className="rounded-xl border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          Close
                        </button>
                        <button
                          type="submit"
                          disabled={createLoading}
                          className={`rounded-xl bg-purple-600 hover:bg-purple-700 text-white px-5 py-2 text-[13px] font-semibold shadow-xs transition-all flex items-center gap-1.5 ${
                            createLoading ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                          }`}
                        >
                          {createLoading ? (
                            <>
                              <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                              <span>Testing & Connecting...</span>
                            </>
                          ) : (
                            <>
                              <Check size={14} />
                              <span>Connect & Save</span>
                            </>
                          )}
                        </button>
                      </div>

                    </form>

                  </div>
                </div>
              )}

            </div>
          )}

          {/* -------------------------------------------------------- */}
          {/* VIEW C: SCHEMA EXPLORER (VISUALIZER & ER DIAGRAM)        */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'schema' && (
            <SchemaVisualizer 
              connectedDb={connectedDb}
              activeUser={activeUser}
              onConnectDatabase={() => setActiveTab('connections')}
            />
          )}

          {/* -------------------------------------------------------- */}
          {/* VIEW D: QUERY HISTORY                                    */}
          {/* -------------------------------------------------------- */}
          {activeTab === 'history' && (() => {
            const filteredHistory = historyList.filter(item =>
              item.prompt.toLowerCase().includes(historySearchQuery.toLowerCase()) ||
              item.sql.toLowerCase().includes(historySearchQuery.toLowerCase())
            );
            const totalHistoryPages = Math.ceil(filteredHistory.length / historyPageSize) || 1;
            const currentHistoryPage = Math.min(historyPage, totalHistoryPages);
            const startIdx = (currentHistoryPage - 1) * historyPageSize;
            const endIdx = Math.min(startIdx + historyPageSize, filteredHistory.length);
            const paginatedHistory = filteredHistory.slice(startIdx, endIdx);

            return (
              <div className="w-full max-w-[1400px] mx-auto space-y-7">
                
                {/* Page Title & Subtitle matching connect db */}
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2 border-b border-slate-100">
                  <div>
                    <h2 className="text-[22px] font-extrabold tracking-tight text-slate-900 leading-none">
                      Query History
                    </h2>
                    <p className="text-[13px] text-slate-500 mt-1">
                      Audit log of all translated queries. Click any query to view its results.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 border border-purple-100/80 px-3.5 py-1 text-[12.5px] font-semibold text-purple-700">
                      <span className="h-2 w-2 rounded-full bg-purple-600" />
                      <span>{filteredHistory.length} {filteredHistory.length === 1 ? 'Query' : 'Queries'}</span>
                    </span>
                  </div>
                </div>

                {/* Action Bar matching connect db: Search on left, Per-page size selector on right */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                  
                  {/* Search input with comfortable responsive width matching connect db */}
                  <div className="relative w-full sm:max-w-md">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={historySearchQuery}
                      onChange={(e) => {
                        setHistorySearchQuery(e.target.value);
                        setHistoryPage(1);
                      }}
                      placeholder="Search query history..."
                      className="w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-[13.5px] text-slate-800 placeholder-slate-400 shadow-2xs focus:border-indigo-500 focus:outline-none transition-colors"
                    />
                    {historySearchQuery && (
                      <button
                        onClick={() => {
                          setHistorySearchQuery('');
                          setHistoryPage(1);
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                        title="Clear filter"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Per-page selector on the right */}
                  <div className="flex items-center gap-2 text-[12.5px] text-slate-500 shrink-0">
                    <span>Show</span>
                    <select
                      value={historyPageSize}
                      onChange={(e) => {
                        setHistoryPageSize(Number(e.target.value));
                        setHistoryPage(1);
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold text-slate-700 shadow-2xs focus:border-indigo-500 focus:outline-none cursor-pointer"
                    >
                      <option value={3}>3 / page</option>
                      <option value={4}>4 / page</option>
                      <option value={6}>6 / page</option>
                      <option value={10}>10 / page</option>
                    </select>
                  </div>
                </div>

                {/* Query History Items List */}
                <div className="space-y-3.5">
                  {historyLoading ? (
                    <div className="flex flex-col items-center justify-center p-16 text-center">
                      <div className="h-8 w-8 animate-spin rounded-full border-2 border-purple-600 border-t-transparent" />
                      <p className="mt-4 text-[13.5px] font-semibold text-slate-600">Loading query history...</p>
                    </div>
                  ) : historyList.length === 0 ? (
                    <div className="flex flex-col items-center justify-center text-center py-10 sm:py-16 mx-auto">
                      <div 
                        className="w-[360px] h-[256px] sm:w-[460px] sm:h-[328px] flex items-center justify-center mx-auto"
                        aria-label="No query history illustration"
                      >
                        <DotLottieReact
                          src="/animations/404 error not found.lottie"
                          autoplay={!prefersReducedMotion}
                          loop={!prefersReducedMotion}
                          renderConfig={{
                            autoResize: true,
                            devicePixelRatio: typeof window !== 'undefined' ? Math.max(window.devicePixelRatio || 1, 2) : 2
                          }}
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      </div>
                      <h3 className="text-[20px] sm:text-[22px] font-bold text-slate-900 mt-2 sm:mt-3 tracking-tight">
                        No query history yet
                      </h3>
                      <p className="mt-2 text-[14px] text-slate-500 max-w-md mx-auto leading-relaxed">
                        Run queries in chat to see your audit log of translated SQL queries here.
                      </p>
                    </div>
                  ) : paginatedHistory.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 p-12 text-center bg-slate-50/40">
                      <p className="text-[14px] font-semibold text-slate-600">No queries found matching "{historySearchQuery}"</p>
                      <button
                        onClick={() => setHistorySearchQuery('')}
                        className="mt-2 text-[13px] font-bold text-purple-600 hover:underline cursor-pointer"
                      >
                        Clear search filter
                      </button>
                    </div>
                  ) : (
                    paginatedHistory.map((item) => {
                      const isExpanded = !!expandedHistoryIds[item.id];
                      const isFailed = item.status === 'Failed' || item.execution_status === 'failed' || !!item.error_message || !!item.errorMessage;

                      return (
                        <div
                          key={item.id}
                          onClick={() => toggleHistoryItem(item.id)}
                          className={`rounded-2xl border transition-all cursor-pointer ${
                            isExpanded
                              ? 'border-purple-300 bg-white shadow-md ring-2 ring-purple-100/90 p-5'
                              : 'border-slate-200/90 bg-white p-4 hover:border-purple-200 hover:bg-slate-50/40 hover:shadow-2xs'
                          }`}
                        >
                          {/* Query Prompt & Status Header */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                                isExpanded ? 'bg-purple-600 text-white shadow-2xs' : 'bg-purple-100 text-purple-700'
                              }`}>
                                <DbDiscsIcon size={13} />
                              </span>
                              <div>
                                <h4 className="text-[14px] font-bold text-slate-900 leading-snug">
                                  "{item.prompt}"
                                </h4>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className={`text-[11.5px] font-semibold px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1.5 select-none ${
                                isExpanded
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-slate-100 text-slate-600 group-hover:bg-purple-50 group-hover:text-purple-700'
                              }`}>
                                <Table2 size={13} />
                                <span>{isExpanded ? 'Hide Result' : 'Preview Result'}</span>
                                <ChevronDown
                                  size={13}
                                  className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                                />
                              </span>
                            </div>
                          </div>

                          {/* SQL Code Block */}
                          <div className="mt-3 relative" onClick={(e) => e.stopPropagation()}>
                            {(() => {
                              const sqlLines = (item.sql || '').trim().split('\n');
                              const isLongQuery = sqlLines.length > 5 || (item.sql || '').length > 220;
                              const isSqlExpanded = !!expandedSqlIds[item.id];

                              return (
                                <>
                                  <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-purple-100/60">
                                    <span className="font-mono text-[10.5px] font-bold text-purple-700 flex items-center gap-1.5">
                                      <span>&lt;/&gt;</span>
                                      <span>SQL Query</span>
                                      <span className="text-[10px] font-normal text-purple-400">
                                        ({sqlLines.length} {sqlLines.length === 1 ? 'line' : 'lines'})
                                      </span>
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      {isLongQuery && (
                                        <button
                                          type="button"
                                          onClick={() => toggleExpandSql(item.id)}
                                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-700 hover:text-purple-900 px-2 py-0.5 rounded border border-purple-200 bg-purple-50/70 hover:bg-purple-100/90 transition-colors cursor-pointer shadow-2xs"
                                          title={isSqlExpanded ? 'Collapse query height' : 'Expand full query'}
                                        >
                                          <span>{isSqlExpanded ? 'Collapse' : 'Expand'}</span>
                                          <ChevronDown
                                            size={11}
                                            className={`transition-transform duration-200 ${isSqlExpanded ? 'rotate-180' : ''}`}
                                          />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(item.id, item.sql)}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-purple-700 px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
                                        title="Copy SQL"
                                      >
                                        {copiedId === item.id ? (
                                          <>
                                            <CheckCheck size={11} className="text-emerald-500" />
                                            <span className="text-emerald-600">Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={11} />
                                            <span>Copy</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                  <pre
                                    className={`font-mono text-[11.5px] bg-[#fbfaff] text-purple-950 p-2.5 rounded-xl border border-purple-100/70 overflow-x-auto m-0 leading-relaxed whitespace-pre-wrap transition-all select-text ${
                                      isSqlExpanded ? 'max-h-[600px] overflow-y-auto' : 'max-h-[160px] overflow-y-auto'
                                    }`}
                                  >
                                    <code>{item.sql}</code>
                                  </pre>
                                </>
                              );
                            })()}
                          </div>

                          {/* REVEALED ON CLICK: Query Result (Table, Text, or Error) */}
                          {isExpanded && (() => {
                            const hasColumns = Array.isArray(item.columns) && item.columns.length > 0;
                            const hasRows = Array.isArray(item.rows) && item.rows.length > 0;
                            const isTable = hasColumns && hasRows;
                            const rawText = item.textResult || item.text_result || item.text || item.response || item.answer || (typeof item.rows === 'string' ? item.rows : null) || (typeof item.result_preview === 'string' ? item.result_preview : null);
                            const textOutput = rawText || (!isTable ? formatResultAsText(item) : null);
                            const isText = !isTable && Boolean(textOutput && String(textOutput).trim() && textOutput !== 'No textual result available for this query execution.');

                            return (
                              <div className="mt-4 pt-3 border-t border-slate-100 animate-fadeIn" onClick={(e) => e.stopPropagation()}>
                                <div className="flex flex-wrap items-center justify-between gap-2.5 mb-2.5">
                                  <div className="flex items-center gap-2">
                                    {isText ? (
                                      <FileText size={14} className="text-purple-600" />
                                    ) : (
                                      <Table2 size={14} className="text-purple-600" />
                                    )}
                                    <span className="text-[12.5px] font-bold text-slate-800">
                                      {isText ? 'Query Text Result' : 'Query Result Table'}
                                    </span>
                                    
                                    {isFailed ? (
                                      <span className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold bg-rose-100 text-rose-700">
                                        Failed
                                      </span>
                                    ) : isTable ? (
                                      <span className="rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold bg-purple-100 text-purple-700 flex items-center gap-1.5">
                                        <span>{item.columns.length} {item.columns.length === 1 ? 'col' : 'cols'}</span>
                                        <span>•</span>
                                        <span>{item.rows.length} {item.rows.length === 1 ? 'row' : 'rows'}</span>
                                      </span>
                                    ) : isText ? (
                                      <span className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold bg-purple-100 text-purple-700">
                                        Text Result
                                      </span>
                                    ) : null}
                                  </div>

                                  <div className="flex items-center gap-3">
                                    {isText && (
                                      <button
                                        type="button"
                                        onClick={() => handleCopyResultText(item.id, textOutput)}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-purple-700 px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
                                        title="Copy Output"
                                      >
                                        {copiedResultId === item.id ? (
                                          <>
                                            <CheckCheck size={11} className="text-emerald-500" />
                                            <span className="text-emerald-600">Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={11} />
                                            <span>Copy Output</span>
                                          </>
                                        )}
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInputQuestion(item.prompt);
                                        setActiveTab('chat');
                                      }}
                                      className="text-[11.5px] font-bold text-purple-700 hover:text-purple-900 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                                      title="Run this prompt in Chat"
                                    >
                                      <span>Run in Chat</span>
                                      <ChevronRight size={12} />
                                    </button>
                                  </div>
                                </div>

                                {/* Result Display: Error, Table, or Text */}
                                {isFailed ? (
                                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-[12.5px] text-rose-800">
                                    <div className="flex items-center gap-2 font-bold text-rose-900 mb-1">
                                      <AlertCircle size={14} className="text-rose-600" />
                                      <span>Query Execution Error</span>
                                    </div>
                                    <p className="font-mono text-[11.5px] text-rose-700">
                                      {item.errorMessage || item.error_message || 'The database failed to execute this query.'}
                                    </p>
                                  </div>
                                ) : isTable ? (
                                  /* Table View with robust horizontal scrolling for large number of columns */
                                  <div className="space-y-1.5">
                                    <div className="w-full overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-slate-200/90 bg-white shadow-2xs">
                                      <table className="min-w-full text-left text-[12.5px] border-collapse">
                                        <thead className="sticky top-0 z-10 border-b border-slate-200 bg-[#f8fafc] text-[11px] font-bold uppercase tracking-wider text-slate-700 shadow-2xs">
                                          <tr>
                                            <th className="px-3 py-2.5 w-10 text-center text-slate-400 font-mono text-[10px] bg-[#f8fafc] border-r border-slate-100 sticky left-0 z-20">#</th>
                                            {item.columns.map((col, cIdx) => (
                                              <th
                                                key={cIdx}
                                                className="px-4 py-2.5 font-bold uppercase tracking-wider whitespace-nowrap border-r border-slate-100 last:border-r-0 select-text"
                                                title={col}
                                              >
                                                {col.replace(/_/g, ' ')}
                                              </th>
                                            ))}
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 text-slate-800">
                                          {item.rows.map((row, rIdx) => (
                                            <tr key={rIdx} className="hover:bg-purple-50/40 transition-colors">
                                              <td className="px-3 py-2 text-center text-slate-400 font-mono text-[10px] bg-slate-50/60 border-r border-slate-100 sticky left-0 z-10">
                                                {rIdx + 1}
                                              </td>
                                              {row.map((cell, cIdx) => {
                                                const isNull = cell === null || cell === undefined || cell === '';
                                                const isBool = typeof cell === 'boolean';
                                                const isObj = cell !== null && typeof cell === 'object';
                                                const displayValue = isObj ? JSON.stringify(cell) : String(cell);
                                                
                                                return (
                                                  <td
                                                    key={cIdx}
                                                    className="px-4 py-2.5 font-medium whitespace-nowrap max-w-[340px] truncate border-r border-slate-50 last:border-r-0 select-text"
                                                    title={isNull ? 'NULL' : displayValue}
                                                  >
                                                    {isNull ? (
                                                      <span className="text-slate-400 italic font-mono text-[11px]">NULL</span>
                                                    ) : isBool ? (
                                                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${cell ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                                                        {String(cell)}
                                                      </span>
                                                    ) : (
                                                      displayValue
                                                    )}
                                                  </td>
                                                );
                                              })}
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                    {item.columns.length > 5 && (
                                      <p className="text-[11px] text-slate-400 px-1">
                                        Scroll horizontally to view all {item.columns.length} columns.
                                      </p>
                                    )}
                                  </div>
                                ) : isText ? (
                                  /* Text Result View */
                                  <div className="relative group">
                                    <pre className="font-mono text-[11.5px] bg-[#fbfaff] text-slate-800 p-3.5 rounded-xl border border-purple-100/80 max-h-[380px] overflow-y-auto overflow-x-auto whitespace-pre-wrap leading-relaxed shadow-2xs select-text">
                                      <code>{textOutput}</code>
                                    </pre>
                                  </div>
                                ) : (
                                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-center text-[12px] text-slate-500">
                                    No preview records available for this query execution.
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pagination Controls */}
                {filteredHistory.length > historyPageSize && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-4 px-1 text-[12.5px] text-slate-500">
                    <div>
                      Showing <span className="font-bold text-slate-700">{startIdx + 1}</span> to <span className="font-bold text-slate-700">{endIdx}</span> of <span className="font-bold text-slate-700">{filteredHistory.length}</span> queries
                    </div>
                    
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={currentHistoryPage <= 1}
                        onClick={() => setHistoryPage(p => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all active:scale-95"
                      >
                        <ChevronLeft size={13} />
                        <span>Previous</span>
                      </button>

                      <div className="flex items-center gap-1">
                        {Array.from({ length: totalHistoryPages }, (_, i) => i + 1).map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setHistoryPage(pageNum)}
                            className={`h-8 min-w-[32px] px-2 rounded-lg text-[12px] font-bold transition-all cursor-pointer ${
                              pageNum === currentHistoryPage
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {pageNum}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={currentHistoryPage >= totalHistoryPages}
                        onClick={() => setHistoryPage(p => Math.min(totalHistoryPages, p + 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all active:scale-95"
                      >
                        <span>Next</span>
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                )}

              </div>
            );
          })()}

        </main>

      </div>

    </div>
  );
}
