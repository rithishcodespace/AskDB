import { useRef, useEffect } from 'react';
import ReactECharts from 'echarts-for-react';

export default function ChartRenderer({
  option,
  height = '340px',
  onInstanceReady,
}) {
  const containerRef = useRef(null);
  const echartsRef = useRef(null);

  // ResizeObserver for ultra-responsive layout changes (split view, fullscreen, window resize)
  useEffect(() => {
    if (!containerRef.current) return;

    let resizeTimer = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (echartsRef.current) {
          echartsRef.current.resize();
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
    };
  }, []);

  return (
    <div ref={containerRef} className="w-full relative overflow-hidden transition-all duration-300">
      <ReactECharts
        option={option}
        notMerge={true}
        lazyUpdate={true}
        style={{ height, width: '100%' }}
        onChartReady={(instance) => {
          echartsRef.current = instance;
          if (onInstanceReady) {
            onInstanceReady(instance);
          }
        }}
      />
    </div>
  );
}
