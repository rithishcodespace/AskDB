import { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  Check,
  User,
  Database,
  Loader2,
  GitFork,
} from 'lucide-react';
import postgresLogo from '../assets/postgres-exact-tight.png';
import mysqlLogo from '../assets/mysql-exact-tight.png';

export const AskDBIcon = ({ size = 26 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'block', flexShrink: 0 }}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="askdbGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ec4899" />
        <stop offset="50%" stopColor="#a855f7" />
        <stop offset="100%" stopColor="#6366f1" />
      </linearGradient>
    </defs>
    <path
      d="M23 8.8 A 11.5 11.5 0 1 0 23 19.2 L 18 19.2 A 6.5 6.5 0 1 1 18 8.8 Z"
      fill="url(#askdbGrad)"
    />
    <circle cx="14" cy="14" r="3.2" fill="url(#askdbGrad)" />
  </svg>
);

const ChatIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const ConnectionsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9.5" y="3" width="5" height="4" rx="1" />
    <rect x="3.5" y="17" width="5" height="4" rx="1" />
    <rect x="15.5" y="17" width="5" height="4" rx="1" />
    <path d="M12 7v5" />
    <path d="M6 17v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3" />
  </svg>
);

const SchemaIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18" />
    <path d="M9 12h12" />
  </svg>
);

const HistoryIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l4 2" />
  </svg>
);

const DatabaseCylinderIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5" />
    <path d="M4 11v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V11" />
  </svg>
);

const PostgresIcon = ({ size = 18 }) => (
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

const MySQLIcon = ({ size = 18 }) => (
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

const SQLiteIcon = ({ size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="#7c3aed"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V5.5" />
    <path d="M4 11v5.5c0 1.66 3.58 3 8 3s8-1.34 8-3V11" />
  </svg>
);

const SAMPLE_SQL = `SELECT d.department_name, AVG(e.salary) AS average_salary
FROM employees e
JOIN departments d ON e.department_id = d.id
GROUP BY d.department_name
ORDER BY average_salary DESC LIMIT 3;`;

const SQL_KEYWORDS = new Set([
  'SELECT', 'AVG', 'AS', 'FROM', 'JOIN', 'ON', 'GROUP', 'BY', 'ORDER', 'DESC', 'LIMIT',
]);

function renderHighlightedSql(text) {
  return text.split('\n').map((line, lineIdx) => {
    const tokens = line.split(/(\s+|[(),.;=])/g);
    return (
      <div key={lineIdx} className="leading-[1.48] whitespace-pre">
        {tokens.map((tok, tokIdx) => {
          if (!tok) return null;
          if (SQL_KEYWORDS.has(tok)) {
            const isFn = tok === 'AVG';
            return (
              <span
                key={tokIdx}
                className={isFn ? 'font-semibold text-indigo-600' : 'font-semibold text-purple-700'}
              >
                {tok}
              </span>
            );
          }
          if (/^\d+$/.test(tok)) {
            return (
              <span key={tokIdx} className="font-semibold text-amber-600">
                {tok}
              </span>
            );
          }
          if (/^[(),.;=]$/.test(tok)) {
            return (
              <span key={tokIdx} className="text-slate-400">
                {tok}
              </span>
            );
          }
          return (
            <span key={tokIdx} className="text-slate-800">
              {tok}
            </span>
          );
        })}
      </div>
    );
  });
}

const SAMPLE_RESULTS = [
  { department: 'Engineering', formatted: '128,450' },
  { department: 'Product', formatted: '118,200' },
  { department: 'Sales', formatted: '105,760' },
];

const AREA_SERIES = [
  { month: 'Jan', value: 116200, label: '$116,200' },
  { month: 'Feb', value: 118400, label: '$118,400' },
  { month: 'Mar', value: 117900, label: '$117,900' },
  { month: 'Apr', value: 122600, label: '$122,600' },
  { month: 'May', value: 125300, label: '$125,300' },
  { month: 'Jun', value: 128450, label: '$128,450' },
];

function SalaryAreaChart() {
  const [hoveredIdx, setHoveredIdx] = useState(5);

  const width = 420;
  const height = 148;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minVal = 112000;
  const maxVal = 132000;

  const points = AREA_SERIES.map((item, idx) => {
    const x = padLeft + (idx / (AREA_SERIES.length - 1)) * plotW;
    const y = padTop + (1 - (item.value - minVal) / (maxVal - minVal)) * plotH;
    return { ...item, x, y };
  });

  // Smooth cubic bezier path
  const linePath = points.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x} ${pt.y}`;
    const prev = points[idx - 1];
    const cx = (prev.x + pt.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const areaPath = `${linePath} L ${points[points.length - 1].x} ${padTop + plotH} L ${points[0].x} ${padTop + plotH} Z`;

  const yTicks = [
    { val: 130000, text: '$130k' },
    { val: 122000, text: '$122k' },
    { val: 114000, text: '$114k' },
  ];

  const activePoint = points[hoveredIdx] ?? points[points.length - 1];

  return (
    <div className="rounded-xl border border-slate-100 bg-white p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)] animate-hero-fade-up">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12px] font-semibold text-slate-900">
          Engineering Avg Salary Trend
        </span>
        <span className="text-[10.5px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full">
          {activePoint.month}: {activePoint.label}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible select-none"
        role="img"
        aria-label="Engineering average salary trend from January to June"
      >
        <defs>
          <linearGradient id="askdbAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal Grid Lines & Y-Axis Labels */}
        {yTicks.map((tick) => {
          const y = padTop + (1 - (tick.val - minVal) / (maxVal - minVal)) * plotH;
          return (
            <g key={tick.text}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#f1f5f9"
                strokeWidth="1"
              />
              <text
                x={padLeft - 7}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[9.5px] font-mono"
              >
                {tick.text}
              </text>
            </g>
          );
        })}

        {/* Baseline X-axis */}
        <line
          x1={padLeft}
          y1={padTop + plotH}
          x2={width - padRight}
          y2={padTop + plotH}
          stroke="#e2e8f0"
          strokeWidth="1"
        />

        {/* Area Fill */}
        <path d={areaPath} fill="url(#askdbAreaGrad)" />

        {/* Trend Line */}
        <path
          d={linePath}
          fill="none"
          stroke="#7c3aed"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Vertical guide for active point */}
        <line
          x1={activePoint.x}
          y1={activePoint.y}
          x2={activePoint.x}
          y2={padTop + plotH}
          stroke="#c4b5fd"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Data Points & X-Axis Labels */}
        {points.map((pt, idx) => {
          const isActive = idx === hoveredIdx;
          return (
            <g
              key={pt.month}
              className="cursor-pointer"
              onMouseEnter={() => setHoveredIdx(idx)}
            >
              <text
                x={pt.x}
                y={height - 5}
                textAnchor="middle"
                className={`text-[9.5px] font-medium ${
                  isActive ? 'fill-purple-700 font-semibold' : 'fill-slate-400'
                }`}
              >
                {pt.month}
              </text>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isActive ? 4.5 : 3}
                fill={isActive ? '#7c3aed' : '#ffffff'}
                stroke="#7c3aed"
                strokeWidth="2"
              />
              <circle cx={pt.x} cy={pt.y} r="12" fill="transparent" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function HeroPreview() {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [activeTab, setActiveTab] = useState('Chat');

  // Choreographed 6-step sequence inside fixed-size dashboard:
  // 1: User question
  // 2: Schema identification
  // 3: SQL typing animation
  // 4: AST validation success
  // 5: Result table
  // 6: Chart visualization
  const [step, setStep] = useState(() => (prefersReducedMotion ? 5 : 1));
  const [typedLength, setTypedLength] = useState(() =>
    prefersReducedMotion ? SAMPLE_SQL.length : 0
  );
  const timerRef = useRef(null);

  useEffect(() => {
    if (prefersReducedMotion) return;

    if (step === 1) {
      timerRef.current = setTimeout(() => setStep(2), 850);
    } else if (step === 2) {
      timerRef.current = setTimeout(() => {
        setTypedLength(0);
        setStep(3);
      }, 1050);
    } else if (step === 3) {
      if (typedLength < SAMPLE_SQL.length) {
        timerRef.current = setTimeout(() => {
          setTypedLength((prev) => Math.min(prev + 4, SAMPLE_SQL.length));
        }, 20);
      } else {
        timerRef.current = setTimeout(() => setStep(4), 320);
      }
    } else if (step === 4) {
      timerRef.current = setTimeout(() => setStep(5), 900);
    } else if (step === 5) {
      timerRef.current = setTimeout(() => setStep(6), 2400);
    } else if (step === 6) {
      timerRef.current = setTimeout(() => {
        setTypedLength(0);
        setStep(1);
      }, 3000);
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [prefersReducedMotion, step, typedLength]);

  const displayedSql = step >= 3 ? SAMPLE_SQL.slice(0, typedLength) : '';

  return (
    <div className="relative flex justify-center lg:justify-end items-center w-full animate-hero-preview">
      <div className="relative w-full max-w-[680px] lg:max-w-none pl-0 lg:pl-3">
        {/* Main App Card - Fixed dimensions per breakpoint prevent layout shift across steps */}
        <div className="grid grid-cols-[172px_1fr] xl:grid-cols-[182px_1fr] h-[490px] xl:h-[528px] w-full rounded-[22px] border border-slate-100 bg-white shadow-[0_25px_60px_-15px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.03)] max-md:grid-cols-1 max-md:h-[410px] overflow-hidden">
          {/* Mockup Sidebar (matching original screenshot) */}
          <aside
            aria-label="Workspace preview navigation"
            className="bg-white border-r border-slate-100 p-5 flex flex-col rounded-l-[22px] max-md:hidden"
          >
            <div className="flex items-center gap-2 text-[18px] font-extrabold tracking-[-0.025em] text-slate-900 mb-5 pl-1">
              <AskDBIcon size={22} />
              <span>AskDB</span>
            </div>
            <nav className="flex flex-col gap-1.5">
              <button
                type="button"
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
                type="button"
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
                type="button"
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
                type="button"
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

          {/* Mockup Content Area - Fixed height, internal transitions only */}
          <div className="bg-white p-6 pb-[62px] flex flex-col rounded-r-[22px] max-md:p-5 min-w-0 h-full overflow-hidden">
            <header className="flex justify-between items-start mb-3.5 shrink-0">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-[17px] font-bold tracking-[-0.02em] text-slate-900 m-0">
                  Ask your data
                </h2>
                <p className="text-[11.5px] font-normal text-slate-500 m-0">
                  Get insights from your database using natural language
                </p>
              </div>
              <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11.5px] font-medium text-slate-800 select-none shadow-[0_1px_2px_rgba(0,0,0,0.03)] shrink-0">
                <span className="h-[7px] w-[7px] rounded-full bg-emerald-500 animate-db-pulse" />
                <span>company_db</span>
                <ChevronDown size={12} className="text-slate-500" />
              </div>
            </header>

            {/* Fixed-height Chat & Results Canvas */}
            <div className="flex-1 flex flex-col gap-2.5 min-h-0 overflow-hidden">
              {/* Step 1: User Prompt */}
              <div className="flex items-start justify-end gap-2.5 shrink-0 animate-hero-fade-up">
                <div className="rounded-[14px_14px_3px_14px] bg-[#f1edff] px-[14px] py-2 text-[12px] font-medium leading-[1.45] text-indigo-950 text-left max-w-[270px]">
                  Which department has the highest<br />average salary?
                </div>
                <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-purple-200 bg-white">
                  <User size={14} color="#7c3aed" />
                </div>
              </div>

              {/* Assistant Response Area */}
              <div
                className={`flex items-start gap-2.5 flex-1 min-h-0 transition-opacity duration-300 ${
                  step >= 2 ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-purple-700 mt-0.5 shadow-[0_2px_6px_rgba(109,40,217,0.3)]">
                  <DatabaseCylinderIcon />
                </div>

                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  {/* Step 2 & Step 3: Compact Status Line (no AST validation badge) */}
                  <div className="flex flex-wrap items-center gap-2 min-h-[20px]">
                    {step === 2 && (
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-purple-700">
                        <Loader2 size={11} className="animate-spin" />
                        <span>Identifying schema context...</span>
                      </span>
                    )}
                    {step >= 3 && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-500">
                        <Database size={11} className="text-purple-600" />
                        <span>2 tables</span>
                      </span>
                    )}
                    {step === 3 && (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-purple-700">
                        <Loader2 size={10} className="animate-spin" />
                        <span>Generating SQL...</span>
                      </span>
                    )}
                  </div>

                  {/* Step 3–4: Inline SQL Preview -> transitions cleanly into Results (Steps 5–6) */}
                  <div className="relative flex-1 min-h-[210px]">
                    {/* SQL Typing View (Steps 3 & 4) */}
                    {(step === 3 || step === 4) && (
                      <div className="rounded-xl border border-purple-100 bg-[#f8f6ff] px-3.5 py-3 font-mono text-[10.5px] text-slate-800 overflow-x-auto animate-hero-fade-up">
                        {renderHighlightedSql(displayedSql)}
                        {step === 3 && typedLength < SAMPLE_SQL.length && (
                          <span className="inline-block h-3 w-1.5 bg-purple-600 align-middle animate-pulse ml-0.5" />
                        )}
                      </div>
                    )}

                    {/* Step 5: Result Table */}
                    {step === 5 && (
                      <div className="animate-hero-fade-up">
                        <div className="text-[12.5px] font-semibold text-slate-900 mb-2">
                          Here&apos;s the result:
                        </div>
                        <div className="rounded-xl border border-slate-100 bg-white overflow-hidden">
                          <table className="w-full border-collapse text-[11.5px]">
                            <thead>
                              <tr>
                                <th className="bg-slate-100 px-3.5 py-2 text-left font-semibold text-slate-800 border-b border-slate-100">
                                  department
                                </th>
                                <th className="bg-slate-100 px-3.5 py-2 text-right font-semibold text-slate-800 border-b border-slate-100 [font-feature-settings:'tnum']">
                                  average_salary
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {SAMPLE_RESULTS.map((row, idx) => (
                                <tr key={row.department} className={idx === 0 ? 'bg-purple-50/30' : ''}>
                                  <td className="px-3.5 py-2 text-slate-800 border-b border-slate-50 last:border-b-0 font-medium">
                                    {row.department}
                                  </td>
                                  <td className="px-3.5 py-2 text-slate-800 border-b border-slate-50 last:border-b-0 text-right [font-feature-settings:'tnum']">
                                    {row.formatted}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Step 6: Area Chart Visualization */}
                    {step === 6 && <SalaryAreaChart />}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Floating Overlapping Card 1: Schema Context (Proportional width, same position) */}
        <div
          className={`absolute -bottom-[26px] -left-[22px] z-10 w-[360px] box-border rounded-2xl border bg-white p-3.5 shadow-[0_20px_40px_-10px_rgba(79,70,229,0.12),0_4px_12px_-2px_rgba(0,0,0,0.04)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_45px_-10px_rgba(79,70,229,0.16),0_6px_16px_-2px_rgba(0,0,0,0.06)] max-md:relative max-md:bottom-auto max-md:left-auto max-md:w-full max-md:mt-4 ${
            step === 2 ? 'border-purple-300' : 'border-purple-100'
          }`}
        >
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-900">
              <Database size={13} className="text-purple-700" />
              <span>Schema Context</span>
            </div>
            <span className="text-[10.5px] font-semibold text-purple-700">
              Tables identified: 2
            </span>
          </div>

          <div className="mt-2 w-full box-border rounded-[10px] bg-[#f1edff] px-3 py-2 text-[10px] leading-[1.45] text-slate-800">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono font-bold text-purple-800">employees</span>
              <span className="font-mono text-[9.5px] text-slate-600 truncate">
                id · department_id · salary
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="font-mono font-bold text-purple-800">departments</span>
              <span className="font-mono text-[9.5px] text-slate-600 truncate">
                id · department_name
              </span>
            </div>
            <div className="mt-1.5 pt-1.5 border-t border-purple-200/70 flex items-center gap-1.5 text-[9.5px] text-indigo-950">
              <GitFork size={10} className="text-purple-700 shrink-0" />
              <span className="font-mono truncate">
                employees.department_id → departments.id
              </span>
            </div>
          </div>
        </div>

        {/* Floating Overlapping Card 2: Database Compatibility Pills (Bottom Right Corner) */}
        <div className="absolute -bottom-[16px] -right-[8px] z-10 flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-xl border border-slate-100 bg-white px-3.5 py-1.5 shadow-[0_20px_40px_-10px_rgba(15,23,42,0.1),0_4px_12px_-2px_rgba(0,0,0,0.04)] transition-all hover:-translate-y-0.5 hover:shadow-[0_24px_45px_-10px_rgba(15,23,42,0.13),0_6px_16px_-2px_rgba(0,0,0,0.05)] max-md:relative max-md:bottom-auto max-md:right-auto max-md:w-full max-md:justify-around max-md:mt-3">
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
  );
}
