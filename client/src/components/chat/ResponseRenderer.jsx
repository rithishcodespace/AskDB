import React, { useState } from 'react';
import {
  Table2,
  Code2,
  Copy,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  AlertCircle,
  BarChart3,
  FileText
} from 'lucide-react';
import FormattedMessage from './FormattedMessage';
import QueryChart from '../visualization/QueryChart';

export default function ResponseRenderer({
  item,
  copiedSqlId,
  copiedTextId,
  onCopySql,
  onCopyText,
}) {
  const hasRows = Array.isArray(item.rows) && item.rows.length > 0;
  const hasCols = Array.isArray(item.columns) && item.columns.length > 0;
  const hasTable = hasRows && hasCols;
  const hasChart = Boolean(item.visualization && item.visualization.enabled);
  const hasSql = Boolean(item.sql && String(item.sql).trim());

  const rawText =
    item.textResult ||
    item.text_result ||
    item.text ||
    item.response ||
    item.answer ||
    item.message ||
    item.schema_context ||
    (typeof item.rows === 'string' ? item.rows : null);

  const textContent = typeof rawText === 'string' ? rawText.trim() : null;
  const hasText = Boolean(textContent);

  // Initial display mode: prioritize chart if available, otherwise table, otherwise text
  const initialMode = hasChart ? 'chart' : hasTable ? 'table' : 'text';
  const [activeMode, setActiveMode] = useState(initialMode);
  const [currentPage, setCurrentPage] = useState(1);
  const [showSqlInline, setShowSqlInline] = useState(false);

  const pageSize = 8;
  const totalRows = hasTable ? item.rows.length : 0;
  const totalPages = hasTable ? Math.ceil(totalRows / pageSize) : 1;
  const startIdx = (currentPage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalRows);
  const paginatedRows = hasTable ? item.rows.slice(startIdx, endIdx) : [];

  // ---------------------------------------------------------------------------
  // 1. Guardrail Safety Block or Notice
  // ---------------------------------------------------------------------------
  if (item.isBlocked || (textContent && /blocked by safety guardrails/i.test(textContent))) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 text-[13.5px] text-amber-950 shadow-2xs">
        <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-amber-900">Security Guardrail Notice</p>
          <div className="leading-relaxed text-amber-800">
            <FormattedMessage content={textContent || 'Query blocked by safety guardrails.'} />
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. Pure Text / Conversational / Clarification Answer (NO BOX!)
  // ---------------------------------------------------------------------------
  if (!hasTable && !hasChart) {
    return (
      <div className="space-y-3">
        {/* Natural language response displayed openly without enclosing boxes */}
        {hasText ? (
          <div className="text-[14px] sm:text-[14.5px] text-slate-800 leading-relaxed font-sans select-text">
            <FormattedMessage content={textContent} />
          </div>
        ) : hasSql ? null : (
          <p className="text-[13.5px] text-slate-500 italic">No matching records or text response returned.</p>
        )}

        {/* Action row with subtle copy and optional SQL view */}
        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11.5px] text-slate-400">
          {hasText && (
            <button
              type="button"
              onClick={() => onCopyText?.(item.id, textContent)}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-slate-500 hover:text-purple-700 hover:bg-purple-50/80 transition-colors cursor-pointer"
              title="Copy text response"
            >
              {copiedTextId === item.id ? (
                <>
                  <CheckCheck size={12} className="text-emerald-500" />
                  <span className="text-emerald-600 font-semibold">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}

          {hasSql && (
            <button
              type="button"
              onClick={() => setShowSqlInline(!showSqlInline)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200/80 bg-purple-50/70 hover:bg-purple-100 text-purple-700 px-2.5 py-1 font-semibold transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              <Code2 size={12} className="text-purple-600" />
              <span>{showSqlInline ? 'Hide SQL' : 'View SQL Query'}</span>
              <span className="font-mono text-[10.5px] text-purple-600 font-normal">
                {item.time || '14ms'}
              </span>
            </button>
          )}

          {item.time && !hasSql && (
            <span className="font-mono text-[10.5px] text-slate-400">
              {item.time}
            </span>
          )}
        </div>

        {/* Expandable SQL card if toggled */}
        {hasSql && showSqlInline && (
          <div className="overflow-hidden rounded-xl border border-purple-200/80 bg-slate-900 shadow-2xs transition-all mt-2">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/80 px-4 py-2.5">
              <span className="font-mono text-[11px] font-bold text-purple-400 flex items-center gap-1.5">
                <Code2 size={13} className="text-purple-400" />
                <span>SQL QUERY</span>
              </span>
              <button
                type="button"
                onClick={() => onCopySql?.(item.id, item.sql)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-white px-2 py-0.5 rounded border border-slate-800 bg-slate-800/60 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {copiedSqlId === item.id ? (
                  <>
                    <CheckCheck size={11} className="text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={11} />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 font-mono text-[12.5px] leading-relaxed text-slate-100 overflow-x-auto whitespace-pre-wrap">
              <code>{item.sql}</code>
            </pre>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Tabular or Chart Response (Structured Data & Visuals)
  // ---------------------------------------------------------------------------
  return (
    <div className="space-y-3.5 w-full">
      {/* Natural language insight text displayed openly outside of boxes */}
      {hasText && (
        <div className="text-[14px] sm:text-[14.5px] text-slate-800 leading-relaxed font-sans select-text">
          <FormattedMessage content={textContent} />
        </div>
      )}

      {/* Mode Control Bar: Switch between Chart, Table, and SQL Query */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex items-center gap-2">
          {activeMode === 'chart' && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-purple-900">
              <BarChart3 size={14} className="text-purple-600" />
              <span>Interactive Chart</span>
            </span>
          )}
          {activeMode === 'table' && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-700">
              <Table2 size={14} className="text-slate-600" />
              <span>{totalRows} {totalRows === 1 ? 'record' : 'records'}</span>
            </span>
          )}
          {activeMode === 'sql' && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-700">
              <Code2 size={14} className="text-purple-600" />
              <span>Generated SQL</span>
            </span>
          )}
        </div>

        {/* View Mode Segmented Pill Buttons */}
        <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70 shadow-2xs">
          {hasChart && (
            <button
              type="button"
              onClick={() => setActiveMode('chart')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                activeMode === 'chart'
                  ? 'bg-white text-purple-700 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <span>📊 Chart</span>
            </button>
          )}

          {hasTable && (
            <button
              type="button"
              onClick={() => setActiveMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                activeMode === 'table'
                  ? 'bg-white text-purple-700 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Table2 size={13} />
              <span>Table {hasChart ? `(${totalRows})` : ''}</span>
            </button>
          )}

          {hasSql && (
            <button
              type="button"
              onClick={() => setActiveMode('sql')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                activeMode === 'sql'
                  ? 'bg-white text-purple-700 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Code2 size={13} />
              <span>SQL</span>
              <span className="font-mono text-[10.5px] opacity-75">
                {item.time || '14ms'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* --------------------------------------------------------------------- */}
      {/* VIEW A: Apache ECharts Interactive Visualization                      */}
      {/* --------------------------------------------------------------------- */}
      {activeMode === 'chart' && hasChart && (
        <div className="w-full">
          <QueryChart
            data={{ columns: item.columns, rows: item.rows }}
            spec={item.visualization}
          />
        </div>
      )}

      {/* --------------------------------------------------------------------- */}
      {/* VIEW B: Structured Data Table with Pagination                         */}
      {/* --------------------------------------------------------------------- */}
      {activeMode === 'table' && hasTable && (
        <div className="space-y-1.5 w-full">
          <div className="w-full overflow-x-auto rounded-xl border border-slate-200/80 bg-white shadow-2xs transition-all">
            <table className="min-w-full text-left text-[13px] border-collapse">
              <thead className="border-b border-slate-100 bg-[#f8fafc] text-[12px] font-bold text-slate-700">
                <tr>
                  {item.columns.map((col, idx) => (
                    <th
                      key={idx}
                      className="px-4 py-3 capitalize whitespace-nowrap border-r border-slate-100 last:border-r-0 select-text"
                    >
                      {String(col).replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {paginatedRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70 transition-colors">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-4 py-3 font-medium whitespace-nowrap max-w-[320px] truncate border-r border-slate-50 last:border-r-0 select-text"
                        title={cell !== null && cell !== undefined ? String(cell) : ''}
                      >
                        {cell !== null && cell !== undefined ? (
                          String(cell)
                        ) : (
                          <span className="text-slate-400 italic">NULL</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination Controls */}
            {totalRows > pageSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#f8fafc]/80 px-4 py-2.5 text-[12px] text-slate-500">
                <div>
                  Showing <span className="font-bold text-slate-700">{startIdx + 1}</span> to{' '}
                  <span className="font-bold text-slate-700">{endIdx}</span> of{' '}
                  <span className="font-bold text-slate-700">{totalRows}</span> records
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all active:scale-95"
                  >
                    <ChevronLeft size={13} />
                    <span>Previous</span>
                  </button>

                  <div className="flex items-center gap-1">
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`h-7 min-w-[28px] px-2 rounded-lg text-[11.5px] font-bold transition-all cursor-pointer ${
                          pageNum === currentPage
                            ? 'bg-purple-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:bg-slate-200/60'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs transition-all active:scale-95"
                  >
                    <span>Next</span>
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
          {item.columns.length > 5 && (
            <p className="text-[11px] text-slate-400 px-1">
              Scroll horizontally to view all {item.columns.length} columns.
            </p>
          )}
        </div>
      )}

      {/* --------------------------------------------------------------------- */}
      {/* VIEW C: SQL Query View with Copy Functionality                        */}
      {/* --------------------------------------------------------------------- */}
      {activeMode === 'sql' && hasSql && (
        <div className="overflow-hidden rounded-xl border border-purple-200/80 bg-slate-900 shadow-2xs transition-all">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/80 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] font-bold text-purple-400 flex items-center gap-1.5">
                <Code2 size={13} className="text-purple-400" />
                <span>SQL QUERY</span>
              </span>
              <span className="rounded-full bg-purple-950/80 border border-purple-800/50 px-2 py-0.2 font-mono text-[10.5px] text-purple-300">
                {item.time || '14ms'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onCopySql?.(item.id, item.sql)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-white px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-800/60 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {copiedSqlId === item.id ? (
                <>
                  <CheckCheck size={11} className="text-emerald-400" />
                  <span className="text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={11} />
                  <span>Copy SQL</span>
                </>
              )}
            </button>
          </div>
          <pre className="p-4 font-mono text-[12.5px] leading-relaxed text-slate-100 overflow-x-auto whitespace-pre-wrap">
            <code>{item.sql}</code>
          </pre>
        </div>
      )}
    </div>
  );
}

