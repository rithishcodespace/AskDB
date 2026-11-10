const { describe, it } = require('node:test');
const assert = require('node:assert');

describe('Frontend Visualization Utilities & Option Builders Tests', async () => {
  const chartUtils = await import('../../../client/src/components/visualization/chartUtils.js');
  const chartOptions = await import('../../../client/src/components/visualization/chartOptions.js');

  const sampleData = {
    columns: ['month', 'revenue', 'expenses', 'profit'],
    rows: [
      ['2024-01', '$120,000', '$80,000', 40000],
      ['2024-02', '$145,000', '$90,000', 55000],
      ['2024-03', '$160,000', '$95,000', 65000],
      ['2024-04', '$175,000', '$100,000', 75000],
    ],
  };

  const lineSpec = {
    enabled: true,
    chart_type: 'line',
    title: 'Monthly Financials',
    description: 'Revenue and expenses trend',
    x_axis: 'month',
    y_axis: ['revenue', 'expenses'],
    legend: true,
  };

  it('1. Correctly parses diverse currency and formatted numeric strings', () => {
    assert.strictEqual(chartUtils.parseNumericValue(100), 100);
    assert.strictEqual(chartUtils.parseNumericValue('$120,450.50'), 120450.5);
    assert.strictEqual(chartUtils.parseNumericValue('€85,000'), 85000);
    assert.strictEqual(chartUtils.parseNumericValue('18.5%'), 18.5);
    assert.strictEqual(chartUtils.parseNumericValue(null), null);
    assert.strictEqual(chartUtils.parseNumericValue(''), null);
    assert.strictEqual(chartUtils.parseNumericValue('Marketing'), null);
  });

  it('2. Extracts structured chart data and handles series mappings', () => {
    const extracted = chartUtils.extractChartData(sampleData, lineSpec);
    assert.deepStrictEqual(extracted.xLabels, ['2024-01', '2024-02', '2024-03', '2024-04']);
    assert.deepStrictEqual(extracted.seriesMap.revenue, [120000, 145000, 160000, 175000]);
    assert.deepStrictEqual(extracted.seriesMap.expenses, [80000, 90000, 95000, 100000]);
  });

  it('3. Builds a valid Apache ECharts option for Line chart', () => {
    const option = chartOptions.buildLineChartOption(sampleData, lineSpec);
    assert.strictEqual(option.xAxis.type, 'category');
    assert.deepStrictEqual(option.xAxis.data, ['2024-01', '2024-02', '2024-03', '2024-04']);
    assert.strictEqual(option.series.length, 2);
    assert.strictEqual(option.series[0].type, 'line');
    assert.deepStrictEqual(option.series[0].data, [120000, 145000, 160000, 175000]);
    assert.strictEqual(option.legend.show, true);
  });

  it('4. Builds a valid Apache ECharts option for Bar chart', () => {
    const option = chartOptions.buildBarChartOption(sampleData, lineSpec);
    assert.strictEqual(option.xAxis.type, 'category');
    assert.strictEqual(option.series.length, 2);
    assert.strictEqual(option.series[0].type, 'bar');
    assert.strictEqual(option.series[0].barMaxWidth, 38);
    assert.deepStrictEqual(option.series[0].data, [120000, 145000, 160000, 175000]);
  });

  it('5. Builds a valid Apache ECharts option for Area chart with gradient opacity', () => {
    const option = chartOptions.buildAreaChartOption(sampleData, lineSpec);
    assert.strictEqual(option.series[0].type, 'line');
    assert.ok(option.series[0].areaStyle);
    assert.strictEqual(option.series[0].areaStyle.color.type, 'linear');
  });

  it('6. Builds a valid Apache ECharts option for Pie chart (donut design)', () => {
    const pieData = {
      columns: ['department', 'headcount'],
      rows: [
        ['Engineering', 52],
        ['Sales', 38],
        ['Product', 24],
      ],
    };
    const pieSpec = {
      enabled: true,
      chart_type: 'pie',
      title: 'Headcount by Department',
      x_axis: 'department',
      y_axis: ['headcount'],
      legend: true,
    };
    const option = chartOptions.buildPieChartOption(pieData, pieSpec);
    assert.strictEqual(option.series[0].type, 'pie');
    assert.deepStrictEqual(option.series[0].radius, ['45%', '72%']);
    assert.strictEqual(option.series[0].data.length, 3);
    assert.strictEqual(option.series[0].data[0].name, 'Engineering');
    assert.strictEqual(option.series[0].data[0].value, 52);
  });

  it('7. Builds a valid Apache ECharts option for Scatter chart', () => {
    const scatterData = {
      columns: ['price', 'sales'],
      rows: [
        [19.99, 1200],
        [49.99, 650],
        [99.99, 280],
      ],
    };
    const scatterSpec = {
      enabled: true,
      chart_type: 'scatter',
      title: 'Price vs Sales',
      x_axis: 'price',
      y_axis: ['sales'],
    };
    const option = chartOptions.buildScatterChartOption(scatterData, scatterSpec);
    assert.strictEqual(option.xAxis.type, 'value');
    assert.strictEqual(option.yAxis.type, 'value');
    assert.strictEqual(option.series[0].type, 'scatter');
    assert.strictEqual(option.series[0].data.length, 3);
    assert.deepStrictEqual(option.series[0].data[0], [19.99, 1200, '19.99']);
  });

  it('8. Supports switching chart types dynamically without re-executing query', () => {
    const types = ['line', 'bar', 'area', 'pie'];
    for (const t of types) {
      const opt = chartOptions.buildChartOption(t, sampleData, lineSpec);
      assert.ok(opt);
      assert.ok(opt.series && opt.series.length > 0);
    }
  });

  it('9. Formats axis numbers and tooltips with human-friendly units', () => {
    assert.strictEqual(chartUtils.formatAxisNumber(1500), '1.5k');
    assert.strictEqual(chartUtils.formatAxisNumber(2500000), '2.5M');
    assert.strictEqual(chartUtils.formatAxisNumber(42), '42');
    assert.strictEqual(chartUtils.formatTooltipNumber(12500.5), '12,500.5');
  });
});
