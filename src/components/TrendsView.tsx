import { useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, Wand2 } from 'lucide-react';
import type { SocialPlatform, TrendItem } from '../types/studio';

interface TrendsViewProps {
  trends: TrendItem[];
  onReplaceTrends: (next: TrendItem[]) => void;
  onCreateReelFromTrend: (trend: TrendItem) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const NICHES = [
  'AI & Tech Tools',
  'Creator Growth',
  'Finance & Monetization',
  'Hardware & Gadgets',
  'Video Production',
];

export function TrendsView({ trends, onReplaceTrends, onCreateReelFromTrend, onNotify }: TrendsViewProps) {
  const [niche, setNiche] = useState(NICHES[0]);
  const [platform, setPlatform] = useState<SocialPlatform>('youtube');
  const [scanning, setScanning] = useState(false);
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [sources, setSources] = useState<Array<{ url: string; title?: string }>>([]);

  const handleScanTrends = async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/ai/trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ niche, platform }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Trend radar scan failed.');
      if (Array.isArray(data.trends) && data.trends.length > 0) {
        onReplaceTrends(data.trends);
        setSources(Array.isArray(data.sources) ? data.sources : []);
        onNotify(`Found ${data.trends.length} breakout trends for ${niche}.`, 'success');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to fetch live trends.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleBuild = async (trend: TrendItem) => {
    setBuildingId(trend.id);
    try {
      await onCreateReelFromTrend(trend);
    } finally {
      setBuildingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Radar Control Strip */}
      <div className="flex flex-col gap-4 rounded-xl border border-white/10 bg-[#11161F] p-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2 max-w-2xl">
          <div>
            <label htmlFor="trend-niche" className="mb-1.5 block text-xs font-medium text-slate-400">
              Target Niche
            </label>
            <select
              id="trend-niche"
              value={niche}
              onChange={(e) => setNiche(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-sm text-white focus:border-[#E5484D] focus:outline-none"
            >
              {NICHES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-400">Platform Focus</span>
            <div className="flex items-center gap-1 rounded-lg bg-[#0A0D12] p-1">
              {(['youtube', 'instagram', 'facebook'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    platform === p ? 'bg-[#1C2432] text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleScanTrends}
          disabled={scanning}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E5484D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          {scanning ? 'Scanning Live Web...' : 'Scan Viral Trends'}
        </button>
      </div>

      {/* Breakout Opportunities Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {trends.map((trend) => (
          <article
            key={trend.id}
            className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#11161F] p-5 transition-colors hover:border-white/20"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {trend.niche}
                  <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                  <span className="capitalize">{trend.platform}</span>
                  <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                  {trend.competition} competition
                </span>
                <span className="font-mono tabular-nums font-semibold text-emerald-400">
                  +{trend.velocityPct}% velocity
                </span>
              </div>

              <h3 className="mt-2 font-display text-base font-semibold text-white">
                {trend.title}
              </h3>

              <p className="mt-2 text-sm font-medium text-slate-200">
                “{trend.hook}”
              </p>

              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {trend.angle}
              </p>

              <div className="mt-3 flex flex-wrap gap-x-2.5 gap-y-1 text-xs font-mono text-slate-400">
                {trend.suggestedTags.map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/8 pt-4">
              <div className="text-xs text-slate-400">
                Est. reach <span className="font-mono tabular-nums text-slate-200">{trend.estViews}</span>
              </div>

              <div className="flex items-center gap-2">
                {trend.sourceUrl && (
                  <a
                    href={trend.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                  >
                    Source
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleBuild(trend)}
                  disabled={buildingId === trend.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C2432] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#E5484D] disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {buildingId === trend.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  {buildingId === trend.id ? 'Creating...' : 'Build 3D Reel'}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Live Grounded Source Citations */}
      {sources.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-[#11161F] p-4">
          <h4 className="mb-2 text-xs font-semibold text-slate-300">Live Search Sources</h4>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-400">
            {sources.map((src, i) => (
              <a
                key={`${src.url}-${i}`}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-white underline underline-offset-2"
              >
                {src.title || src.url.replace(/^https?:\/\//, '').slice(0, 38)}
                <ExternalLink className="h-3 w-3" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
