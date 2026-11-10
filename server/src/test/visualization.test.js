const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  ALLOWED_CHART_TYPES,
  isNumericCell,
  isDateCell,
  inferColumnType,
  analyzeColumnTypes,
  validateVisualization,
  synthesizeFallbackSpec,
} = require('../js/services/visualization');

describe('Visualization Validation & Service Layer Tests', () => {
  it('1. Verifies numeric and date cell detection', () => {
    assert.strictEqual(isNumericCell(42), true);
    assert.strictEqual(isNumericCell('128,450'), true);
    assert.strictEqual(isNumericCell('$94,200.50'), true);
    assert.strictEqual(isNumericCell('15.5%'), true);
    assert.strictEqual(isNumericCell(null), false);
    assert.strictEqual(isNumericCell('Engineering'), false);

    assert.strictEqual(isDateCell('2024-05-12'), true);
    assert.strictEqual(isDateCell('2024-05'), true);
    assert.strictEqual(isDateCell('January'), true);
    assert.strictEqual(isDateCell(null), false);
    assert.strictEqual(isDateCell('Engineering'), false);
  });

  it('2. Correctly classifies column data types from sample rows', () => {
    const columns = ['month', 'category', 'revenue', 'orders_count'];
    const rows = [
      ['2024-01', 'Electronics', '$120,000', 450],
      ['2024-02', 'Clothing', '$85,000', 320],
      ['2024-03', 'Home', '$60,000', 210],
    ];

    const types = analyzeColumnTypes(columns, rows);
    assert.strictEqual(types.month, 'temporal');
    assert.strictEqual(types.category, 'categorical');
    assert.strictEqual(types.revenue, 'numeric');
    assert.strictEqual(types.orders_count, 'numeric');
  });

  it('3. Validates and sanitizes a valid line chart specification', () => {
    const columns = ['month', 'revenue'];
    const rows = [
      ['2024-01', 12000],
      ['2024-02', 15000],
      ['2024-03', 18000],
    ];
    const rawSpec = {
      enabled: true,
      chart_type: 'line',
      title: 'Monthly Revenue',
      description: 'Monthly revenue trend',
      x_axis: 'month',
      y_axis: ['revenue'],
      legend: false,
    };

    const validated = validateVisualization(rawSpec, { columns, rows });
    assert.strictEqual(validated.enabled, true);
    assert.strictEqual(validated.chart_type, 'line');
    assert.strictEqual(validated.x_axis, 'month');
    assert.deepStrictEqual(validated.y_axis, ['revenue']);
    assert.strictEqual(validated.title, 'Monthly Revenue');
  });

  it('4. Validates and sanitizes a valid bar chart with multiple series', () => {
    const columns = ['department', 'headcount', 'avg_salary'];
    const rows = [
      ['Engineering', 52, 128000],
      ['Product', 24, 118000],
      ['Sales', 38, 105000],
    ];
    const rawSpec = {
      enabled: true,
      chart_type: 'bar',
      title: 'Department Metrics',
      x_axis: 'department',
      y_axis: ['headcount', 'avg_salary'],
    };

    const validated = validateVisualization(rawSpec, { columns, rows });
    assert.strictEqual(validated.enabled, true);
    assert.strictEqual(validated.chart_type, 'bar');
    assert.strictEqual(validated.x_axis, 'department');
    assert.deepStrictEqual(validated.y_axis, ['headcount', 'avg_salary']);
    assert.strictEqual(validated.legend, true);
  });

  it('5. Validates pie chart constraints (single numeric value column)', () => {
    const columns = ['country', 'customers', 'tax_rate'];
    const rows = [
      ['US', 500, 0.08],
      ['DE', 220, 0.19],
      ['UK', 150, 0.20],
    ];
    const rawSpec = {
      enabled: true,
      chart_type: 'pie',
      title: 'Customers by Country',
      x_axis: 'country',
      y_axis: ['customers', 'tax_rate'], // extra column should be trimmed
    };

    const validated = validateVisualization(rawSpec, { columns, rows });
    assert.strictEqual(validated.enabled, true);
    assert.strictEqual(validated.chart_type, 'pie');
    assert.strictEqual(validated.x_axis, 'country');
    assert.deepStrictEqual(validated.y_axis, ['customers']);
    assert.strictEqual(validated.legend, true);
  });

  it('6. Validates scatter chart requirements (both X and Y must be numeric)', () => {
    const columns = ['price', 'sales'];
    const rows = [
      [19.99, 1200],
      [49.99, 650],
      [99.99, 280],
    ];
    const rawSpec = {
      enabled: true,
      chart_type: 'scatter',
      title: 'Price vs Sales',
      x_axis: 'price',
      y_axis: ['sales'],
    };

    const validated = validateVisualization(rawSpec, { columns, rows });
    assert.strictEqual(validated.enabled, true);
    assert.strictEqual(validated.chart_type, 'scatter');
    assert.strictEqual(validated.x_axis, 'price');
    assert.deepStrictEqual(validated.y_axis, ['sales']);
  });

  it('7. Rejects hallucinated/non-existent columns and falls back safely', () => {
    const columns = ['month', 'revenue'];
    const rows = [
      ['2024-01', 1000],
      ['2024-02', 1200],
    ];
    const badSpec = {
      enabled: true,
      chart_type: 'line',
      x_axis: 'fiscal_quarter', // does not exist
      y_axis: ['fake_metric'],  // does not exist
    };

    const validated = validateVisualization(badSpec, { columns, rows });
    assert.strictEqual(validated.enabled, true);
    assert.strictEqual(validated.x_axis, 'month');
    assert.deepStrictEqual(validated.y_axis, ['revenue']);
  });

  it('8. Rejects invalid chart types and normalizes to an allowlisted type', () => {
    const columns = ['department', 'sales'];
    const rows = [
      ['Marketing', 5000],
      ['Sales', 15000],
    ];
    const badSpec = {
      enabled: true,
      chart_type: 'candlestick_unsupported',
      x_axis: 'department',
      y_axis: ['sales'],
    };

    const validated = validateVisualization(badSpec, { columns, rows });
    assert.strictEqual(validated.enabled, true);
    assert.ok(ALLOWED_CHART_TYPES.includes(validated.chart_type));
  });

  it('9. Gracefully disables visualization for empty query results', () => {
    const validated = validateVisualization(null, { columns: ['id', 'amount'], rows: [] });
    assert.strictEqual(validated.enabled, false);
    assert.strictEqual(validated.reason, 'empty_result');
  });

  it('10. Gracefully disables visualization when no numeric columns exist', () => {
    const columns = ['first_name', 'last_name', 'email'];
    const rows = [
      ['Alice', 'Smith', 'alice@example.com'],
      ['Bob', 'Jones', 'bob@example.com'],
    ];
    const validated = validateVisualization(null, { columns, rows });
    assert.strictEqual(validated.enabled, false);
    assert.strictEqual(validated.reason, 'no_numeric_columns');
  });

  it('11. Applies row limits and handles null values cleanly', () => {
    const columns = ['item', 'value'];
    const rows = Array.from({ length: 1500 }, (_, i) => [`Item ${i}`, i % 5 === 0 ? null : i * 10]);

    const validated = validateVisualization(null, { columns, rows }, { maxRows: 1000 });
    assert.strictEqual(validated.enabled, true);
    assert.strictEqual(validated.row_count, 1000);
    assert.strictEqual(validated.is_truncated, true);
  });
});

