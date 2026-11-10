import React, { useRef, useEffect } from 'react';
import * as echarts from 'echarts';

/**
 * ChartRenderer renders Apache ECharts directly using the native echarts API.
 * This guarantees zero ESM/CJS interop issues in modern bundlers (Vite + React 19)
 * and provides full lifecycle management (init, setOption, resize, dispose).
 */
export default function ChartRenderer({
  option,
  height = '340px',
  onInstanceReady,
}) {
  const containerRef = useRef(null);
  const chartInstanceRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return;

    // Initialize native Apache ECharts instance
    const chart = echarts.init(containerRef.current, null, {
      renderer: 'canvas',
    });
    chartInstanceRef.current = chart;

    if (onInstanceReady) {
      onInstanceReady(chart);
    }

    if (option) {
      chart.setOption(option, true);
    }

    // Responsive resize handling
    let resizeTimer = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (chartInstanceRef.current && !chartInstanceRef.current.isDisposed()) {
          chartInstanceRef.current.resize();
        }
      }, 50);
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(containerRef.current);
    window.addEventListener('resize', handleResize);

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      if (chartInstanceRef.current && !chartInstanceRef.current.isDisposed()) {
        chartInstanceRef.current.dispose();
      }
      chartInstanceRef.current = null;
    };
  }, []);

  // Update option whenever it changes
  useEffect(() => {
    if (chartInstanceRef.current && !chartInstanceRef.current.isDisposed() && option) {
      chartInstanceRef.current.setOption(option, true);
    }
  }, [option]);

  return (
    <div
      ref={containerRef}
      style={{ height, width: '100%', minHeight: '260px' }}
      className="w-full relative overflow-hidden transition-all duration-300 select-none"
    />
  );
}
