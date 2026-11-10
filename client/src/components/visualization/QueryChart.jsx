import { useState, useRef, useMemo, useCallback } from 'react';
import ChartToolbar from './ChartToolbar';
import ChartRenderer from './ChartRenderer';
import { buildChartOption } from './chartOptions.js';

export default function QueryChart({ data, spec }) {
  const initialType = spec?.chart_type || 'bar';
  const [activeType, setActiveType] = useState(initialType);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const echartsInstanceRef = useRef(null);

  const rows = Array.isArray(data?.rows) ? data.rows : [];
  const columns = Array.isArray(data?.columns) ? data.columns : [];

  // Switch chart type instantly from existing data without re-executing SQL or re-calling LLM
  const handleTypeChange = useCallback((newType) => {
    setActiveType(newType);
  }, []);

  const specTitle = spec?.title || 'chart';

  // Built-in ECharts high-resolution PNG export
  const handleDownload = useCallback(() => {
    if (echartsInstanceRef.current) {
      try {
        const url = echartsInstanceRef.current.getDataURL({
          type: 'png',
          pixelRatio: 2,
          backgroundColor: '#ffffff',
        });
        const link = document.createElement('a');
        const filenameSafeTitle = specTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 40);
        link.href = url;
        link.download = `askdb-${filenameSafeTitle}-${Date.now()}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch (err) {
        console.error('Failed to export chart image:', err);
      }
    }
  }, [specTitle]);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
  }, []);

  const handleToggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => !prev);
  }, []);

  const handleInstanceReady = useCallback((instance) => {
    echartsInstanceRef.current = instance;
  }, []);

  // Compute option reactively based on data, spec, and current activeType
  const chartOption = useMemo(() => {
    if (!spec || spec.enabled === false) return null;
    if (rows.length === 0 || columns.length === 0) return null;
    try {
      return buildChartOption(activeType, data, spec);
    } catch (err) {
      console.warn('Failed to build chart option:', err);
      return null;
    }
  }, [activeType, data, spec, rows.length, columns.length]);

  // If specification is explicitly disabled or no data is present, do not render chart
  if (!spec || spec.enabled === false) return null;
  if (rows.length === 0 || columns.length === 0) return null;
  if (!chartOption) return null;

  // Normal Card View
  const chartCard = (
    <div className="w-full rounded-2xl border border-purple-200/80 bg-white shadow-xs overflow-hidden transition-all duration-300">
      <ChartToolbar
        title={spec.title}
        description={spec.description}
        activeType={activeType}
        onTypeChange={handleTypeChange}
        onDownload={handleDownload}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        isCollapsed={isCollapsed}
        onToggleCollapse={handleToggleCollapse}
      />

      {!isCollapsed && (
        <div className="p-3 sm:p-4 bg-white">
          <ChartRenderer
            option={chartOption}
            height={isFullscreen ? '540px' : '330px'}
            onInstanceReady={handleInstanceReady}
          />
        </div>
      )}
    </div>
  );

  // Fullscreen Modal Overlay
  if (isFullscreen) {
    return (
      <>
        {/* Placeholder in document flow */}
        <div className="w-full h-12 rounded-xl border border-dashed border-purple-200 bg-purple-50/40 flex items-center justify-center text-[12px] font-semibold text-purple-700">
          Chart is in fullscreen view
        </div>

        {/* Fullscreen Overlay */}
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 sm:p-6 animate-in fade-in duration-200">
          <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            {chartCard}
          </div>
        </div>
      </>
    );
  }

  return chartCard;
}
