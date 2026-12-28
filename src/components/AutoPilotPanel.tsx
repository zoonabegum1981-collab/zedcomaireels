import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Play,
  Plus,
  Square,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { formatCountdownMs } from '../utils/studioLogic';
import type {
  AutoPilotConfig,
  AutoPilotGenre,
  AutoPilotRunState,
  AutoPilotStageId,
  ContentLanguage,
  RenderQuality,
  StoryPerformanceInsights,
  StorySeries,
} from '../types/studio';

interface AutoPilotPanelProps {
  config: AutoPilotConfig;
  state: AutoPilotRunState;
  youtubeCanUpload: boolean;
  seriesList: StorySeries[];
  insights: StoryPerformanceInsights;
  onCreateSeries: (title: string, genre: AutoPilotGenre, worldLore: string) => void;
  onDeleteSeries: (id: string) => void;
  onUpdateConfig: (patch: Partial<AutoPilotConfig>) => void;
  onLaunchNow: () => void;
  onCancel: () => void;
  onOpenChannels: () => void;
  onOpenStudio: () => void;
}

const STAGES: Array<{ id: AutoPilotStageId; label: string }> = [
  { id: 'story', label: 'Story' },
  { id: 'plot', label: 'Plot' },
  { id: 'storyboard', label: 'Scenes' },
  { id: 'voice', label: 'Voice' },
  { id: 'render', label: '3D Film' },
  { id: 'upload', label: 'Upload' },
];

const GENRE_OPTIONS: Array<{ id: AutoPilotGenre; label: string }> = [
  { id: 'auto', label: 'Auto Mix' },
  { id: 'sci-fi', label: 'Sci-Fi' },
  { id: 'moral', label: 'Moral Story' },
  { id: 'tech', label: 'Tech Explainer' },
  { id: 'mystery', label: 'Mystery' },
  { id: 'motivational', label: 'Motivational' },
  { id: 'adventure', label: 'Adventure' },
];

function getStageIndex(stage: AutoPilotStageId): number {
  const idx = STAGES.findIndex((s) => s.id === stage);
  if (idx >= 0) return idx;
  if (stage === 'done') return STAGES.length;
  return -1;
}

export function AutoPilotPanel({
  config,
  state,
  youtubeCanUpload,
  seriesList,
  insights,
  onCreateSeries,
  onDeleteSeries,
  onUpdateConfig,
  onLaunchNow,
  onCancel,
  onOpenChannels,
  onOpenStudio,
}: AutoPilotPanelProps) {
  const [countdownText, setCountdownText] = useState('--:--');
  const [creatingSeries, setCreatingSeries] = useState(false);
  const [newSeriesTitle, setNewSeriesTitle] = useState('');
  const [newSeriesLore, setNewSeriesLore] = useState('');
  const [newSeriesGenre, setNewSeriesGenre] = useState<AutoPilotGenre>('sci-fi');

  const activeSeries = seriesList.find((s) => s.id === config.activeSeriesId) || null;

  useEffect(() => {
    if (!config.enabled || !config.nextAutoRunAt) {
      setCountdownText('Paused');
      return;
    }
    const tick = () => {
      const remain = new Date(config.nextAutoRunAt!).getTime() - Date.now();
      setCountdownText(remain <= 0 ? 'Starting...' : formatCountdownMs(remain));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [config.enabled, config.nextAutoRunAt]);

  const activeStageIdx = getStageIndex(state.stage);

  return (
    <section
      data-testid="autopilot-panel"
      className="rounded-xl border border-white/10 bg-[#11161F] p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <Film className="h-4 w-4 text-[#E5484D] shrink-0" />
            <h2 className="font-display text-base font-semibold text-white">
              Auto-Pilot Movie Director
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              {config.totalMoviesCreated} created · {config.totalUploaded} uploaded
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400 max-w-2xl">
            Creates an original story, develops a 4-beat plot, directs multi-scene 3D shots,
            synthesizes free AI voiceovers, renders the finished movie with baked audio, optimizes
            SEO tags, and uploads to YouTube without manual steps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {state.running ? (
            <>
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B] transition-colors whitespace-nowrap"
              >
                Watch Live in 3D Studio
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 transition-colors whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5" />
                Stop Run
              </button>
            </>
          ) : (
            <button
              type="button"
              data-testid="launch-autopilot-btn"
              onClick={onLaunchNow}
              className="inline-flex items-center gap-2 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] transition-colors whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              Create Movie &amp; Upload Now
            </button>
          )}
        </div>
      </div>

      {/* Live 6-Stage Progress Strip */}
      <div className="rounded-lg border border-white/8 bg-[#0B0F16] p-4">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {STAGES.map((st, idx) => {
            const isCompleted = state.stage === 'done' || (activeStageIdx > idx && activeStageIdx !== -1);
            const isActive = state.running && state.stage === st.id;
            return (
              <div
                key={st.id}
                className={`rounded-md border px-2.5 py-2 text-center transition-colors ${
                  isActive
                    ? 'border-[#E5484D]/70 bg-[#E5484D]/12 text-white'
                    : isCompleted
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/8 bg-[#11161F] text-slate-500'
                }`}
              >
                <div className="flex items-center justify-center gap-1 text-[11px] font-medium">
                  {isActive && <Loader2 className="h-3 w-3 animate-spin text-[#E5484D]" />}
                  {isCompleted && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
                  <span>
                    {idx + 1}. {st.label}
                  </span>
                </div>
                {isActive && st.id === 'render' && (
                  <div className="mt-1 font-mono text-[10px] tabular-nums text-[#FCA5A5]">
                    {state.renderPct}%
                  </div>
                )}
                {isActive && st.id === 'voice' && state.voiceProgress && (
                  <div className="mt-1 font-mono text-[10px] tabular-nums text-[#FCA5A5]">
                    {state.voiceProgress}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {(state.stageMessage || state.error) && (
          <div
            className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5 text-xs ${
              state.error ? 'text-red-300' : 'text-slate-300'
            }`}
          >
            <span>{state.error || state.stageMessage}</span>
            {state.running && state.stage === 'render' && (
              <span className="font-mono tabular-nums text-slate-400">{state.renderPct}%</span>
            )}
          </div>
        )}
      </div>

      {/* Director Controls Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Story Genre</span>
          <select
            value={config.genre}
            onChange={(e) => onUpdateConfig({ genre: e.target.value as AutoPilotGenre })}
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            {GENRE_OPTIONS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Language</span>
          <select
            value={config.language}
            onChange={(e) => onUpdateConfig({ language: e.target.value as ContentLanguage })}
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            <option value="hi-IN">Hindi (हिंदी)</option>
            <option value="hinglish">Hinglish</option>
            <option value="en-US">English</option>
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Movie Format &amp; Length</span>
          <select
            value={`${config.aspectMode}:${config.targetMovieDurationSec || (config.aspectMode === 'cinema' ? 65 : 22)}`}
            onChange={(e) => {
              const [fmt, durStr] = e.target.value.split(':');
              onUpdateConfig({
                aspectMode: fmt === 'cinema' ? 'cinema' : 'vertical',
                targetMovieDurationSec: Number(durStr) || 65,
              });
            }}
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            <option value="vertical:22">9:16 Short (~22s)</option>
            <option value="vertical:65">9:16 Long Story (~65s)</option>
            <option value="cinema:65">16:9 Movie (1+ min)</option>
            <option value="cinema:90">16:9 Movie (1.5 min)</option>
            <option value="cinema:120">16:9 Movie (2 min)</option>
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[11px] text-slate-400">Render Quality</span>
          <select
            value={config.renderQuality}
            onChange={(e) => onUpdateConfig({ renderQuality: e.target.value as RenderQuality })}
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            <option value="hd_1080p">1080p HD (Fast Upload)</option>
            <option value="uhd_4k">4K UHD (High Bitrate)</option>
          </select>
        </label>
      </div>

      {/* Topic Seed + Privacy + Recurring Schedule */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <label className="block lg:col-span-6">
          <span className="mb-1 block text-[11px] text-slate-400">
            Optional Story Topic (leave blank to auto-invent fresh story every run)
          </span>
          <input
            type="text"
            value={config.topicSeed}
            onChange={(e) => onUpdateConfig({ topicSeed: e.target.value })}
            placeholder="e.g. A street chai vendor invents a pocket AI translator..."
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
          />
        </label>

        <label className="block lg:col-span-2">
          <span className="mb-1 block text-[11px] text-slate-400">YouTube Visibility</span>
          <select
            value={config.privacyStatus}
            onChange={(e) =>
              onUpdateConfig({
                privacyStatus:
                  e.target.value === 'unlisted' || e.target.value === 'private'
                    ? e.target.value
                    : 'public',
              })
            }
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
            <option value="private">Private</option>
          </select>
        </label>

        <label className="block lg:col-span-2">
          <span className="mb-1 block text-[11px] text-slate-400">Auto-Run Every</span>
          <select
            value={config.intervalMinutes}
            onChange={(e) => {
              const mins = Number(e.target.value);
              onUpdateConfig({
                intervalMinutes: mins,
                nextAutoRunAt: config.enabled
                  ? new Date(Date.now() + mins * 60 * 1000).toISOString()
                  : config.nextAutoRunAt,
              });
            }}
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            <option value={30}>30 mins</option>
            <option value={60}>1 hour</option>
            <option value={180}>3 hours</option>
            <option value={360}>6 hours</option>
            <option value={720}>12 hours</option>
            <option value={1440}>24 hours</option>
          </select>
        </label>

        <div className="flex items-end lg:col-span-2">
          <button
            type="button"
            data-testid="toggle-autopilot-schedule"
            onClick={() => {
              const nextEnabled = !config.enabled;
              onUpdateConfig({
                enabled: nextEnabled,
                nextAutoRunAt: nextEnabled
                  ? new Date(Date.now() + config.intervalMinutes * 60 * 1000).toISOString()
                  : null,
              });
            }}
            className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              config.enabled
                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-white/10 bg-[#18202C] text-slate-300 hover:bg-[#222C3B]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            {config.enabled ? `Auto ON · ${countdownText}` : 'Auto Timer OFF'}
          </button>
        </div>
      </div>

      {/* Toggles & Upload Readiness */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4 text-xs text-slate-300">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.multiCast}
              onChange={(e) => onUpdateConfig({ multiCast: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-[#E5484D]"
            />
            Two-character cast
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.includeAmbientScore}
              onChange={(e) => onUpdateConfig({ includeAmbientScore: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-[#E5484D]"
            />
            Ambient music
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoScorePlot}
              onChange={(e) => onUpdateConfig({ autoScorePlot: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-[#E5484D]"
            />
            Auto-score &amp; refine hook
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.useAnalyticsLoop}
              onChange={(e) => onUpdateConfig({ useAnalyticsLoop: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-[#E5484D]"
            />
            Learn from analytics
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoUpload}
              onChange={(e) => onUpdateConfig({ autoUpload: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-[#E5484D]"
            />
            Auto-upload YouTube
          </label>
        </div>

        <div className="text-[11px]">
          {youtubeCanUpload ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <Upload className="h-3.5 w-3.5" />
              Direct YouTube upload &amp; thumbnail ready
            </span>
          ) : (
            <button
              type="button"
              onClick={onOpenChannels}
              className="text-amber-300 hover:text-amber-200 underline underline-offset-2"
            >
              YouTube OAuth token missing — saves .webm &amp; queues until connected
            </button>
          )}
        </div>
      </div>

      {/* Phase 3 & 4 Row: Series Continuity + Analytics Learning Loop */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Series Continuity */}
        <div className="rounded-lg border border-white/8 bg-[#0D121A] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-white">Series Continuity &amp; Episode Arcs</h3>
              <p className="text-[11px] text-slate-400">
                Continue Part 1 → Part 2 → Part 3 with shared world lore and cliffhangers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatingSeries((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-[#222C3B]"
            >
              <Plus className="h-3 w-3" />
              New Series
            </button>
          </div>

          {creatingSeries && (
            <div className="space-y-2 rounded-md border border-white/10 bg-[#11161F] p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={newSeriesTitle}
                  onChange={(e) => setNewSeriesTitle(e.target.value)}
                  placeholder="Series title (e.g. Neon Chai Chronicles)"
                  className="sm:col-span-2 rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
                />
                <select
                  value={newSeriesGenre}
                  onChange={(e) => setNewSeriesGenre(e.target.value as AutoPilotGenre)}
                  className="rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
                >
                  {GENRE_OPTIONS.filter((g) => g.id !== 'auto').map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={newSeriesLore}
                onChange={(e) => setNewSeriesLore(e.target.value)}
                placeholder="World lore & recurring characters..."
                className="w-full rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreatingSeries(false)}
                  className="rounded-md px-2.5 py-1 text-[11px] text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!newSeriesTitle.trim()) return;
                    onCreateSeries(
                      newSeriesTitle.trim(),
                      newSeriesGenre,
                      newSeriesLore.trim() || 'Recurring 3D animated universe starring the channel hosts.'
                    );
                    setNewSeriesTitle('');
                    setNewSeriesLore('');
                    setCreatingSeries(false);
                  }}
                  className="rounded-md bg-[#E5484D] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#d53f44]"
                >
                  Create Series
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <select
              aria-label="Active story series"
              value={config.activeSeriesId || ''}
              onChange={(e) => onUpdateConfig({ activeSeriesId: e.target.value || null })}
              className="flex-1 rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#E5484D] focus:outline-none"
            >
              <option value="">Standalone Story (fresh concept each run)</option>
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} · Next Ep {s.episodes.length + 1} ({s.genre})
                </option>
              ))}
            </select>
            {activeSeries && (
              <button
                type="button"
                aria-label="Delete selected series"
                onClick={() => onDeleteSeries(activeSeries.id)}
                className="rounded-md border border-white/10 bg-[#18202C] p-1.5 text-slate-400 hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {activeSeries && (
            <div className="space-y-1.5 text-[11px]">
              <p className="text-slate-400">{activeSeries.worldLore}</p>
              {activeSeries.episodes.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activeSeries.episodes.slice(-4).map((ep) => (
                    <span
                      key={ep.reelId}
                      className="rounded bg-[#18202C] px-2 py-0.5 font-mono text-[10px] text-slate-300"
                      title={ep.cliffhanger || ep.summary}
                    >
                      Ep {ep.episodeNumber}: {ep.title.slice(0, 22)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  No episodes yet — next run will launch Episode 1.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Analytics Learning Loop */}
        <div className="rounded-lg border border-white/8 bg-[#0D121A] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
              <h3 className="text-xs font-semibold text-white">Analytics Story Feedback Loop</h3>
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              {insights.analyzedCount} tracked
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[11px]">
            <div className="rounded bg-[#11161F] p-2">
              <div className="text-[10px] text-slate-500">TOP GENRE</div>
              <div className="mt-0.5 truncate font-medium text-white capitalize">
                {insights.topGenre || 'Auto'}
              </div>
            </div>
            <div className="rounded bg-[#11161F] p-2">
              <div className="text-[10px] text-slate-500">AVG RETENTION</div>
              <div className="mt-0.5 font-mono font-medium text-emerald-300">
                {insights.avgRetentionPct}%
              </div>
            </div>
            <div className="rounded bg-[#11161F] p-2">
              <div className="text-[10px] text-slate-500">ENGAGEMENT</div>
              <div className="mt-0.5 font-mono font-medium text-sky-300">
                {insights.avgEngagementPct}%
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-300">
            {insights.winningHookTip}
          </p>

          {insights.genreRankings.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-slate-400">
              {insights.genreRankings.map((g) => (
                <span key={g.genre}>
                  {g.genre}: {g.avgScore}/100
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Latest Developed Story & 4-Beat Plot Card */}
      {state.latestPlot && (
        <div className="rounded-lg border border-white/10 bg-[#0D121A] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              {state.latestThumbnailUrl && (
                <img
                  src={state.latestThumbnailUrl}
                  alt="Auto-generated movie thumbnail"
                  className="h-14 w-20 shrink-0 rounded border border-white/10 object-cover bg-[#18202C]"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#E5484D]">
                  <span>
                    {state.latestPlot.genre} · {state.latestSceneCount} scenes
                  </span>
                  {state.latestPlotScore !== null && (
                    <span className="text-emerald-300">
                      · Score {state.latestPlotScore}/100
                    </span>
                  )}
                  {state.latestThumbnailUploaded && (
                    <span className="text-sky-300">· Thumb uploaded</span>
                  )}
                </div>
                <h3 className="text-sm font-semibold text-white truncate">{state.latestTitle}</h3>
              </div>
            </div>
            {state.latestWatchUrl ? (
              <a
                href={state.latestWatchUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 shrink-0"
              >
                Watch on YouTube
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : state.latestDownloadUrl ? (
              <a
                href={state.latestDownloadUrl}
                download={state.latestDownloadName || 'zedcom-auto-movie.webm'}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#18202C] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#222C3B] shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Download Movie (.webm)
              </a>
            ) : null}
          </div>

          <p className="text-xs text-slate-300">{state.latestPlot.logline}</p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                { label: 'Setup', text: state.latestPlot.plotActs.setup },
                { label: 'Conflict', text: state.latestPlot.plotActs.conflict },
                { label: 'Twist', text: state.latestPlot.plotActs.twist },
                { label: 'Resolution', text: state.latestPlot.plotActs.resolution },
              ] as const
            ).map((beat) => (
              <div key={beat.label} className="rounded-md bg-[#11161F] p-2.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  {beat.label}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                  {beat.text || '—'}
                </p>
              </div>
            ))}
          </div>

          {state.latestUploadNote && (
            <p className="text-[11px] text-slate-400">{state.latestUploadNote}</p>
          )}
        </div>
      )}
    </section>
  );
}
