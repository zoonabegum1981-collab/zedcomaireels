import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Clock, Loader2, RefreshCw, ShieldCheck, Unlink } from 'lucide-react';
import { formatCompactNumber } from '../utils/studioLogic';
import type { PlatformConnection, SocialPlatform, YouTubeDiagnostics } from '../types/studio';

interface ChannelsViewProps {
  platforms: PlatformConnection[];
  onRefreshPlatforms: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

interface DraftState {
  accountId: string;
  handle: string;
  apiEndpoint: string;
  webhookUrl: string;
  defaultVisibility: 'public' | 'unlisted' | 'private';
  autoUpload: boolean;
  autoReplyComments: boolean;
  postsPerDay: number;
  apiToken: string;
  oauthToken: string;
}

interface EnvVarStatus {
  key: string;
  group: string;
  required: boolean;
  configured: boolean;
}

export function ChannelsView({ platforms, onRefreshPlatforms, onNotify }: ChannelsViewProps) {
  const [drafts, setDrafts] = useState<Record<SocialPlatform, DraftState>>({} as Record<SocialPlatform, DraftState>);
  const [saving, setSaving] = useState<SocialPlatform | null>(null);
  const [clearing, setClearing] = useState<SocialPlatform | null>(null);
  const [envVars, setEnvVars] = useState<EnvVarStatus[]>([]);
  const [ytDiag, setYtDiag] = useState<YouTubeDiagnostics | null>(null);
  const [syncingYt, setSyncingYt] = useState(false);
  const [testingUploadAuth, setTestingUploadAuth] = useState(false);

  const handleTestUploadAuth = async () => {
    setTestingUploadAuth(true);
    try {
      const res = await fetch('/api/youtube/test-upload-auth', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'OAuth upload verification failed.');
      }
      onNotify(
        `YouTube OAuth verified${data.refreshed ? ' (auto-refreshed)' : ''} for "${data.channelTitle || 'your channel'}".`,
        'success'
      );
      await fetchYouTubeDiagnostics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'OAuth check failed.', 'error');
    } finally {
      setTestingUploadAuth(false);
    }
  };

  const fetchEnvStatus = async () => {
    try {
      const res = await fetch('/api/env-status');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.variables)) {
        setEnvVars(data.variables);
      }
    } catch {
      // Ignore network hiccup
    }
  };

  const fetchYouTubeDiagnostics = async () => {
    try {
      const res = await fetch('/api/youtube/diagnostics');
      if (!res.ok) return;
      const data = await res.json();
      setYtDiag(data as YouTubeDiagnostics);
    } catch {
      // Ignore network hiccup
    }
  };

  const handleSyncYouTube = async () => {
    setSyncingYt(true);
    try {
      const res = await fetch('/api/youtube/sync-channel');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not sync YouTube channel stats.');
      await Promise.all([onRefreshPlatforms(), fetchYouTubeDiagnostics()]);
      onNotify(
        `Synced YouTube channel "${data.channelTitle || data.handle}" (${formatCompactNumber(data.subscriberCount || 0)} subscribers).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'YouTube sync failed.', 'error');
    } finally {
      setSyncingYt(false);
    }
  };

  useEffect(() => {
    fetchEnvStatus();
    fetchYouTubeDiagnostics();
  }, []);

  useEffect(() => {
    const next = {} as Record<SocialPlatform, DraftState>;
    for (const p of platforms) {
      next[p.platform] = {
        accountId: p.accountId,
        handle: p.handle,
        apiEndpoint: p.apiEndpoint,
        webhookUrl: p.webhookUrl,
        defaultVisibility: p.defaultVisibility,
        autoUpload: p.autoUpload,
        autoReplyComments: p.autoReplyComments,
        postsPerDay: p.postsPerDay,
        apiToken: '',
        oauthToken: '',
      };
    }
    setDrafts(next);
  }, [platforms]);

  const updateDraft = (platform: SocialPlatform, patch: Partial<DraftState>) => {
    setDrafts((prev) => ({
      ...prev,
      [platform]: { ...prev[platform], ...patch },
    }));
  };

  const handleSave = async (platform: SocialPlatform) => {
    const d = drafts[platform];
    if (!d) return;
    setSaving(platform);
    try {
      const res = await fetch('/api/platforms/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform,
          ...d,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to save platform config.');
      updateDraft(platform, { apiToken: '', oauthToken: '' });
      await Promise.all([onRefreshPlatforms(), fetchYouTubeDiagnostics()]);
      onNotify(data.message || 'Platform connection saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(null);
    }
  };

  const handleToggleDeferred = async (platform: SocialPlatform, deferred: boolean) => {
    const d = drafts[platform];
    const current = platforms.find((item) => item.platform === platform);
    if (!current) return;
    setSaving(platform);
    try {
      const res = await fetch('/api/platforms/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform,
          accountId: d?.accountId ?? current.accountId,
          handle: d?.handle ?? current.handle,
          apiEndpoint: d?.apiEndpoint ?? current.apiEndpoint,
          webhookUrl: d?.webhookUrl ?? current.webhookUrl,
          defaultVisibility: d?.defaultVisibility ?? current.defaultVisibility,
          autoUpload: d?.autoUpload ?? current.autoUpload,
          autoReplyComments: d?.autoReplyComments ?? current.autoReplyComments,
          postsPerDay: d?.postsPerDay ?? current.postsPerDay,
          deferred,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to update platform status.');
      await onRefreshPlatforms();
      onNotify(
        data.message || (deferred ? `${platform} set to configure later.` : `${platform} setup ready.`),
        'info'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setSaving(null);
    }
  };

  const handleDisconnect = async (platform: SocialPlatform) => {
    setClearing(platform);
    try {
      const res = await fetch(`/api/platforms/${platform}/token`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Unable to clear credential.');
      await Promise.all([onRefreshPlatforms(), fetchYouTubeDiagnostics()]);
      onNotify(`Cleared stored token for ${platform}.`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Disconnect failed.', 'error');
    } finally {
      setClearing(null);
    }
  };

  const formatPlatformName = (platform: SocialPlatform) =>
    platform === 'youtube' ? 'YouTube' : platform === 'instagram' ? 'Instagram' : 'Facebook';

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#11161F] p-4 text-xs text-slate-300">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
        <p className="leading-relaxed">
          Configure your <strong className="text-white">YouTube</strong>, <strong className="text-white">Instagram</strong>, and <strong className="text-white">Facebook</strong> API endpoints and access credentials below. Submitted tokens are kept strictly on the server (masked after saving) and never returned in plaintext to the browser. You can also set them via server environment variables (<span className="font-mono text-slate-200">YOUTUBE_API_KEY</span>, <span className="font-mono text-slate-200">INSTAGRAM_ACCESS_TOKEN</span>, <span className="font-mono text-slate-200">FACEBOOK_PAGE_ACCESS_TOKEN</span>).
        </p>
      </div>

      {/* 3-Column Platform API Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {platforms.map((p) => {
          const d = drafts[p.platform];
          if (!d) return null;

          const idLabel =
            p.platform === 'youtube'
              ? 'Channel ID'
              : p.platform === 'instagram'
                ? 'IG Business Account ID'
                : 'Facebook Page ID';

          const tokenLabel =
            p.platform === 'youtube'
              ? 'YouTube Data API Key (AIza...)'
              : p.platform === 'instagram'
                ? 'Instagram Graph Access Token'
                : 'Facebook Page Access Token';

          const isDeferred = Boolean(p.deferred && !p.connected);
          const platformName = formatPlatformName(p.platform);

          return (
            <section
              key={p.platform}
              className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                isDeferred
                  ? 'border-white/8 bg-[#0E131B]'
                  : 'border-white/10 bg-[#11161F]'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-white/8 pb-3.5">
                  <div>
                    <h3 className="font-display text-base font-semibold text-white">
                      {platformName}
                    </h3>
                    <p className="text-[11px] text-slate-400">{p.displayName}</p>
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      p.connected
                        ? 'text-emerald-400'
                        : isDeferred
                          ? 'text-amber-300'
                          : 'text-slate-500'
                    }`}
                  >
                    {p.connected
                      ? 'Connected'
                      : isDeferred
                        ? 'Configure later'
                        : 'Not connected'}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Current audience</span>
                  <span className="font-mono tabular-nums font-semibold text-white">
                    {formatCompactNumber(p.followerCount)} followers
                  </span>
                </div>

                {isDeferred ? (
                  <div className="space-y-4 rounded-lg border border-white/8 bg-[#121822] p-4 text-xs">
                    <div className="flex items-start gap-2.5 text-slate-300">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <div className="space-y-1">
                        <p className="font-medium text-white">Saved for setup after project completion</p>
                        <p className="leading-relaxed text-slate-400">
                          {platformName} is ready whenever you are. All API fields, webhook settings, and automation toggles remain available — no credentials are required right now.
                        </p>
                      </div>
                    </div>
                    <div className="space-y-2 border-t border-white/8 pt-3 text-[11px]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="shrink-0 whitespace-nowrap text-slate-500">Prepared handle</span>
                        <span className="truncate font-mono text-slate-200">{p.handle}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="shrink-0 whitespace-nowrap text-slate-500">API endpoint</span>
                        <span className="truncate font-mono text-slate-300" title={p.apiEndpoint}>
                          {p.apiEndpoint}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="shrink-0 whitespace-nowrap text-slate-500">Env variable</span>
                        <span className="truncate font-mono text-slate-300">
                          {p.platform === 'youtube'
                            ? 'YOUTUBE_API_KEY'
                            : p.platform === 'instagram'
                              ? 'INSTAGRAM_ACCESS_TOKEN'
                              : 'FACEBOOK_PAGE_ACCESS_TOKEN'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>

                <div>
                  <label
                    htmlFor={`${p.platform}-handle`}
                    className="mb-1 block text-xs text-slate-400"
                  >
                    Channel / Page Handle
                  </label>
                  <input
                    id={`${p.platform}-handle`}
                    type="text"
                    value={d.handle}
                    onChange={(e) => updateDraft(p.platform, { handle: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${p.platform}-id`}
                    className="mb-1 block text-xs text-slate-400"
                  >
                    {idLabel}
                  </label>
                  <input
                    id={`${p.platform}-id`}
                    type="text"
                    value={d.accountId}
                    onChange={(e) => updateDraft(p.platform, { accountId: e.target.value })}
                    placeholder={
                      p.platform === 'youtube' ? 'UCxxxxxxxxxxxx' : '178414xxxxxxxx'
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-white placeholder:text-slate-600 focus:border-[#E5484D] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`${p.platform}-endpoint`}
                    className="mb-1 block text-xs text-slate-400"
                  >
                    API Base URL
                  </label>
                  <input
                    id={`${p.platform}-endpoint`}
                    type="url"
                    value={d.apiEndpoint}
                    onChange={(e) => updateDraft(p.platform, { apiEndpoint: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-slate-200 focus:border-[#E5484D] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <label htmlFor={`${p.platform}-token`} className="text-slate-400">
                      {tokenLabel}
                    </label>
                    {p.maskedKeyPreview && (
                      <span className="font-mono text-[11px] text-emerald-400">
                        {p.maskedKeyPreview}
                      </span>
                    )}
                  </div>
                  <input
                    id={`${p.platform}-token`}
                    type="password"
                    autoComplete="off"
                    value={d.apiToken}
                    onChange={(e) => updateDraft(p.platform, { apiToken: e.target.value })}
                    placeholder={
                      p.platform === 'youtube'
                        ? p.maskedKeyPreview
                          ? 'Saved — enter new AIza... key to replace'
                          : 'Paste AIza... API key (stored server-side)'
                        : p.connected
                          ? 'Saved — enter new token to replace'
                          : 'Paste access token (stored server-side)'
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-white placeholder:text-slate-600 focus:border-[#E5484D] focus:outline-none"
                  />
                </div>

                {p.platform === 'youtube' && (
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <label htmlFor="youtube-oauth-token" className="text-slate-400">
                        YouTube OAuth Access Token (ya29...)
                      </label>
                      {p.maskedOauthPreview && (
                        <span className="font-mono text-[11px] text-emerald-400">
                          {p.maskedOauthPreview}
                        </span>
                      )}
                    </div>
                    <input
                      id="youtube-oauth-token"
                      type="password"
                      autoComplete="off"
                      value={d.oauthToken}
                      onChange={(e) => updateDraft('youtube', { oauthToken: e.target.value })}
                      placeholder={
                        p.maskedOauthPreview
                          ? 'Saved — enter new ya29... token to replace'
                          : 'Paste ya29... Bearer token (uploads & replies)'
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-white placeholder:text-slate-600 focus:border-[#E5484D] focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor={`${p.platform}-webhook`}
                    className="mb-1 block text-xs text-slate-400"
                  >
                    Webhook URL (optional)
                  </label>
                  <input
                    id={`${p.platform}-webhook`}
                    type="url"
                    value={d.webhookUrl}
                    onChange={(e) => updateDraft(p.platform, { webhookUrl: e.target.value })}
                    placeholder="https://example.com/webhooks/comments"
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-[#E5484D] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor={`${p.platform}-vis`}
                      className="mb-1 block text-xs text-slate-400"
                    >
                      Default Visibility
                    </label>
                    <select
                      id={`${p.platform}-vis`}
                      value={d.defaultVisibility}
                      onChange={(e) =>
                        updateDraft(p.platform, {
                          defaultVisibility: e.target.value as DraftState['defaultVisibility'],
                        })
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`${p.platform}-cadence`}
                      className="mb-1 block text-xs text-slate-400"
                    >
                      Posts / Day
                    </label>
                    <input
                      id={`${p.platform}-cadence`}
                      type="number"
                      min={1}
                      max={12}
                      value={d.postsPerDay}
                      onChange={(e) =>
                        updateDraft(p.platform, { postsPerDay: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-2 text-xs font-mono tabular-nums text-white focus:border-[#E5484D] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-1 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.autoUpload}
                      onChange={(e) => updateDraft(p.platform, { autoUpload: e.target.checked })}
                      className="h-3.5 w-3.5 rounded accent-[#E5484D]"
                    />
                    Auto-upload scheduled reels
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.autoReplyComments}
                      onChange={(e) =>
                        updateDraft(p.platform, { autoReplyComments: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded accent-[#E5484D]"
                    />
                    Auto-reply to viewer comments
                  </label>
                </div>
                  </>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/8 pt-4">
                {isDeferred ? (
                  <button
                    type="button"
                    onClick={() => handleToggleDeferred(p.platform, false)}
                    disabled={saving === p.platform}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#18202C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#222C3B] disabled:opacity-60 transition-colors"
                  >
                    {saving === p.platform ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 text-amber-300" />
                    )}
                    Configure {platformName} Now
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSave(p.platform)}
                      disabled={saving === p.platform}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors"
                    >
                      {saving === p.platform ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      Save {platformName}
                    </button>
                    {!p.connected && (
                      <button
                        type="button"
                        onClick={() => handleToggleDeferred(p.platform, true)}
                        disabled={saving === p.platform}
                        className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-[#222C3B] hover:text-white disabled:opacity-60 transition-colors"
                      >
                        Later
                      </button>
                    )}
                    {p.source === 'manual_server' && (
                      <button
                        type="button"
                        onClick={() => handleDisconnect(p.platform)}
                        disabled={clearing === p.platform}
                        aria-label={`Disconnect ${p.platform}`}
                        className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-2 text-slate-400 hover:text-red-400"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* YouTube Automation Diagnostics & Live Channel Sync */}
      {ytDiag && (
        <section className="rounded-xl border border-white/10 bg-[#11161F] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                YouTube Automation Diagnostics
              </h3>
              <p className="text-xs text-slate-400">
                Checks YouTube Data API v3 format readiness (without revealing secret values) and syncs live channel statistics.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTestUploadAuth}
                disabled={testingUploadAuth}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-100 hover:bg-[#222C3B] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {testingUploadAuth ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                )}
                Test Upload OAuth
              </button>
              <button
                type="button"
                onClick={handleSyncYouTube}
                disabled={syncingYt}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {syncingYt ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sync YouTube Stats
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                {
                  step: '1',
                  title: 'Channel ID (UC...)',
                  hint: 'YouTube Studio → Settings → Channel → Advanced',
                  done: ytDiag.shapes.channelId === 'channel_id',
                  bad: ytDiag.shapes.channelId !== 'empty' && ytDiag.shapes.channelId !== 'channel_id',
                },
                {
                  step: '2',
                  title: 'API Key (AIza...)',
                  hint: 'Syncs channel stats and comment threads',
                  done: ytDiag.shapes.apiKey === 'api_key',
                  bad: ytDiag.shapes.apiKey !== 'empty' && ytDiag.shapes.apiKey !== 'api_key',
                },
                {
                  step: '3',
                  title: 'OAuth Token (ya29...)',
                  hint: 'Scopes: youtube.upload & youtube.force-ssl',
                  done: ytDiag.shapes.oauthToken === 'oauth_access_token',
                  bad:
                    ytDiag.shapes.oauthToken !== 'empty' &&
                    ytDiag.shapes.oauthToken !== 'oauth_access_token',
                },
                {
                  step: '4',
                  title: 'Sync & Verify',
                  hint: 'Click Sync YouTube Stats above to confirm',
                  done: Boolean(ytDiag.lastSyncedAt && typeof ytDiag.subscriberCount === 'number'),
                  bad: false,
                },
              ] as const
            ).map((s) => (
              <div
                key={s.step}
                className="rounded-lg border border-white/8 bg-[#0C1118] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white">
                    {s.step}. {s.title}
                  </span>
                  <span
                    className={`text-[11px] font-medium ${
                      s.done
                        ? 'text-emerald-400'
                        : s.bad
                          ? 'text-red-400'
                          : 'text-slate-500'
                    }`}
                  >
                    {s.done ? 'Ready' : s.bad ? 'Wrong format' : 'Pending'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{s.hint}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {(
              [
                { label: 'Channel Stats Sync', ready: ytDiag.readiness.canSyncPublicStats },
                { label: 'Comment Feed Sync', ready: ytDiag.readiness.canSyncComments },
                { label: 'Direct Shorts Upload', ready: ytDiag.readiness.canUploadShorts },
                { label: 'Custom Thumbnails', ready: Boolean(ytDiag.readiness.canUploadThumbnails) },
                { label: 'OAuth Auto-Refresh', ready: Boolean(ytDiag.readiness.canRefreshOAuth) },
                { label: 'Live Comment Replies', ready: ytDiag.readiness.canReplyComments },
              ] as const
            ).map((cap) => (
              <div
                key={cap.label}
                className="rounded-lg border border-white/8 bg-[#0C1118] px-3.5 py-2.5 text-xs"
              >
                <div className="text-slate-400">{cap.label}</div>
                <div className={`mt-1 font-medium ${cap.ready ? 'text-emerald-400' : 'text-amber-300'}`}>
                  {cap.ready ? 'Ready' : 'Needs valid credential'}
                </div>
              </div>
            ))}
          </div>

          {typeof ytDiag.subscriberCount === 'number' && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-4 py-2.5 text-xs font-mono tabular-nums">
              <span className="font-sans font-medium text-emerald-300">
                {ytDiag.channelTitle || 'Synced YouTube Channel'}
              </span>
              <span className="text-slate-200">{formatCompactNumber(ytDiag.subscriberCount)} subscribers</span>
              <span className="text-slate-200">{formatCompactNumber(ytDiag.viewCount || 0)} views</span>
              <span className="text-slate-200">{formatCompactNumber(ytDiag.videoCount || 0)} videos</span>
            </div>
          )}

          {ytDiag.issues.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3.5 text-xs text-amber-200">
              {ytDiag.issues.map((issue) => (
                <div key={issue} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span className="leading-relaxed">{issue}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live Environment Variable Status (read-only booleans, no values exposed) */}
      {envVars.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-white/10 bg-[#11161F]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Server Environment Variables
              </h3>
              <p className="text-xs text-slate-400">
                Detected status from Settings &gt; Secrets and runtime configuration. Secret values are never sent to the browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                fetchEnvStatus();
                fetchYouTubeDiagnostics();
                onRefreshPlatforms();
                onNotify('Refreshed environment variable status.', 'info');
              }}
              className="rounded-lg border border-white/10 bg-[#18202C] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#222C3B]"
            >
              Refresh Status
            </button>
          </div>
          <div className="grid grid-cols-1 divide-y divide-white/8 sm:grid-cols-2 lg:grid-cols-3">
            {envVars.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 px-5 py-3 text-xs sm:border-r sm:border-white/8"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-[11px] text-slate-200">{item.key}</div>
                  <div className="text-[11px] text-slate-500">
                    {item.group}
                    <span aria-hidden="true" className="mx-1.5 text-slate-700">·</span>
                    {item.required ? 'Required' : 'Optional'}
                  </div>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-medium ${
                    item.configured ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {item.configured ? 'Configured' : 'Not set'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
