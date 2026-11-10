/**
 * Apache ECharts Utility Functions for AskDB.
 * 
 * Provides robust data extraction, numeric parsing, null handling,
 * label formatting, and series construction for all supported chart types.
 */

const CURRENCY_OR_PERCENT_RE = /^[$\u20ac\u00a3\u00a5]?\s*[-+]?[0-9,]*\.?[0-9]+%?$/;

/**
 * Safely parse a cell value into a clean number.
 * Returns null if the value is null, undefined, empty, or non-numeric.
 */
export function parseNumericValue(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return isNaN(val) || !isFinite(val) ? null : val;
  }
  const str = String(val).trim();
  if (CURRENCY_OR_PERCENT_RE.test(str)) {
    const cleaned = str
      .replace(/[$€£¥]/g, '')
      .replace(/,/g, '')
      .replace(/%/g, '')
      .trim();
    const num = Number(cleaned);
    return isNaN(num) || !isFinite(num) ? null : num;
  }
  return null;
}

/**
 * Format numbers cleanly for axis tick labels (e.g. 1500 -> '1.5k', 2000000 -> '2M').
 */
export function formatAxisNumber(val) {
  if (val === null || val === undefined) return '';
  const num = Number(val);
  if (isNaN(num)) return String(val);
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  }
  if (abs >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return num.toLocaleString();
}

/**
 * Format tooltips with localized numeric formatting.
 */
export function formatTooltipNumber(val) {
  if (val === null || val === undefined) return 'N/A';
  const num = Number(val);
  if (isNaN(num)) return String(val);
  return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/**
 * Extract structured series and category arrays from tabular data.
 */
export function extractChartData(data, spec) {
  const columns = Array.isArray(data?.columns) ? data.columns : [];
  const rows = Array.isArray(data?.rows) ? data.rows : [];

  if (rows.length === 0 || columns.length === 0) {
    return { xLabels: [], seriesMap: {}, pieData: [], scatterData: [] };
  }

  const xAxisName = spec.x_axis || columns[0];
  const yAxisNames = Array.isArray(spec.y_axis) && spec.y_axis.length > 0
    ? spec.y_axis
    : [columns.find(c => c !== xAxisName) || columns[0]];

  const xIdx = columns.indexOf(xAxisName);
  const yIndices = yAxisNames.map(name => ({
    name,
    idx: columns.indexOf(name)
  })).filter(item => item.idx !== -1);

  const xLabels = [];
  const seriesMap = {};
  yIndices.forEach(item => {
    seriesMap[item.name] = [];
  });

  const pieData = [];
  const scatterData = [];

  rows.forEach((row, rIdx) => {
    const rawX = xIdx !== -1 ? row[xIdx] : `Item ${rIdx + 1}`;
    const xLabel = rawX !== null && rawX !== undefined ? String(rawX) : `Unknown ${rIdx + 1}`;
    xLabels.push(xLabel);

    // Populate seriesMap
    yIndices.forEach(item => {
      const rawVal = row[item.idx];
      const parsedVal = parseNumericValue(rawVal);
      seriesMap[item.name].push(parsedVal);
    });

    // Populate pieData using first numeric series
    if (yIndices.length > 0) {
      const firstVal = parseNumericValue(row[yIndices[0].idx]);
      if (firstVal !== null && firstVal >= 0) {
        pieData.push({
          name: xLabel,
          value: firstVal,
        });
      }
    }

    // Populate scatterData (numeric X vs numeric Y[0])
    if (yIndices.length > 0) {
      const xNumeric = parseNumericValue(rawX);
      const yNumeric = parseNumericValue(row[yIndices[0].idx]);
      if (xNumeric !== null && yNumeric !== null) {
        scatterData.push([xNumeric, yNumeric, xLabel]);
      }
    }
  });

  return {
    xAxisName,
    yAxisNames: yIndices.map(item => item.name),
    xLabels,
    seriesMap,
    pieData,
    scatterData,
  };
}

/**
 * Check if category axis labels are crowded or long, requiring rotation or zoom.
 */
export function isCategoryCrowded(xLabels) {
  if (!Array.isArray(xLabels)) return false;
  if (xLabels.length > 10) return true;
  const avgLen = xLabels.reduce((acc, str) => acc + String(str).length, 0) / (xLabels.length || 1);
  return avgLen > 8;
}

/**
 * Determine if data zoom slider/inside controls should be enabled.
 */
export function shouldEnableDataZoom(rowCount) {
  return typeof rowCount === 'number' && rowCount > 20;
}

