import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  Table2,
  Key,
  Link2,
  Sparkles,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  LayoutGrid,
  Network,
  Maximize2,
  Download,
  Info,
  Plus,
  Loader2,
  Database,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { DotLottieReact } from '@lottiefiles/dotlottie-react';
import { setSchema, setSchemaLoading, setSchemaError } from './store/schemaSlice';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export const SCHEMA_TABLES = [
  {
    id: 'query_history',
    name: 'query_history',
    rows: '4,820 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'user_id', type: 'int4', isFk: true, fkRef: 'users.id', isNullable: false },
      { name: 'connection_id', type: 'int4', isFk: true, fkRef: 'database_connections.id', isNullable: true },
      { name: 'prompt', type: 'text', isNullable: false },
      { name: 'generated_sql', type: 'text', isNullable: false },
      { name: 'execution_time_ms', type: 'int4', isNullable: true },
      { name: 'row_count', type: 'int4', isNullable: true },
      { name: 'is_favorite', type: 'bool', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 30, y: 30 }
  },
  {
    id: 'database_connections',
    name: 'database_connections',
    rows: '8 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'user_id', type: 'int4', isFk: true, fkRef: 'users.id', isNullable: false },
      { name: 'name', type: 'varchar', isNullable: false },
      { name: 'type', type: 'varchar', isNullable: false },
      { name: 'host', type: 'varchar', isNullable: true },
      { name: 'port', type: 'varchar', isNullable: true },
      { name: 'database_name', type: 'varchar', isNullable: false },
      { name: 'username', type: 'varchar', isNullable: true },
      { name: 'password', type: 'text', isNullable: true },
      { name: 'ssl', type: 'bool', isNullable: true },
      { name: 'pooling', type: 'bool', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true },
      { name: 'updated_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 360, y: 30 }
  },
  {
    id: 'users',
    name: 'users',
    rows: '1,420 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'google_id', type: 'varchar', isUnique: true, isNullable: true },
      { name: 'email', type: 'varchar', isUnique: true, isNullable: false },
      { name: 'name', type: 'varchar', isNullable: true },
      { name: 'picture', type: 'text', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true },
      { name: 'updated_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 710, y: 110 }
  },
  {
    id: 'orders',
    name: 'orders',
    rows: '14,200 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'customer_id', type: 'int4', isFk: true, fkRef: 'customers.id', isNullable: false },
      { name: 'total_amount', type: 'numeric', isNullable: false },
      { name: 'order_date', type: 'timestamptz', isNullable: true },
      { name: 'status', type: 'varchar', isNullable: true }
    ],
    defaultPos: { x: 30, y: 390 }
  },
  {
    id: 'customers',
    name: 'customers',
    rows: '6,800 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'company', type: 'varchar', isNullable: false },
      { name: 'email', type: 'varchar', isUnique: true, isNullable: true },
      { name: 'country', type: 'varchar', isNullable: false },
      { name: 'status', type: 'varchar', isNullable: true },
      { name: 'annual_contract_value', type: 'numeric', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 360, y: 460 }
  },
  {
    id: 'sales',
    name: 'sales',
    rows: '28,450 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'employee_id', type: 'int4', isFk: true, fkRef: 'employees.id', isNullable: true },
      { name: 'customer_id', type: 'int4', isFk: true, fkRef: 'customers.id', isNullable: true },
      { name: 'amount', type: 'numeric', isNullable: false },
      { name: 'region', type: 'varchar', isNullable: false },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 30, y: 610 }
  },
  {
    id: 'employees',
    name: 'employees',
    rows: '1,240 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'name', type: 'varchar', isNullable: false },
      { name: 'department', type: 'varchar', isFk: true, fkRef: 'departments.department_name', isNullable: true },
      { name: 'salary', type: 'numeric', isNullable: false },
      { name: 'hire_date', type: 'date', isNullable: false },
      { name: 'years_experience', type: 'numeric', isNullable: true },
      { name: 'location', type: 'varchar', isNullable: true }
    ],
    defaultPos: { x: 360, y: 770 }
  },
  {
    id: 'departments',
    name: 'departments',
    rows: '12 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'department_name', type: 'varchar', isUnique: true, isNullable: false },
      { name: 'budget', type: 'int8', isNullable: false },
      { name: 'head_id', type: 'int4', isNullable: true }
    ],
    defaultPos: { x: 710, y: 770 }
  },
  {
    id: 'support_tickets',
    name: 'support_tickets',
    rows: '3,120 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'customer_id', type: 'int4', isFk: true, fkRef: 'customers.id', isNullable: false },
      { name: 'priority', type: 'varchar', isNullable: true },
      { name: 'status', type: 'varchar', isNullable: true },
      { name: 'resolution_time_hrs', type: 'numeric', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 30, y: 880 }
  }
];

export const SCHEMA_RELATIONSHIPS = [
  { id: 'rel-1', fromTable: 'query_history', fromCol: 'user_id', toTable: 'users', toCol: 'id' },
  { id: 'rel-2', fromTable: 'query_history', fromCol: 'connection_id', toTable: 'database_connections', toCol: 'id' },
  { id: 'rel-3', fromTable: 'database_connections', fromCol: 'user_id', toTable: 'users', toCol: 'id' },
  { id: 'rel-4', fromTable: 'orders', fromCol: 'customer_id', toTable: 'customers', toCol: 'id' },
  { id: 'rel-5', fromTable: 'sales', fromCol: 'customer_id', toTable: 'customers', toCol: 'id' },
  { id: 'rel-6', fromTable: 'sales', fromCol: 'employee_id', toTable: 'employees', toCol: 'id' },
  { id: 'rel-7', fromTable: 'support_tickets', fromCol: 'customer_id', toTable: 'customers', toCol: 'id' },
  { id: 'rel-8', fromTable: 'employees', fromCol: 'department', toTable: 'departments', toCol: 'department_name' }
];

const CARD_WIDTH = 250;
const HEADER_HEIGHT = 44;
const ROW_HEIGHT = 27;

const SKELETON_DIAGRAM_CARDS = [
  {
    nameWidth: 'w-24',
    badgeWidth: 'w-12',
    x: 40,
    y: 50,
    columns: [
      { isPk: true, nameWidth: 'w-12', type: 'int4' },
      { isFk: true, nameWidth: 'w-24', type: 'int4' },
      { nameWidth: 'w-28', type: 'numeric' },
      { nameWidth: 'w-16', type: 'varchar' },
      { nameWidth: 'w-20', type: 'timestamptz' },
    ],
  },
  {
    nameWidth: 'w-28',
    badgeWidth: 'w-14',
    x: 360,
    y: 30,
    columns: [
      { isPk: true, nameWidth: 'w-12', type: 'int4' },
      { nameWidth: 'w-20', type: 'varchar' },
      { nameWidth: 'w-24', type: 'varchar' },
      { nameWidth: 'w-16', type: 'varchar' },
      { nameWidth: 'w-22', type: 'date' },
    ],
  },
  {
    nameWidth: 'w-20',
    badgeWidth: 'w-10',
    x: 360,
    y: 340,
    columns: [
      { isPk: true, nameWidth: 'w-12', type: 'int4' },
      { isFk: true, nameWidth: 'w-20', type: 'int4' },
      { isFk: true, nameWidth: 'w-24', type: 'int4' },
      { nameWidth: 'w-16', type: 'int4' },
      { nameWidth: 'w-20', type: 'numeric' },
    ],
  },
  {
    nameWidth: 'w-24',
    badgeWidth: 'w-12',
    x: 680,
    y: 120,
    columns: [
      { isPk: true, nameWidth: 'w-12', type: 'int4' },
      { nameWidth: 'w-24', type: 'varchar' },
      { nameWidth: 'w-20', type: 'varchar' },
      { nameWidth: 'w-16', type: 'numeric' },
      { nameWidth: 'w-14', type: 'int4' },
    ],
  },
];

function DiagramSkeleton({ connectedDb }) {
  return (
    <div
      className="relative flex-1 w-full rounded-2xl border border-slate-200/90 overflow-hidden bg-slate-50/70"
      style={{
        backgroundImage: 'radial-gradient(#cbd5e1 1.2px, transparent 1.2px)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* Skeleton SVG Connector Curves */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        <defs>
          <linearGradient id="skeleton-line-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#c084fc" stopOpacity="0.4" />
            <stop offset="50%" stopColor="#a855f7" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#818cf8" stopOpacity="0.4" />
          </linearGradient>
        </defs>
        {/* Table 0 -> Table 1 */}
        <path
          d="M 290 105 C 325 105, 325 85, 360 85"
          stroke="url(#skeleton-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          className="animate-dash"
          fill="none"
        />
        {/* Table 1 -> Table 2 */}
        <path
          d="M 485 190 C 485 250, 485 280, 485 340"
          stroke="url(#skeleton-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          className="animate-dash"
          fill="none"
        />
        {/* Table 2 -> Table 3 */}
        <path
          d="M 610 395 C 645 395, 645 175, 680 175"
          stroke="url(#skeleton-line-grad)"
          strokeWidth="2"
          strokeDasharray="4 4"
          className="animate-dash"
          fill="none"
        />
      </svg>

      {/* Shimmering Table Skeleton Cards */}
      {SKELETON_DIAGRAM_CARDS.map((card, idx) => (
        <div
          key={idx}
          className="absolute w-[250px] rounded-xl border border-slate-200/80 bg-white/90 shadow-md backdrop-blur-xs overflow-hidden pointer-events-none select-none transition-opacity duration-300"
          style={{ left: `${card.x}px`, top: `${card.y}px` }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded-md bg-purple-200/70 animate-pulse" />
              <div className={`h-3.5 bg-slate-200/80 rounded animate-shimmer ${card.nameWidth}`} />
            </div>
            <div className={`h-3 rounded-full bg-slate-200/60 animate-pulse ${card.badgeWidth}`} />
          </div>

          {/* Rows */}
          <div className="py-1">
            {card.columns.map((col, cIdx) => (
              <div
                key={cIdx}
                className="flex items-center justify-between px-3 h-[27px] border-b border-slate-50 last:border-b-0"
              >
                <div className="flex items-center gap-2">
                  {col.isPk ? (
                    <div className="w-2.5 h-2.5 rounded-full bg-amber-200 animate-pulse" />
                  ) : col.isFk ? (
                    <div className="w-2.5 h-2.5 rounded-full bg-purple-200 animate-pulse" />
                  ) : (
                    <div className="w-1.5 h-1.5 rotate-45 rounded-[0.5px] bg-slate-200 animate-pulse" />
                  )}
                  <div
                    className={`h-2.5 rounded bg-slate-200/70 animate-shimmer ${col.nameWidth}`}
                  />
                </div>
                <span className="font-mono text-[10.5px] text-slate-300">
                  {col.type}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Centered Floating Status Card */}
      <div className="absolute inset-0 flex items-center justify-center p-4 z-20 pointer-events-none">
        <div className="bg-white/95 backdrop-blur-md border border-purple-100/90 shadow-2xl shadow-purple-900/10 rounded-2xl p-6 sm:p-7 max-w-sm w-full text-center pointer-events-auto">
          <div className="relative mx-auto w-14 h-14 mb-3.5 flex items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-purple-100 animate-ping opacity-60" />
            <div className="relative w-12 h-12 rounded-full bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-purple-200">
              <Database size={22} className="animate-pulse" />
            </div>
          </div>
          <h3 className="text-[16px] font-bold text-slate-900 tracking-tight">
            Extracting Database Schema
          </h3>
          <p className="text-[12.5px] text-slate-500 mt-1.5 leading-relaxed">
            Connecting to{' '}
            <span className="font-semibold text-purple-700">
              {connectedDb?.name || 'database'}
            </span>{' '}
            via MCP server to map tables, columns, types & foreign keys...
          </p>

          {/* Shimmer progress bar */}
          <div className="w-full bg-slate-100 h-1.5 rounded-full mt-4 overflow-hidden relative">
            <div className="h-full bg-gradient-to-r from-purple-500 via-indigo-500 to-purple-600 rounded-full w-2/5 animate-[pulse_1s_ease-in-out_infinite]" />
          </div>

          <div className="mt-3 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-400">
            <Loader2 size={11} className="animate-spin text-purple-500" />
            <span>Reflecting schema via MCP server</span>
          </div>
        </div>
      </div>

      {/* Bottom-left Legend skeleton */}
      <div className="absolute bottom-3 left-3 z-30 bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-xl px-3 py-1.5 shadow-sm text-[11px] text-slate-400 flex items-center gap-4 pointer-events-none">
        <div className="flex items-center gap-1.5">
          <Key size={12} className="text-amber-400 opacity-60" />
          <span>Primary Key</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Link2 size={12} className="text-purple-400 opacity-60" />
          <span>Foreign Key</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Sparkles size={12} className="text-indigo-400 opacity-60" />
          <span>Unique</span>
        </div>
      </div>
    </div>
  );
}

function GridSkeleton({ connectedDb }) {
  return (
    <div className="flex-1 overflow-y-auto pr-1">
      {/* Top Banner Notice */}
      <div className="mb-4 p-3 rounded-xl bg-purple-50/70 border border-purple-100 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Loader2 size={15} className="animate-spin text-purple-600" />
          <span className="text-[13px] font-medium text-purple-900">
            Extracting schema for{' '}
            <span className="font-semibold">{connectedDb?.name || 'database'}</span>...
          </span>
        </div>
        <span className="text-[11px] font-mono text-purple-600">MCP Reflect</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-8">
        {[...Array(6)].map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs overflow-hidden"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded bg-purple-200/70 animate-pulse" />
                <div
                  className="h-4 bg-slate-200/80 rounded animate-shimmer"
                  style={{ width: `${80 + (idx % 3) * 25}px` }}
                />
              </div>
              <div className="h-3.5 w-12 bg-slate-100 rounded-full animate-pulse" />
            </div>
            <div className="mt-3 space-y-2">
              {[...Array(5)].map((_, cIdx) => (
                <div
                  key={cIdx}
                  className="flex items-center justify-between text-[12px] py-1 px-2 rounded-lg"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-2.5 h-2.5 rounded-full ${
                        cIdx === 0
                          ? 'bg-amber-200'
                          : cIdx === 1
                          ? 'bg-purple-200'
                          : 'bg-slate-200'
                      } animate-pulse`}
                    />
                    <div
                      className="h-3 bg-slate-200/60 rounded animate-shimmer"
                      style={{ width: `${65 + (cIdx % 4) * 20}px` }}
                    />
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded w-10 animate-pulse" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Transforms raw live schema into visual node models.
 */
export function transformMcpTables(rawTables) {
  if (!Array.isArray(rawTables) || rawTables.length === 0) return null;

  // Build mapping of table names
  const allTableNames = rawTables.map((t) => t.table_name || t.name || t.id || '');

  return rawTables.map((tbl, index) => {
    const tableName = tbl.table_name || tbl.name || tbl.id || `table_${index + 1}`;

    const fks = Array.isArray(tbl.foreign_keys) ? tbl.foreign_keys : [];
    const fkLookup = {};
    fks.forEach((fk) => {
      const fromCols = fk.constrained_columns || [];
      const toTable = fk.referred_table;
      const toCols = fk.referred_columns || [];
      fromCols.forEach((fc, idx) => {
        fkLookup[fc] = `${toTable}.${toCols[idx] || 'id'}`;
      });
    });

    const pks = new Set(
      Array.isArray(tbl.primary_keys)
        ? tbl.primary_keys
        : (tbl.primary_key
            ? (Array.isArray(tbl.primary_key) ? tbl.primary_key : [tbl.primary_key])
            : [])
    );

    const rawCols = Array.isArray(tbl.columns) ? tbl.columns : [];

    // Infer foreign keys if not explicit in DDL
    rawCols.forEach((c) => {
      const colName = typeof c === 'string' ? c : (c.name || '');
      if (!fkLookup[colName] && colName.endsWith('_id') && colName !== 'id') {
        const prefix = colName.replace(/_id$/, '');
        const matchedTbl = allTableNames.find(
          (tn) =>
            tn !== tableName &&
            (tn.toLowerCase() === prefix.toLowerCase() ||
              tn.toLowerCase() === `${prefix.toLowerCase()}s` ||
              tn.toLowerCase() === `${prefix.toLowerCase()}es` ||
              tn.toLowerCase().endsWith(prefix.toLowerCase()))
        );
        if (matchedTbl) {
          fkLookup[colName] = `${matchedTbl}.${colName}`;
        }
      }
    });

    const visualColumns = rawCols.map((c) => {
      const colName = typeof c === 'string' ? c : (c.name || 'column');
      const isPk = Boolean(c.primary_key || c.isPk || pks.has(colName));
      const isFk = Boolean(c.isFk || fkLookup[colName]);
      const fkRef = c.fkRef || fkLookup[colName] || null;
      return {
        name: colName,
        type: (c.type || 'varchar').toLowerCase(),
        isPk,
        isFk,
        fkRef,
        isNullable: c.nullable !== false && !c.isPk,
        isUnique: Boolean(c.unique || c.isUnique),
      };
    });

    const rowCount = tbl.table_stats?.row_count;
    const rowsStr = rowCount !== null && rowCount !== undefined
      ? `${Number(rowCount).toLocaleString()} rows`
      : `${visualColumns.length} columns`;

    return {
      id: tableName,
      name: tableName,
      rows: rowsStr,
      columns: visualColumns,
    };
  });
}

export function transformMcpRelationships(rawRels, parsedTables = []) {
  const rels = [];
  const relSet = new Set();

  if (Array.isArray(rawRels)) {
    rawRels.forEach((rel, index) => {
      const fromTable = rel.source_table || rel.from_table || rel.table || '';
      const toTable = rel.target_table || rel.to_table || rel.referred_table || '';
      const fromCols = rel.from_columns || rel.constrained_columns || [];
      const toCols = rel.to_columns || rel.referred_columns || [];

      if (fromTable && toTable) {
        const fromCol = fromCols[0] || 'id';
        const toCol = toCols[0] || 'id';
        const key = `${fromTable}:${fromCol}->${toTable}:${toCol}`;
        if (!relSet.has(key)) {
          relSet.add(key);
          rels.push({
            id: `rel-live-${index + 1}`,
            fromTable,
            fromCol,
            toTable,
            toCol,
          });
        }
      }
    });
  }

  // Also extract relationships directly from parsedTables (handles explicit FKs and inferred FKs)
  if (Array.isArray(parsedTables)) {
    parsedTables.forEach((tbl) => {
      (tbl.columns || []).forEach((col) => {
        if (col.isFk && col.fkRef) {
          const [targetTbl, targetCol] = col.fkRef.split('.');
          if (targetTbl) {
            const key = `${tbl.name}:${col.name}->${targetTbl}:${targetCol || 'id'}`;
            if (!relSet.has(key)) {
              relSet.add(key);
              rels.push({
                id: `rel-fk-${rels.length + 1}`,
                fromTable: tbl.name,
                fromCol: col.name,
                toTable: targetTbl,
                toCol: targetCol || 'id',
              });
            }
          }
        }
      });
    });
  }

  return rels;
}

/**
 * Calculates a clean 3-column waterfall layout where cards never overlap.
 */
function calculateTablePositions(tables) {
  const layout = {};
  if (!Array.isArray(tables) || tables.length === 0) return layout;

  const COLUMNS = 3;
  const HORIZONTAL_SPACING = 350;
  const START_X = 30;
  const START_Y = 30;
  const colBottoms = [START_Y, START_Y, START_Y];

  tables.forEach((tbl) => {
    let targetCol = 0;
    for (let c = 1; c < COLUMNS; c++) {
      if (colBottoms[c] < colBottoms[targetCol]) {
        targetCol = c;
      }
    }

    const x = START_X + targetCol * HORIZONTAL_SPACING;
    const y = colBottoms[targetCol];
    layout[tbl.id] = { x, y };

    const colCount = tbl.columns?.length || 4;
    const cardHeight = HEADER_HEIGHT + colCount * ROW_HEIGHT + 36;
    colBottoms[targetCol] += cardHeight;
  });

  return layout;
}

export default function SchemaVisualizer({ connectedDb, activeUser, onConnectDatabase, isLoading: propLoading }) {
  const dispatch = useDispatch();
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

  const [viewMode, setViewMode] = useState('diagram'); // 'diagram' | 'grid'

  const connId = connectedDb?.id || connectedDb?.dbId;
  const cleanConnId = connId ? String(connId).replace(/^conn-/, '') : null;

  // Retrieve cached schema for this connection directly from Redux
  const reduxCachedSchema = useSelector((state) =>
    cleanConnId ? state.schema?.byConnectionId?.[cleanConnId] : null
  );
  const reduxSchemaLoading = useSelector((state) => state.schema?.loading);
  const reduxSchemaError = useSelector((state) => state.schema?.error);

  const [internalLoading, setInternalLoading] = useState(false);
  const [schemaError, setLocalSchemaError] = useState(null);
  const [liveTables, setLiveTables] = useState(() => reduxCachedSchema?.tables || null);
  const [liveRelationships, setLiveRelationships] = useState(() => reduxCachedSchema?.relationships || null);
  const inFlightAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (inFlightAbortRef.current) {
        inFlightAbortRef.current.abort();
        inFlightAbortRef.current = null;
      }
    };
  }, []);

  // Sync liveTables, liveRelationships, and error whenever Redux schema state updates
  useEffect(() => {
    if (reduxCachedSchema && Array.isArray(reduxCachedSchema.tables)) {
      setLiveTables(reduxCachedSchema.tables);
      setLiveRelationships(reduxCachedSchema.relationships || []);
      setLocalSchemaError(null);
    }
  }, [reduxCachedSchema]);

  useEffect(() => {
    if (reduxSchemaError && !reduxSchemaLoading) {
      setLocalSchemaError(reduxSchemaError);
    }
  }, [reduxSchemaError, reduxSchemaLoading]);

  // Is schema currently loading? Never stay loading if an error was recorded.
  const activeError = schemaError || (!reduxSchemaLoading ? reduxSchemaError : null);
  const isSchemaLoading = Boolean(
    connectedDb &&
    !activeError &&
    (
      propLoading ||
      reduxSchemaLoading ||
      internalLoading ||
      (!reduxCachedSchema && liveTables === null)
    )
  );

  // Active tables & relationships: strictly live extracted schema when connected to a database
  const displayTables = connectedDb ? (liveTables || []) : SCHEMA_TABLES;
  const displayRelationships = connectedDb ? (liveRelationships || []) : SCHEMA_RELATIONSHIPS;

  const [positions, setPositions] = useState(() => calculateTablePositions(SCHEMA_TABLES));

  const [hoveredTable, setHoveredTable] = useState(null);
  const [hoveredRel, setHoveredRel] = useState(null);
  const [copiedSql, setCopiedSql] = useState(false);

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 40, y: 20 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0 });

  // Dragging node state
  const [draggingNode, setDraggingNode] = useState(null);
  const dragStartRef = useRef({ x: 0, y: 0, nodeX: 0, nodeY: 0 });

  const containerRef = useRef(null);

  // Update layout positions cleanly when display tables change
  useEffect(() => {
    if (displayTables && displayTables.length > 0) {
      setPositions((prev) => {
        const currentIds = Object.keys(prev);
        const hasAll = displayTables.every((t) => currentIds.includes(t.id));
        if (!hasAll || currentIds.length !== displayTables.length) {
          return calculateTablePositions(displayTables);
        }
        return prev;
      });
    }
  }, [displayTables]);

  // Shared schema fetch helper with AbortController + timeout (prevents infinite pending state)
  const executeSchemaFetch = useCallback(async ({ force = false } = {}) => {
    if (!connectedDb) return;

    if (inFlightAbortRef.current) {
      inFlightAbortRef.current.abort();
    }

    const controller = new AbortController();
    inFlightAbortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(new Error('Schema extraction timed out after 45 seconds.')), 45000);

    try {
      if (isMountedRef.current) {
        setLocalSchemaError(null);
        setInternalLoading(true);
      }
      dispatch(setSchemaLoading(true));

      const url = cleanConnId
        ? `${API_URL}/api/schema/fetch_schema?connectionId=${cleanConnId}`
        : `${API_URL}/api/schema/fetch_schema`;

      const headers = { 'Content-Type': 'application/json' };
      const uId = activeUser?.id || connectedDb.userId || connectedDb.user_id;
      if (uId) headers['x-user-id'] = String(uId);

      const res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers,
        signal: controller.signal,
      });

      const json = await res.json().catch(() => null);

      if (!res.ok) {
        const msg = json?.message || json?.error || `Schema extraction failed (HTTP ${res.status})`;
        throw new Error(msg);
      }

      const extractionErr = json?.error || json?.data?.error;
      const isLive = json?.data?.is_live;

      if (isLive === false && extractionErr) {
        throw new Error(extractionErr);
      }

      const rawTables = json?.data?.tables || json?.tables || [];
      const rawRels = json?.data?.relationships || json?.relationships || [];

      const parsedTables = transformMcpTables(rawTables) || [];
      const parsedRels = transformMcpRelationships(rawRels, parsedTables) || [];

      if (isMountedRef.current) {
        setLiveTables(parsedTables);
        setLiveRelationships(parsedRels);
        setPositions(calculateTablePositions(parsedTables));
        setLocalSchemaError(null);
      }

      if (cleanConnId) {
        dispatch(
          setSchema({
            connectionId: cleanConnId,
            tables: parsedTables,
            relationships: parsedRels,
            rawTables,
            rawRels,
            isLive: Boolean(isLive !== false),
          })
        );
      }
    } catch (err) {
      if (err?.name === 'AbortError' && !force && !isMountedRef.current) {
        // Component unmounted: always clear Redux loading so it never gets stuck
        dispatch(setSchemaLoading(false));
        return;
      }
      const message =
        err?.name === 'AbortError'
          ? 'Schema extraction timed out. Please verify the database and MCP server are reachable and retry.'
          : err?.message || 'Failed to extract database schema.';
      if (isMountedRef.current) {
        setLocalSchemaError(message);
        setLiveTables([]);
        setLiveRelationships([]);
      }
      dispatch(setSchemaError(message));
    } finally {
      clearTimeout(timeoutId);
      if (inFlightAbortRef.current === controller) {
        inFlightAbortRef.current = null;
      }
      if (isMountedRef.current) {
        setInternalLoading(false);
      }
      dispatch(setSchemaLoading(false));
    }
  }, [connectedDb, cleanConnId, activeUser, dispatch]);

  // Fetch live schema when connected to a database (ONLY if not already cached or already loading!)
  useEffect(() => {
    if (!connectedDb) {
      setLiveTables(null);
      setLiveRelationships(null);
      setLocalSchemaError(null);
      return;
    }

    // If already cached in Redux (including verified empty databases), no need to re-fetch
    if (reduxCachedSchema && Array.isArray(reduxCachedSchema.tables) && (reduxCachedSchema.tables.length > 0 || reduxCachedSchema.isLive)) {
      return;
    }

    // If WorkspacePage already kicked off schema extraction, wait for it instead of duplicating
    if (reduxSchemaLoading) {
      return;
    }

    executeSchemaFetch();
    // Intentionally omit reduxCachedSchema / reduxSchemaLoading to avoid duplicate or looping fetches
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanConnId]);

  // Refresh schema on demand
  const handleRefreshSchema = () => {
    if (!connectedDb || isSchemaLoading) return;
    executeSchemaFetch({ force: true });
  };

  // Reset to auto layout
  const handleAutoLayout = () => {
    setPositions(calculateTablePositions(displayTables));
    setPan({ x: 40, y: 20 });
    setZoom(1);
  };

  // Zoom helpers
  const handleZoomIn = () => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)));
  const handleZoomOut = () => setZoom((z) => Math.max(0.45, +(z - 0.15).toFixed(2)));
  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 40, y: 20 });
  };

  // Copy Schema SQL
  const handleCopySql = () => {
    let sql = '';
    if (displayTables && displayTables.length > 0) {
      sql = displayTables
        .map((t) => {
          const cols = t.columns
            .map((c) => {
              let line = `  ${c.name} ${c.type.toUpperCase()}`;
              if (c.isPk) line += ' PRIMARY KEY';
              if (!c.isNullable && !c.isPk) line += ' NOT NULL';
              if (c.isFk && c.fkRef) line += ` REFERENCES ${c.fkRef}`;
              return line;
            })
            .join(',\n');
          return `CREATE TABLE ${t.name} (\n${cols}\n);`;
        })
        .join('\n\n');
    }

    if (!sql) {
      sql = `-- AskDB Database Schema
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  google_id VARCHAR(255) UNIQUE,
  email VARCHAR(255) UNIQUE NOT NULL,
  name VARCHAR(255),
  picture TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE database_connections (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  type VARCHAR(50) NOT NULL,
  host VARCHAR(255),
  port VARCHAR(20),
  database_name VARCHAR(255) NOT NULL,
  username VARCHAR(255),
  password TEXT,
  ssl BOOLEAN DEFAULT TRUE,
  pooling BOOLEAN DEFAULT TRUE
);

CREATE TABLE query_history (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE CASCADE,
  connection_id INT REFERENCES database_connections(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL,
  generated_sql TEXT NOT NULL,
  execution_time_ms INT,
  row_count INT,
  is_favorite BOOLEAN DEFAULT FALSE
);`;
    }

    navigator.clipboard.writeText(sql);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  // Node Drag handlers
  const handleNodeMouseDown = (e, tableId) => {
    e.stopPropagation();
    const current = positions[tableId] || { x: 0, y: 0 };
    setDraggingNode(tableId);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      nodeX: current.x,
      nodeY: current.y,
    };
  };

  // Canvas Pan handlers
  const handleCanvasMouseDown = (e) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX - pan.x,
      y: e.clientY - pan.y,
    };
  };

  const handleMouseMove = useCallback(
    (e) => {
      if (draggingNode) {
        const dx = (e.clientX - dragStartRef.current.x) / zoom;
        const dy = (e.clientY - dragStartRef.current.y) / zoom;
        setPositions((prev) => ({
          ...prev,
          [draggingNode]: {
            x: Math.round(dragStartRef.current.nodeX + dx),
            y: Math.round(dragStartRef.current.nodeY + dy),
          },
        }));
      } else if (isPanning) {
        setPan({
          x: e.clientX - panStartRef.current.x,
          y: e.clientY - panStartRef.current.y,
        });
      }
    },
    [draggingNode, isPanning, zoom]
  );

  const handleMouseUp = useCallback(() => {
    if (draggingNode) setDraggingNode(null);
    if (isPanning) setIsPanning(false);
  }, [draggingNode, isPanning]);

  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  // Wheel zoom handler
  const handleWheel = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      e.preventDefault();
      const zoomDelta = e.deltaY > 0 ? -0.08 : 0.08;
      setZoom((z) => Math.min(1.8, Math.max(0.45, +(z + zoomDelta).toFixed(2))));
    } else {
      setPan((p) => ({
        x: p.x - e.deltaX,
        y: p.y - e.deltaY,
      }));
    }
  };

  // Helper to calculate relationship anchor point
  const getColAnchor = (tableId, colName, isTarget = false, otherTableId = null) => {
    const table = displayTables.find((t) => t.id === tableId || t.name === tableId);
    const pos = positions[tableId] || (table && positions[table.id]) || { x: 0, y: 0 };
    if (!table) return { x: pos.x, y: pos.y };

    const colIdx = table.columns.findIndex((c) => c.name === colName);
    const validIdx = colIdx >= 0 ? colIdx : 0;
    const y = pos.y + HEADER_HEIGHT + validIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

    const otherPos = otherTableId ? positions[otherTableId] || { x: 0, y: 0 } : null;
    let attachRight = true;
    if (otherPos) {
      if (isTarget) {
        attachRight = otherPos.x > pos.x + CARD_WIDTH;
      } else {
        attachRight = otherPos.x >= pos.x;
      }
    }

    const x = attachRight ? pos.x + CARD_WIDTH : pos.x;
    return { x, y, attachRight };
  };

  // Calculate canvas bounding box for minimap
  const allX = Object.values(positions).map((p) => p.x);
  const allY = Object.values(positions).map((p) => p.y);
  const minCanvasX = allX.length > 0 ? Math.min(0, ...allX) - 40 : -40;
  const maxCanvasX = allX.length > 0 ? Math.max(1050, ...allX) + CARD_WIDTH + 60 : 1200;
  const minCanvasY = allY.length > 0 ? Math.min(0, ...allY) - 40 : -40;
  const maxCanvasY = allY.length > 0 ? Math.max(1050, ...allY) + 400 : 1200;
  const boundsWidth = Math.max(800, maxCanvasX - minCanvasX);
  const boundsHeight = Math.max(600, maxCanvasY - minCanvasY);

  // Empty state when user has not connected to any database yet
  if (!connectedDb) {
    return (
      <div className="w-full flex flex-col h-[calc(100vh-140px)] min-h-[640px] select-none">
        {/* Top Controls & Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0 px-1 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-[22px] font-extrabold tracking-tight text-slate-900 leading-none">
                Schema Explorer
              </h2>
            </div>
            <p className="text-[13px] text-slate-500 mt-1">
              Interactive database entity-relationship visualizer.
            </p>
          </div>
        </div>

        {/* Empty state: No database connected with recolored No connection lottie */}
        <div className="flex-1 flex flex-col items-center justify-center text-center -mt-8 sm:-mt-14 pb-8 mx-auto">
          <div
            className="w-[320px] h-[260px] sm:w-[420px] sm:h-[320px] flex items-center justify-center mx-auto"
            aria-label="No database connected illustration"
          >
            <DotLottieReact
              src="/animations/No connection.lottie"
              autoplay={!prefersReducedMotion}
              loop={!prefersReducedMotion}
              renderConfig={{
                autoResize: true,
                devicePixelRatio:
                  typeof window !== 'undefined'
                    ? Math.max(window.devicePixelRatio || 1, 2)
                    : 2,
              }}
              className="w-full h-full object-contain pointer-events-none"
            />
          </div>
          <h3 className="text-[20px] sm:text-[22px] font-bold text-slate-900 mt-2 sm:mt-3 tracking-tight">
            No database connected yet
          </h3>
          <p className="mt-2 text-[14px] text-slate-500 max-w-md mx-auto leading-relaxed">
            Connect to a database first to explore its schema, view entity relationships, and inspect tables.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col h-[calc(100vh-140px)] min-h-[640px] select-none">
      {/* ------------------------------------------------------------- */}
      {/* TOP CONTROLS & TOOLBAR                                        */}
      {/* ------------------------------------------------------------- */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0 px-1">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-[22px] font-extrabold tracking-tight text-slate-900 leading-none">
              Schema Explorer
            </h2>
            {isSchemaLoading ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200/70 animate-pulse">
                <Loader2 size={11} className="animate-spin text-purple-600" />
                <span>Extracting Schema...</span>
              </span>
            ) : (
              <span className="text-[11px] font-bold tracking-wide uppercase px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200/70">
                {displayTables.length} Tables
              </span>
            )}
          </div>
          <p className="text-[13px] text-slate-500 mt-1">
            {isSchemaLoading
              ? `Extracting live database schema for ${connectedDb?.name || 'database'} (${connectedDb?.type || 'PostgreSQL'})...`
              : connectedDb
              ? `Visualizing database schema for ${connectedDb.name || 'AskDB'} (${connectedDb.type || 'PostgreSQL'})`
              : 'Interactive database entity-relationship visualizer.'}
          </p>
        </div>

        {/* Toolbar actions */}
        <div className="flex items-center gap-2">
          {/* Refresh Schema button */}
          {connectedDb && (
            <button
              type="button"
              onClick={handleRefreshSchema}
              disabled={isSchemaLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
              title="Sync live schema from database"
            >
              <RefreshCw size={13} className={`text-slate-500 ${isSchemaLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{isSchemaLoading ? 'Syncing...' : 'Sync Schema'}</span>
            </button>
          )}

          {/* View mode toggle */}
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] font-bold transition-all cursor-pointer ${
                viewMode === 'diagram'
                  ? 'bg-white text-purple-700 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Network size={14} />
              <span>Visualizer</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] font-bold transition-all cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white text-purple-700 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <LayoutGrid size={14} />
              <span>Grid</span>
            </button>
          </div>

          {/* Copy SQL button */}
          <button
            type="button"
            onClick={handleCopySql}
            disabled={isSchemaLoading || displayTables.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {copiedSql ? (
              <>
                <Check size={14} className="text-emerald-600" />
                <span className="text-emerald-700 font-bold">Copied SQL</span>
              </>
            ) : (
              <>
                <Copy size={14} className="text-slate-500" />
                <span>Copy as SQL</span>
              </>
            )}
          </button>

          {/* Auto layout button */}
          {viewMode === 'diagram' && (
            <button
              type="button"
              onClick={handleAutoLayout}
              disabled={isSchemaLoading || displayTables.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
              title="Reset table positions and alignment"
            >
              <RotateCcw size={13} className="text-slate-500" />
              <span>Auto Layout</span>
            </button>
          )}

          {/* Zoom controls */}
          {viewMode === 'diagram' && (
            <div className="hidden sm:inline-flex items-center rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={isSchemaLoading}
                className="px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 border-r border-slate-100 cursor-pointer disabled:opacity-50"
                title="Zoom Out"
              >
                <ZoomOut size={14} />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                disabled={isSchemaLoading}
                className="px-2.5 py-1.5 hover:bg-slate-50 text-[11.5px] font-mono font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                title="Reset Zoom"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={isSchemaLoading}
                className="px-2.5 py-1.5 hover:bg-slate-50 text-slate-600 border-l border-slate-100 cursor-pointer disabled:opacity-50"
                title="Zoom In"
              >
                <ZoomIn size={14} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* MAIN VIEW CONTENT: SKELETON / EMPTY STATE / LIVE VISUALIZER   */}
      {/* ------------------------------------------------------------- */}
      {isSchemaLoading ? (
        viewMode === 'diagram' ? (
          <DiagramSkeleton connectedDb={connectedDb} />
        ) : (
          <GridSkeleton connectedDb={connectedDb} />
        )
      ) : activeError ? (
        <div className="relative flex-1 w-full rounded-2xl border border-rose-200/80 overflow-hidden bg-rose-50/30 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-white border border-rose-200 flex items-center justify-center text-rose-500 mb-3 shadow-xs">
            <AlertCircle size={24} />
          </div>
          <h3 className="text-[16px] font-bold text-slate-900">Schema Extraction Failed</h3>
          <p className="text-[13px] text-slate-600 max-w-md mt-1.5 leading-relaxed">
            {activeError}
          </p>
          <button
            type="button"
            onClick={handleRefreshSchema}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-[12.5px] font-semibold text-white shadow-xs transition-colors cursor-pointer"
          >
            <RefreshCw size={13} />
            <span>Retry Extraction</span>
          </button>
        </div>
      ) : displayTables.length === 0 ? (
        <div className="relative flex-1 w-full rounded-2xl border border-slate-200/90 overflow-hidden bg-slate-50/70 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 mb-3 shadow-xs">
            <Table2 size={24} className="text-purple-600" />
          </div>
          <h3 className="text-[16px] font-bold text-slate-800">No tables discovered</h3>
          <p className="text-[13px] text-slate-500 max-w-sm mt-1 leading-relaxed">
            No tables were discovered in {connectedDb?.name || 'this database'}. Check database permissions or click Sync to retry.
          </p>
          <button
            type="button"
            onClick={handleRefreshSchema}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-semibold text-slate-700 shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw size={13} className="text-purple-600" />
            <span>Sync Schema</span>
          </button>
        </div>
      ) : viewMode === 'diagram' ? (
        <div
          ref={containerRef}
          onMouseDown={handleCanvasMouseDown}
          onWheel={handleWheel}
          className={`relative flex-1 w-full rounded-2xl border border-slate-200/90 overflow-hidden bg-slate-50/70 ${
            isPanning ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          style={{
            backgroundImage: `radial-gradient(#cbd5e1 1.2px, transparent 1.2px)`,
            backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        >
          {/* Draggable & Scalable World Layer */}
          <div
            className="absolute top-0 left-0 w-full h-full origin-top-left pointer-events-none"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            {/* SVG Relationship Connector Lines */}
            <svg
              className="absolute top-0 left-0 overflow-visible pointer-events-none"
              style={{ width: boundsWidth, height: boundsHeight }}
            >
              <defs>
                <linearGradient id="activeRelGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#a855f7" />
                  <stop offset="100%" stopColor="#6366f1" />
                </linearGradient>
                <filter id="lineGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow
                    dx="0"
                    dy="1"
                    stdDeviation="2"
                    floodColor="#9333ea"
                    floodOpacity="0.25"
                  />
                </filter>
              </defs>

              {displayRelationships.map((rel) => {
                const sourceAnchor = getColAnchor(rel.fromTable, rel.fromCol, false, rel.toTable);
                const targetAnchor = getColAnchor(rel.toTable, rel.toCol, true, rel.fromTable);

                const x1 = sourceAnchor.x;
                const y1 = sourceAnchor.y;
                const x2 = targetAnchor.x;
                const y2 = targetAnchor.y;

                // Determine curvature
                const dx = Math.abs(x2 - x1);
                const cxOffset = Math.max(45, dx * 0.45);
                const cx1 = sourceAnchor.attachRight ? x1 + cxOffset : x1 - cxOffset;
                const cx2 = targetAnchor.attachRight ? x2 + cxOffset : x2 - cxOffset;
                const pathData = `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`;

                const isConnected =
                  hoveredTable === rel.fromTable ||
                  hoveredTable === rel.toTable ||
                  hoveredRel === rel.id;

                return (
                  <g
                    key={rel.id}
                    className="pointer-events-auto cursor-pointer transition-opacity"
                    onMouseEnter={() => setHoveredRel(rel.id)}
                    onMouseLeave={() => setHoveredRel(null)}
                  >
                    {/* Wider invisible hit area for easy hover */}
                    <path
                      d={pathData}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="16"
                    />

                    {/* Visible line */}
                    <path
                      d={pathData}
                      fill="none"
                      stroke={isConnected ? 'url(#activeRelGrad)' : '#cbd5e1'}
                      strokeWidth={isConnected ? '2.5' : '1.8'}
                      strokeDasharray={isConnected ? 'none' : '4 3'}
                      filter={isConnected ? 'url(#lineGlow)' : undefined}
                      className="transition-all duration-200"
                    />

                    {/* Source anchor dot */}
                    <circle
                      cx={x1}
                      cy={y1}
                      r={isConnected ? 4 : 3}
                      fill={isConnected ? '#a855f7' : '#94a3b8'}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />

                    {/* Target anchor dot */}
                    <circle
                      cx={x2}
                      cy={y2}
                      r={isConnected ? 4 : 3}
                      fill={isConnected ? '#6366f1' : '#94a3b8'}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>

            {/* Table Nodes */}
            {displayTables.map((table) => {
              const pos = positions[table.id] || { x: 0, y: 0 };
              const isHovered = hoveredTable === table.id;
              const isConnectedToHover =
                hoveredTable &&
                displayRelationships.some(
                  (r) =>
                    (r.fromTable === hoveredTable && r.toTable === table.id) ||
                    (r.toTable === hoveredTable && r.fromTable === table.id)
                );

              const isRelHovered =
                hoveredRel &&
                displayRelationships.some(
                  (r) =>
                    r.id === hoveredRel &&
                    (r.fromTable === table.id || r.toTable === table.id)
                );

              const isHighlighted = isHovered || isConnectedToHover || isRelHovered;

              return (
                <div
                  key={table.id}
                  style={{
                    transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                    width: `${CARD_WIDTH}px`,
                  }}
                  onMouseEnter={() => setHoveredTable(table.id)}
                  onMouseLeave={() => setHoveredTable(null)}
                  className={`absolute top-0 left-0 rounded-2xl bg-white transition-all duration-150 pointer-events-auto ${
                    isHighlighted
                      ? 'border-2 border-purple-500 shadow-lg ring-4 ring-purple-100/60 z-20'
                      : 'border border-slate-200/90 shadow-2xs hover:shadow-md z-10'
                  }`}
                >
                  {/* Table Card Header (Draggable Handle) */}
                  <div
                    onMouseDown={(e) => handleNodeMouseDown(e, table.id)}
                    className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 cursor-move bg-slate-50/60 hover:bg-purple-50/40 rounded-t-2xl transition-colors"
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Table2 size={15} className="text-purple-600 shrink-0" />
                      <span className="font-bold text-[13px] text-slate-900 truncate">
                        {table.name}
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">
                      {table.rows}
                    </span>
                  </div>

                  {/* Table Column Rows */}
                  <div className="py-1 px-1">
                    {table.columns.map((col, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between text-[11.5px] px-2.5 py-1 rounded-md hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center gap-2 truncate pr-2">
                          {/* Column Attribute Icon */}
                          {col.isPk ? (
                            <Key
                              size={11}
                              className="text-amber-500 shrink-0"
                              title="Primary Key"
                            />
                          ) : col.isFk ? (
                            <Link2
                              size={11}
                              className="text-purple-500 shrink-0"
                              title={`Foreign Key: ${col.fkRef}`}
                            />
                          ) : col.isUnique ? (
                            <Sparkles
                              size={11}
                              className="text-indigo-400 shrink-0"
                              title="Unique Constraint"
                            />
                          ) : !col.isNullable ? (
                            <span
                              className="w-1.5 h-1.5 rotate-45 bg-slate-400 rounded-[0.5px] shrink-0"
                              title="Non-Nullable"
                            />
                          ) : (
                            <span
                              className="w-1.5 h-1.5 rotate-45 border border-slate-300 rounded-[0.5px] shrink-0"
                              title="Nullable"
                            />
                          )}

                          <span className="font-mono text-slate-700 truncate font-medium">
                            {col.name}
                          </span>
                        </div>

                        <span className="font-mono text-[10.5px] text-slate-400 shrink-0">
                          {col.type}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* --------------------------------------------------------- */}
          {/* BOTTOM-LEFT: LEGEND                                       */}
          {/* --------------------------------------------------------- */}
          <div className="absolute bottom-3 left-3 z-30 bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-xl px-3 py-1.5 shadow-sm text-[11px] text-slate-600 flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <Key size={12} className="text-amber-500" />
              <span>Primary Key</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Link2 size={12} className="text-purple-500" />
              <span>Foreign Key</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Sparkles size={12} className="text-indigo-400" />
              <span>Unique</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rotate-45 bg-slate-400 rounded-[0.5px]" />
              <span>Non-Nullable</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rotate-45 border border-slate-300 rounded-[0.5px]" />
              <span>Nullable</span>
            </div>
          </div>

          {/* --------------------------------------------------------- */}
          {/* BOTTOM-RIGHT: MINIMAP (Matching Supabase's Visualizer)    */}
          {/* --------------------------------------------------------- */}
          <div className="hidden sm:block absolute bottom-3 right-3 z-30 bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-xl p-2 shadow-sm w-[150px] h-[100px] overflow-hidden">
            <div className="relative w-full h-full bg-slate-100/60 rounded border border-slate-200/50">
              {/* Scaled node representations */}
              {displayTables.map((table) => {
                const pos = positions[table.id] || { x: 0, y: 0 };
                const scaleX = 135 / boundsWidth;
                const scaleY = 85 / boundsHeight;
                const miniX = (pos.x - minCanvasX) * scaleX;
                const miniY = (pos.y - minCanvasY) * scaleY;
                const miniW = CARD_WIDTH * scaleX;
                const miniH =
                  (HEADER_HEIGHT + table.columns.length * ROW_HEIGHT) * scaleY;

                return (
                  <div
                    key={table.id}
                    className={`absolute rounded-[1px] transition-colors ${
                      hoveredTable === table.id ? 'bg-purple-600' : 'bg-slate-400'
                    }`}
                    style={{
                      left: `${miniX}px`,
                      top: `${miniY}px`,
                      width: `${Math.max(4, miniW)}px`,
                      height: `${Math.max(4, miniH)}px`,
                    }}
                  />
                );
              })}

              {/* Viewport indicator rectangle */}
              <div
                className="absolute border border-purple-500 bg-purple-500/10 rounded-[1px] pointer-events-none"
                style={{
                  left: `${Math.max(
                    0,
                    (-pan.x / zoom - minCanvasX) * (135 / boundsWidth)
                  )}px`,
                  top: `${Math.max(
                    0,
                    (-pan.y / zoom - minCanvasY) * (85 / boundsHeight)
                  )}px`,
                  width: `${Math.min(
                    135,
                    (800 / zoom) * (135 / boundsWidth)
                  )}px`,
                  height: `${Math.min(
                    85,
                    (550 / zoom) * (85 / boundsHeight)
                  )}px`,
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        /* ------------------------------------------------------------- */
        /* VIEW B: CLASSIC CARD GRID VIEW                                */
        /* ------------------------------------------------------------- */
        <div className="flex-1 overflow-y-auto pr-1">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-8">
            {displayTables.map((tbl, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs hover:shadow-md transition-shadow"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Table2 size={16} className="text-purple-600" />
                    <span className="font-bold text-[14px] text-slate-900">
                      {tbl.name}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                    {tbl.rows}
                  </span>
                </div>

                <div className="mt-3 space-y-1">
                  {tbl.columns.map((col, cIdx) => (
                    <div
                      key={cIdx}
                      className="flex items-center justify-between text-[12px] py-1 px-2 rounded-lg hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        {col.isPk ? (
                          <Key size={12} className="text-amber-500 shrink-0" />
                        ) : col.isFk ? (
                          <Link2 size={12} className="text-purple-500 shrink-0" />
                        ) : (
                          <span className="w-3" />
                        )}
                        <span className="font-mono text-slate-800">{col.name}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {col.type}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
