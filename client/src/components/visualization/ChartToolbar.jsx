import {
  BarChart3,
  LineChart,
  AreaChart,
  PieChart,
  Sparkles,
  Download,
  Maximize2,
  Minimize2,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

const TYPE_CONFIG = [
  { id: 'bar', label: 'Bar', icon: BarChart3 },
  { id: 'line', label: 'Line', icon: LineChart },
  { id: 'area', label: 'Area', icon: AreaChart },
  { id: 'pie', label: 'Pie', icon: PieChart },
  { id: 'scatter', label: 'Scatter', icon: Sparkles },
];

export default function ChartToolbar({
  title,
  description,
  activeType,
  onTypeChange,
  onDownload,
  isFullscreen,
  onToggleFullscreen,
  isCollapsed,
  onToggleCollapse,
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-b border-purple-100/80 bg-gradient-to-r from-purple-50/50 via-white to-slate-50/40">
      {/* Title & Description */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-1 rounded-md text-slate-400 hover:text-purple-700 hover:bg-purple-100/50 transition-colors cursor-pointer"
          title={isCollapsed ? 'Show chart' : 'Hide chart'}
        >
          {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h4 className="text-[13.5px] font-bold text-slate-900 truncate tracking-tight">
              {title || 'Query Visualization'}
            </h4>
            <span className="shrink-0 text-[10.5px] font-semibold text-purple-700 bg-purple-100/70 px-2 py-0.5 rounded-full uppercase tracking-wider">
              {activeType}
            </span>
          </div>
          {description && (
            <p className="text-[11.5px] text-slate-500 truncate">
              {description}
            </p>
          )}
        </div>
      </div>

      {/* Toolbar Controls */}
      <div className="flex items-center flex-wrap gap-1.5 sm:self-center">
        {/* Chart Type Switcher Pills */}
        <div className="flex items-center bg-slate-100/80 p-0.5 rounded-xl border border-slate-200/60 shadow-2xs">
          {TYPE_CONFIG.map(({ id, label, icon: Icon }) => {
            const isActive = activeType === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTypeChange(id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-purple-600 text-white shadow-2xs scale-100 font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                }`}
                title={`Switch to ${label} chart`}
              >
                <Icon size={12} className={isActive ? 'text-white' : 'text-slate-500'} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Action Buttons: Download PNG & Fullscreen */}
        <div className="flex items-center gap-1 pl-1">
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1 p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-purple-700 text-[11.5px] font-semibold shadow-2xs transition-all active:scale-95 cursor-pointer"
            title="Download Chart as PNG"
          >
            <Download size={13} />
            <span className="hidden md:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex items-center p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-purple-700 text-[11.5px] font-semibold shadow-2xs transition-all active:scale-95 cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'View Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
}
