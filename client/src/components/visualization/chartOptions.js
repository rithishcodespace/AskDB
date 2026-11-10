/**
 * Apache ECharts Option Builders for AskDB.
 * 
 * Provides dedicated option configurations for:
 * - Line Chart
 * - Bar Chart
 * - Pie Chart
 * - Scatter Chart
 * - Area Chart
 * 
 * Follows AskDB's modern purple/slate analytics theme with responsive grids,
 * custom tooltips, legend styling, and smooth animations.
 */

import {
  extractChartData,
  formatAxisNumber,
  formatTooltipNumber,
  isCategoryCrowded,
  shouldEnableDataZoom,
} from './chartUtils.js';

export const ASKDB_PALETTE = [
  '#7c3aed', // Purple 600 (Primary Brand)
  '#6366f1', // Indigo 500
  '#3b82f6', // Blue 500
  '#06b6d4', // Cyan 500
  '#10b981', // Emerald 500
  '#f59e0b', // Amber 500
  '#ec4899', // Pink 500
  '#8b5cf6', // Violet 500
  '#14b8a6', // Teal 500
  '#f97316', // Orange 500
];

const COMMON_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

/**
 * Common tooltip styling matching AskDB design system.
 */
function getCommonTooltip(trigger = 'axis') {
  return {
    trigger,
    backgroundColor: '#0f172a', // Slate 900
    borderColor: 'transparent',
    borderRadius: 8,
    padding: [10, 14],
    textStyle: {
      color: '#f8fafc',
      fontFamily: COMMON_FONT,
      fontSize: 12,
    },
    extraCssText: 'box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.25), 0 8px 10px -6px rgba(0, 0, 0, 0.2); z-index: 50;',
  };
}

/**
 * Common grid layout configuration.
 */
function getCommonGrid(isCrowded = false) {
  return {
    top: 45,
    right: 25,
    bottom: isCrowded ? 65 : 40,
    left: 20,
    containLabel: true,
  };
}

/**
 * Common dataZoom configuration for datasets with many rows.
 */
function getDataZoomConfig(enabled) {
  if (!enabled) return [];
  return [
    {
      type: 'inside',
      start: 0,
      end: 100,
    },
    {
      type: 'slider',
      show: true,
      bottom: 6,
      height: 18,
      borderColor: 'transparent',
      backgroundColor: '#f1f5f9',
      fillerColor: 'rgba(124, 58, 237, 0.15)',
      handleSize: '100%',
      handleStyle: {
        color: '#7c3aed',
        borderColor: '#6d28d9',
      },
      textStyle: {
        color: '#64748b',
        fontSize: 10,
        fontFamily: COMMON_FONT,
      },
    },
  ];
}

/**
 * 1. Line Chart Option Builder
 */
export function buildLineChartOption(data, spec) {
  const { xAxisName, yAxisNames, xLabels, seriesMap } = extractChartData(data, spec);
  const isCrowded = isCategoryCrowded(xLabels);
  const enableZoom = shouldEnableDataZoom(xLabels.length);

  const series = yAxisNames.map((name, idx) => ({
    name: name.replace(/_/g, ' '),
    type: 'line',
    data: seriesMap[name] || [],
    smooth: true,
    showSymbol: xLabels.length <= 30,
    symbolSize: 6,
    lineStyle: {
      width: 2.5,
    },
    itemStyle: {
      color: ASKDB_PALETTE[idx % ASKDB_PALETTE.length],
    },
  }));

  return {
    color: ASKDB_PALETTE,
    tooltip: {
      ...getCommonTooltip('axis'),
      formatter: (params) => {
        if (!Array.isArray(params) || params.length === 0) return '';
        const title = `<div style="font-weight:700;margin-bottom:4px;color:#94a3b8;">${params[0].axisValue}</div>`;
        const lines = params.map(p => {
          const valStr = formatTooltipNumber(p.value);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;margin:2px 0;">
            <span style="display:inline-flex;align-items:center;gap:6px;">
              <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background-color:${p.color};"></span>
              <span style="color:#cbd5e1;">${p.seriesName}</span>
            </span>
            <span style="font-weight:600;color:#ffffff;font-variant-numeric:tabular-nums;">${valStr}</span>
          </div>`;
        });
        return `${title}${lines.join('')}`;
      },
    },
    legend: {
      show: spec.legend !== false && yAxisNames.length > 1,
      top: 10,
      right: 20,
      icon: 'circle',
      textStyle: {
        fontFamily: COMMON_FONT,
        fontSize: 12,
        color: '#475569',
      },
    },
    grid: getCommonGrid(isCrowded),
    xAxis: {
      type: 'category',
      data: xLabels,
      name: xAxisName.replace(/_/g, ' '),
      nameLocation: 'middle',
      nameGap: isCrowded ? 45 : 30,
      nameTextStyle: {
        color: '#64748b',
        fontSize: 11,
        fontFamily: COMMON_FONT,
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisTick: { alignWithLabel: true },
      axisLabel: {
        color: '#64748b',
        fontFamily: COMMON_FONT,
        fontSize: 11,
        rotate: isCrowded ? 30 : 0,
        interval: isCrowded ? 'auto' : 0,
        formatter: (val) => (String(val).length > 16 ? `${String(val).slice(0, 14)}…` : val),
      },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        lineStyle: {
          color: 'rgba(226, 232, 240, 0.7)',
          type: 'dashed',
        },
      },
      axisLabel: {
        color: '#64748b',
        fontFamily: COMMON_FONT,
        fontSize: 11,
        formatter: formatAxisNumber,
      },
    },
    dataZoom: getDataZoomConfig(enableZoom),
    animationDuration: 650,
    animationEasing: 'cubicOut',
    series,
  };
}

/**
 * 2. Bar Chart Option Builder
 */
export function buildBarChartOption(data, spec) {
  const { xAxisName, yAxisNames, xLabels, seriesMap } = extractChartData(data, spec);
  const isCrowded = isCategoryCrowded(xLabels);
  const enableZoom = shouldEnableDataZoom(xLabels.length);

  const series = yAxisNames.map((name, idx) => ({
    name: name.replace(/_/g, ' '),
    type: 'bar',
    data: seriesMap[name] || [],
    barMaxWidth: 38,
    itemStyle: {
      color: ASKDB_PALETTE[idx % ASKDB_PALETTE.length],
      borderRadius: [4, 4, 0, 0],
    },
  }));

  return {
    color: ASKDB_PALETTE,
    tooltip: {
      ...getCommonTooltip('axis'),
      formatter: (params) => {
        if (!Array.isArray(params) || params.length === 0) return '';
        const title = `<div style="font-weight:700;margin-bottom:4px;color:#94a3b8;">${params[0].axisValue}</div>`;
        const lines = params.map(p => {
          const valStr = formatTooltipNumber(p.value);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;margin:2px 0;">
            <span style="display:inline-flex;align-items:center;gap:6px;">
              <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background-color:${p.color};"></span>
              <span style="color:#cbd5e1;">${p.seriesName}</span>
            </span>
            <span style="font-weight:600;color:#ffffff;font-variant-numeric:tabular-nums;">${valStr}</span>
          </div>`;
        });
        return `${title}${lines.join('')}`;
      },
    },
    legend: {
      show: spec.legend !== false && yAxisNames.length > 1,
      top: 10,
      right: 20,
      icon: 'roundRect',
      textStyle: {
        fontFamily: COMMON_FONT,
        fontSize: 12,
        color: '#475569',
      },
    },
    grid: getCommonGrid(isCrowded),
    xAxis: {
      type: 'category',
      data: xLabels,
      name: xAxisName.replace(/_/g, ' '),
      nameLocation: 'middle',
      nameGap: isCrowded ? 45 : 30,
      nameTextStyle: {
        color: '#64748b',
        fontSize: 11,
        fontFamily: COMMON_FONT,
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisTick: { alignWithLabel: true },
      axisLabel: {
        color: '#64748b',
        fontFamily: COMMON_FONT,
        fontSize: 11,
        rotate: isCrowded ? 30 : 0,
        interval: isCrowded ? 'auto' : 0,
        formatter: (val) => (String(val).length > 16 ? `${String(val).slice(0, 14)}…` : val),
      },
    },
    yAxis: {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        lineStyle: {
          color: 'rgba(226, 232, 240, 0.7)',
          type: 'dashed',
        },
      },
      axisLabel: {
        color: '#64748b',
        fontFamily: COMMON_FONT,
        fontSize: 11,
        formatter: formatAxisNumber,
      },
    },
    dataZoom: getDataZoomConfig(enableZoom),
    animationDuration: 650,
    animationEasing: 'cubicOut',
    series,
  };
}

/**
 * 3. Area Chart Option Builder
 */
export function buildAreaChartOption(data, spec) {
  const lineOption = buildLineChartOption(data, spec);

  lineOption.series = lineOption.series.map((s, idx) => {
    const baseColor = ASKDB_PALETTE[idx % ASKDB_PALETTE.length];
    return {
      ...s,
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: baseColor + '55' }, // 33% opacity at top
            { offset: 1, color: baseColor + '05' }, // 2% opacity at bottom
          ],
        },
      },
    };
  });

  return lineOption;
}

/**
 * 4. Pie Chart Option Builder
 */
export function buildPieChartOption(data, spec) {
  const { pieData, yAxisNames } = extractChartData(data, spec);
  const metricName = yAxisNames[0] || 'Value';

  return {
    color: ASKDB_PALETTE,
    tooltip: {
      ...getCommonTooltip('item'),
      formatter: (p) => {
        const valStr = formatTooltipNumber(p.value);
        return `<div style="font-weight:700;margin-bottom:4px;color:#94a3b8;">${metricName.replace(/_/g, ' ')}</div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;">
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background-color:${p.color};"></span>
            <span style="color:#cbd5e1;">${p.name}</span>
          </span>
          <span style="font-weight:600;color:#ffffff;">${valStr} (${p.percent}%)</span>
        </div>`;
      },
    },
    legend: {
      show: spec.legend !== false,
      orient: 'vertical',
      right: 15,
      top: 'center',
      icon: 'circle',
      textStyle: {
        fontFamily: COMMON_FONT,
        fontSize: 11.5,
        color: '#475569',
      },
      formatter: (name) => (String(name).length > 15 ? `${String(name).slice(0, 13)}…` : name),
    },
    series: [
      {
        name: metricName.replace(/_/g, ' '),
        type: 'pie',
        radius: ['45%', '72%'],
        center: ['40%', '50%'],
        avoidLabelOverlap: true,
        itemStyle: {
          borderRadius: 6,
          borderColor: '#ffffff',
          borderWidth: 2,
        },
        label: {
          show: false,
        },
        emphasis: {
          label: {
            show: true,
            fontSize: 12,
            fontWeight: 'bold',
            fontFamily: COMMON_FONT,
          },
          itemStyle: {
            shadowBlur: 10,
            shadowOffsetX: 0,
            shadowColor: 'rgba(0, 0, 0, 0.2)',
          },
        },
        data: pieData,
      },
    ],
    animationDuration: 650,
    animationEasing: 'cubicOut',
  };
}

/**
 * 5. Scatter Chart Option Builder
 */
export function buildScatterChartOption(data, spec) {
  const { xAxisName, yAxisNames, scatterData } = extractChartData(data, spec);
  const yName = yAxisNames[0] || 'Metric';

  return {
    color: ASKDB_PALETTE,
    tooltip: {
      ...getCommonTooltip('item'),
      formatter: (p) => {
        const xVal = formatTooltipNumber(p.value[0]);
        const yVal = formatTooltipNumber(p.value[1]);
        const label = p.value[2] ? `<div style="font-weight:700;margin-bottom:4px;color:#94a3b8;">${p.value[2]}</div>` : '';
        return `${label}
        <div style="display:flex;flex-direction:column;gap:3px;">
          <div><span style="color:#cbd5e1;">${xAxisName.replace(/_/g, ' ')}:</span> <b style="color:#ffffff;">${xVal}</b></div>
          <div><span style="color:#cbd5e1;">${yName.replace(/_/g, ' ')}:</span> <b style="color:#ffffff;">${yVal}</b></div>
        </div>`;
      },
    },
    grid: getCommonGrid(false),
    xAxis: {
      type: 'value',
      name: xAxisName.replace(/_/g, ' '),
      nameLocation: 'middle',
      nameGap: 28,
      nameTextStyle: {
        color: '#64748b',
        fontSize: 11,
        fontFamily: COMMON_FONT,
      },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      splitLine: {
        lineStyle: {
          color: 'rgba(226, 232, 240, 0.7)',
          type: 'dashed',
        },
      },
      axisLabel: {
        color: '#64748b',
        fontFamily: COMMON_FONT,
        fontSize: 11,
        formatter: formatAxisNumber,
      },
    },
    yAxis: {
      type: 'value',
      name: yName.replace(/_/g, ' '),
      nameLocation: 'end',
      nameTextStyle: {
        color: '#64748b',
        fontSize: 11,
        fontFamily: COMMON_FONT,
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        lineStyle: {
          color: 'rgba(226, 232, 240, 0.7)',
          type: 'dashed',
        },
      },
      axisLabel: {
        color: '#64748b',
        fontFamily: COMMON_FONT,
        fontSize: 11,
        formatter: formatAxisNumber,
      },
    },
    series: [
      {
        name: `${xAxisName} vs ${yName}`,
        type: 'scatter',
        symbolSize: 9,
        data: scatterData,
        itemStyle: {
          color: ASKDB_PALETTE[0],
          borderColor: '#6d28d9',
          borderWidth: 1.5,
        },
      },
    ],
    animationDuration: 650,
    animationEasing: 'cubicOut',
  };
}

/**
 * Dispatcher: selects the appropriate option builder based on chart type.
 */
export function buildChartOption(chartType, data, spec) {
  const normType = String(chartType || 'bar').toLowerCase();
  switch (normType) {
    case 'line':
      return buildLineChartOption(data, spec);
    case 'bar':
      return buildBarChartOption(data, spec);
    case 'area':
      return buildAreaChartOption(data, spec);
    case 'pie':
      return buildPieChartOption(data, spec);
    case 'scatter':
      return buildScatterChartOption(data, spec);
    default:
      return buildBarChartOption(data, spec);
  }
}
