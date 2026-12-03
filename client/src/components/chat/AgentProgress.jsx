import { CheckCircle2, Circle, Loader2, AlertCircle, Sparkles } from 'lucide-react';
import { createInitialAgentStages } from './agentProgressUtils';

export default function AgentProgress({ stages = [], activeMessage = null }) {
  const list = stages.length > 0 ? stages : createInitialAgentStages();

  return (
    <div className="rounded-2xl border border-purple-100/90 bg-white p-4 shadow-2xs space-y-3 transition-all animate-in fade-in duration-200 max-w-lg">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
            <Sparkles size={13} className="animate-spin" style={{ animationDuration: '3s' }} />
          </span>
          <span className="text-[13px] font-bold text-slate-900">AI Agent Processing</span>
        </div>
        <span className="text-[11px] font-medium text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full">
          Live Stream
        </span>
      </div>

      <div className="space-y-1.5">
        {list.map((stage) => {
          const isCompleted = stage.status === 'completed';
          const isStarted = stage.status === 'started';
          const isFailed = stage.status === 'failed';

          return (
            <div
              key={stage.node}
              className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-[12.5px] transition-colors border ${
                isStarted
                  ? 'bg-purple-50/80 border-purple-200/80 text-purple-950'
                  : isFailed
                    ? 'bg-rose-50/80 border-rose-200/80 text-rose-900'
                    : isCompleted
                      ? 'bg-slate-50/50 border-transparent text-slate-700'
                      : 'bg-transparent border-transparent text-slate-400'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {isCompleted ? (
                  <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
                ) : isStarted ? (
                  <Loader2 size={15} className="shrink-0 animate-spin text-purple-600" />
                ) : isFailed ? (
                  <AlertCircle size={15} className="shrink-0 text-rose-500" />
                ) : (
                  <Circle size={14} className="shrink-0 text-slate-300" />
                )}
                <span className={`truncate ${isStarted ? 'font-semibold' : 'font-medium'}`}>
                  {stage.node}
                </span>
              </div>

              <span
                className={`shrink-0 text-[11px] font-semibold ${
                  isCompleted
                    ? 'text-emerald-600'
                    : isStarted
                      ? 'text-purple-700'
                      : isFailed
                        ? 'text-rose-600'
                        : 'text-slate-400'
                }`}
              >
                {isCompleted
                  ? 'Completed'
                  : isStarted
                    ? 'In Progress'
                    : isFailed
                      ? 'Failed'
                      : 'Pending'}
              </span>
            </div>
          );
        })}
      </div>

      {activeMessage && (
        <p className="text-[11.5px] text-slate-500 px-1 truncate">{activeMessage}</p>
      )}
    </div>
  );
}
