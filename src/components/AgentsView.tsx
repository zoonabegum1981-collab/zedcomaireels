import { useState } from 'react';
import { Loader2, Play, Sparkles } from 'lucide-react';
import { AutoPilotPanel } from './AutoPilotPanel';
import type {
  AgentConfig,
  AgentId,
  AgentLogEntry,
  AutoPilotConfig,
  AutoPilotGenre,
  AutoPilotRunState,
  StoryPerformanceInsights,
  StorySeries,
} from '../types/studio';

interface AgentsViewProps {
  agents: AgentConfig[];
  logs: AgentLogEntry[];
  autoPilotConfig: AutoPilotConfig;
  autoPilotState: AutoPilotRunState;
  youtubeCanUpload: boolean;
  seriesList: StorySeries[];
  insights: StoryPerformanceInsights;
  onCreateSeries: (title: string, genre: AutoPilotGenre, worldLore: string) => void;
  onDeleteSeries: (id: string) => void;
  onUpdateAutoPilotConfig: (patch: Partial<AutoPilotConfig>) => void;
  onLaunchAutoPilot: () => void;
  onCancelAutoPilot: () => void;
  onOpenChannels: () => void;
  onOpenStudio: () => void;
  onToggleAgent: (id: AgentId, field: 'enabled' | 'autoExecute') => void;
  onUpdateInterval: (id: AgentId, minutes: number) => void;
  onRunAgent: (id: AgentId) => Promise<void>;
  onRunYouTubePipeline: () => Promise<void>;
}

export function AgentsView({
  agents,
  logs,
  autoPilotConfig,
  autoPilotState,
  youtubeCanUpload,
  seriesList,
  insights,
  onCreateSeries,
  onDeleteSeries,
  onUpdateAutoPilotConfig,
  onLaunchAutoPilot,
  onCancelAutoPilot,
  onOpenChannels,
  onOpenStudio,
  onToggleAgent,
  onUpdateInterval,
  onRunAgent,
  onRunYouTubePipeline,
}: AgentsViewProps) {
  const [runningId, setRunningId] = useState<AgentId | null>(null);
  const [runningPipeline, setRunningPipeline] = useState(false);

  const handleRun = async (id: AgentId) => {
    setRunningId(id);
    try {
      await onRunAgent(id);
    } finally {
      setRunningId(null);
    }
  };

  const handlePipeline = async () => {
    setRunningPipeline(true);
    try {
      await onRunYouTubePipeline();
    } finally {
      setRunningPipeline(false);
    }
  };

  return (
    <div className="space-y-6">
      <AutoPilotPanel
        config={autoPilotConfig}
        state={autoPilotState}
        youtubeCanUpload={youtubeCanUpload}
        seriesList={seriesList}
        insights={insights}
        onCreateSeries={onCreateSeries}
        onDeleteSeries={onDeleteSeries}
        onUpdateConfig={onUpdateAutoPilotConfig}
        onLaunchNow={onLaunchAutoPilot}
        onCancel={onCancelAutoPilot}
        onOpenChannels={onOpenChannels}
        onOpenStudio={onOpenStudio}
      />

      <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#11161F] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">
            Automated YouTube Shorts Pipeline
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Runs Trend Scout → 3D Reel Draft → Schedule Auto-Space &amp; API Check → Pending Comment Replies in sequence. Instagram &amp; Facebook remain deferred until you connect them.
          </p>
        </div>
        <button
          type="button"
          onClick={handlePipeline}
          disabled={runningPipeline}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          {runningPipeline ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {runningPipeline ? 'Running Pipeline...' : 'Run Full YouTube Pipeline'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {agents.map((agent) => {
          const isRunning = runningId === agent.id || agent.status === 'running';
          return (
            <article
              key={agent.id}
              className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#11161F] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-white">
                      {agent.name}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {agent.role}
                      <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                      <span className="font-mono tabular-nums">{agent.totalRuns} runs</span>
                      <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                      <span className="font-mono tabular-nums">{agent.itemsProcessed} processed</span>
                    </p>
                  </div>

                  <span
                    className={`text-xs font-medium capitalize ${
                      isRunning
                        ? 'text-amber-400'
                        : agent.enabled
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                    }`}
                  >
                    {isRunning ? 'Running' : agent.enabled ? 'Enabled' : 'Paused'}
                  </span>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-slate-300">
                  {agent.description}
                </p>

                <p className="mt-3 rounded-lg bg-[#0B0F16] px-3 py-2 text-xs text-slate-400">
                  {agent.lastSummary}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agent.enabled}
                      onChange={() => onToggleAgent(agent.id, 'enabled')}
                      className="h-3.5 w-3.5 rounded accent-[#E5484D]"
                    />
                    Active
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agent.autoExecute}
                      onChange={() => onToggleAgent(agent.id, 'autoExecute')}
                      className="h-3.5 w-3.5 rounded accent-[#E5484D]"
                    />
                    Auto-run
                  </label>
                  <select
                    aria-label={`${agent.name} schedule interval`}
                    value={agent.intervalMinutes}
                    onChange={(e) => onUpdateInterval(agent.id, Number(e.target.value))}
                    className="rounded-md border border-white/10 bg-[#18202C] px-2 py-1 text-[11px] font-mono text-slate-200 focus:border-[#E5484D] focus:outline-none"
                  >
                    <option value={15}>Every 15m</option>
                    <option value={60}>Every 1h</option>
                    <option value={180}>Every 3h</option>
                    <option value={360}>Every 6h</option>
                    <option value={1440}>Daily</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => handleRun(agent.id)}
                  disabled={isRunning}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  {isRunning ? 'Running...' : 'Run Now'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Execution History Log */}
      <section className="rounded-xl border border-white/10 bg-[#11161F]">
        <div className="border-b border-white/10 px-5 py-3.5">
          <h3 className="font-display text-sm font-semibold text-white">Recent Agent Activity</h3>
        </div>
        <div className="divide-y divide-white/8">
          {logs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No agent runs recorded yet. Trigger an agent above to see results.
            </div>
          ) : (
            logs.slice(0, 12).map((entry) => (
              <div key={entry.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white">
                    {entry.agentName}
                    <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                    <span className="font-normal text-slate-300">{entry.message}</span>
                  </div>
                  {entry.detail && (
                    <p className="mt-0.5 text-xs text-slate-400">{entry.detail}</p>
                  )}
                </div>
                <div className="shrink-0 text-right text-[11px] font-mono tabular-nums text-slate-500">
                  <span
                    className={`mr-2 font-sans font-medium capitalize ${
                      entry.outcome === 'error'
                        ? 'text-red-400'
                        : entry.outcome === 'warning'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    {entry.outcome}
                  </span>
                  {new Date(entry.timestamp).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
