import { useState, useEffect } from 'react';
import { ChevronDown, ChevronRight, Check, Loader2, AlertCircle } from 'lucide-react';
import { createInitialAgentStages } from './agentProgressUtils';

export default function AgentProgress({ stages = [], activeMessage = null }) {
  const [expanded, setExpanded] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const list = stages.length > 0 ? stages : createInitialAgentStages();

  const failedStage = list.find((s) => s.status === 'failed');
  const activeStage =
    failedStage ||
    list.find((s) => s.status === 'started') ||
    [...list].reverse().find((s) => s.status === 'completed') ||
    list[0];

  const isFailed = activeStage?.status === 'failed';
  const visibleSteps = list.filter((s) => s.status !== 'pending');

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 200);
    return () => clearInterval(timer);
  }, []);

  const elapsedSec = (elapsedMs / 1000).toFixed(1);

  return (
    <div className="py-1 animate-in fade-in duration-200 select-none">
      {/* DeepSeek / Gemini / ChatGPT-style single collapsible thinking line */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="group inline-flex items-center gap-2 text-[13.5px] text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
      >
        {isFailed ? (
          <AlertCircle size={15} className="shrink-0 text-rose-500" />
        ) : (
          <Loader2 size={15} className="shrink-0 animate-spin text-purple-600" />
        )}

        <span
          className={`font-medium ${
            isFailed
              ? 'text-rose-600'
              : 'bg-gradient-to-r from-slate-800 via-purple-700 to-slate-800 bg-[length:200%_100%] bg-clip-text text-transparent animate-shimmer'
          }`}
        >
          {activeStage?.node || 'Thinking'}
        </span>

        <span className="text-[12px] text-slate-400 tabular-nums">
          {elapsedSec}s
        </span>

        {expanded ? (
          <ChevronDown size={14} className="text-slate-400 group-hover:text-slate-600" />
        ) : (
          <ChevronRight size={14} className="text-slate-400 group-hover:text-slate-600" />
        )}
      </button>

      {/* Optional subtle left-bordered reasoning trace (no box/card/table) */}
      {expanded && (
        <div className="mt-2 ml-1.5 pl-3 border-l-2 border-slate-200/80 space-y-1.5 text-[12.5px]">
          {visibleSteps.map((stage) => {
            const done = stage.status === 'completed';
            const started = stage.status === 'started';
            const failed = stage.status === 'failed';
            return (
              <div key={stage.node} className="flex items-start gap-2 leading-snug">
                {done ? (
                  <Check size={13} className="mt-0.5 shrink-0 text-emerald-600" />
                ) : failed ? (
                  <AlertCircle size={13} className="mt-0.5 shrink-0 text-rose-500" />
                ) : (
                  <Loader2 size={13} className="mt-0.5 shrink-0 animate-spin text-purple-600" />
                )}
                <div className="min-w-0">
                  <span
                    className={
                      started
                        ? 'font-medium text-slate-800'
                        : failed
                          ? 'font-medium text-rose-600'
                          : 'text-slate-500'
                    }
                  >
                    {stage.node}
                  </span>
                  {(started || failed) && (activeMessage || stage.message) && (
                    <span className="text-slate-400 ml-1.5">
                      — {stage.message || activeMessage}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
