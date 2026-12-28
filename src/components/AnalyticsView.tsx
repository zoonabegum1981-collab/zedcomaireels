import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  aggregateChannelMetrics,
  buildAnalyticsCsvReport,
  calculateMonetizationProgress,
  formatCompactNumber,
} from '../utils/studioLogic';
import type { AnalyticsPoint, ReelProject, SocialPlatform } from '../types/studio';

interface AnalyticsViewProps {
  reels: ReelProject[];
  history: AnalyticsPoint[];
  liveSimulation: boolean;
  onToggleLiveSimulation: () => void;
  onNotify?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

export function AnalyticsView({
  reels,
  history,
  liveSimulation,
  onToggleLiveSimulation,
  onNotify,
}: AnalyticsViewProps) {
  const [platform, setPlatform] = useState<'all' | SocialPlatform>('all');

  const summary = useMemo(
    () => aggregateChannelMetrics(reels, history, platform),
    [reels, history, platform]
  );

  const chartData = useMemo(
    () =>
      history.map((p) => ({
        date: p.date,
        views:
          platform === 'youtube'
            ? p.youtubeViews
            : platform === 'instagram'
              ? p.instagramViews
              : platform === 'facebook'
                ? p.facebookViews
                : p.views,
        subscribers: p.subscribers,
      })),
    [history, platform]
  );

  const monetizationInputs = useMemo(
    () => ({
      subscribers: 8420 + Math.round(summary.totalSubscribersGained * 0.25),
      shortsViews90d: summary.totalViews * 4,
      watchHours365d: 3180,
    }),
    [summary]
  );

  const monetization = useMemo(
    () => calculateMonetizationProgress(monetizationInputs),
    [monetizationInputs]
  );

  const publishedReels = useMemo(
    () =>
      reels
        .filter((r) => r.status === 'published' && (platform === 'all' || r.platforms.includes(platform)))
        .sort((a, b) => b.views - a.views),
    [reels, platform]
  );

  const handleExportCsv = () => {
    const csv = buildAnalyticsCsvReport({
      platform,
      summary,
      monetization: { ...monetizationInputs, ...monetization },
      history,
      reels: publishedReels,
    });
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = `zedcom-analytics-${platform}-${dateSlug}.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify?.(`Exported ${filename}`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#11161F] p-1">
          {(['all', 'youtube', 'instagram', 'facebook'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPlatform(p)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                platform === p ? 'bg-[#1F2937] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {p === 'all' ? 'All Channels' : p}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={liveSimulation}
              onChange={onToggleLiveSimulation}
              className="h-4 w-4 rounded accent-[#E5484D]"
            />
            Preview live growth updates (demo data)
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11161F] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#18202C] transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[#E5484D]" />
            Export CSV
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Views (14d)', value: formatCompactNumber(summary.totalViews), note: `${summary.avgRetentionPct}% avg retention` },
          { label: 'New Subscribers', value: `+${formatCompactNumber(summary.totalSubscribersGained)}`, note: 'Cross-channel net growth' },
          { label: 'Likes & Comments', value: formatCompactNumber(summary.totalLikes), note: `${formatCompactNumber(summary.totalComments)} viewer comments` },
          { label: 'Est. Ad Revenue', value: `$${summary.totalRevenueUsd.toFixed(2)}`, note: '$0.24 blended Shorts RPM' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-white/10 bg-[#11161F] p-5"
          >
            <div className="text-xs text-slate-400">{kpi.label}</div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
              {kpi.value}
            </div>
            <div className="mt-1 text-xs text-slate-500">{kpi.note}</div>
          </div>
        ))}
      </div>

      {/* Growth Chart + Monetization Eligibility */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        <section className="rounded-xl border border-white/10 bg-[#11161F] p-5">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Channel Views Trajectory
              </h3>
              <p className="text-xs text-slate-400">
                14-day daily reach across {platform === 'all' ? 'YouTube, Instagram, and Facebook' : platform}
              </p>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="viewsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#E5484D" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#E5484D" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#94A3B8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0A0D12',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F1F5F9',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="views"
                  stroke="#E5484D"
                  strokeWidth={2}
                  fill="url(#viewsGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Monetization Readiness Card */}
        <section className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#11161F] p-5">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Monetization Readiness
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              YouTube Partner Program milestones (Shorts & Watch-Hour paths)
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <div className="mb-1.5 flex justify-between text-xs tabular-nums">
                  <span className="text-slate-300">Subscribers</span>
                  <span className="font-mono text-white">1,000 target · {monetization.subscriberPct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#1F2937]">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${monetization.subscriberPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs tabular-nums">
                  <span className="text-slate-300">Shorts Views (90d)</span>
                  <span className="font-mono text-white">{monetization.shortsViewsPct}% / 10M</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#1F2937]">
                  <div
                    className="h-full rounded-full bg-[#E5484D] transition-all"
                    style={{ width: `${monetization.shortsViewsPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs tabular-nums">
                  <span className="text-slate-300">Watch Hours (365d)</span>
                  <span className="font-mono text-white">{monetization.watchHoursPct}% / 4K</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#1F2937]">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all"
                    style={{ width: `${monetization.watchHoursPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-white/8 pt-4">
            <div className="text-xs text-slate-400">Projected monthly Shorts payout</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
              ${monetization.estMonthlyRevenueUsd.toFixed(2)} / mo
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Demo figures until live platform tokens sync from Channels & APIs.
            </p>
          </div>
        </section>
      </div>

      {/* Top Performing Reels Table */}
      <section className="overflow-hidden rounded-xl border border-white/10 bg-[#11161F]">
        <div className="border-b border-white/10 px-5 py-3.5">
          <h3 className="font-display text-sm font-semibold text-white">Reel Performance Breakdown</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/8 text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">Reel Title</th>
                <th className="px-4 py-3 font-medium">Channels</th>
                <th className="px-4 py-3 font-medium text-right">Views</th>
                <th className="px-4 py-3 font-medium text-right">Likes</th>
                <th className="px-4 py-3 font-medium text-right">Comments</th>
                <th className="px-4 py-3 font-medium text-right">Subs</th>
                <th className="px-5 py-3 font-medium text-right">Retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 text-slate-200">
              {publishedReels.map((r) => (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3 font-medium text-white max-w-[300px] truncate">
                    {r.title}
                  </td>
                  <td className="px-4 py-3 capitalize text-slate-400">
                    {r.platforms.join(', ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatCompactNumber(r.views)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatCompactNumber(r.likes)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatCompactNumber(r.comments)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-400">
                    +{formatCompactNumber(r.subscribersGained)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">
                    {r.avgRetentionPct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
