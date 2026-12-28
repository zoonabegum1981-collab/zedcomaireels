import { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Play,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildYouTubeUploadMetadata,
  detectScheduleSlotConflict,
  formatCompactNumber,
} from '../utils/studioLogic';
import type { ReelProject, ReelStatus } from '../types/studio';

interface ScheduleViewProps {
  reels: ReelProject[];
  onOpenInStudio: (reelId: string) => void;
  onUpdateReel: (reel: ReelProject) => void;
  onDeleteReel: (reelId: string) => void;
  onAutoSpaceSlots: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ScheduleView({
  reels,
  onOpenInStudio,
  onUpdateReel,
  onDeleteReel,
  onAutoSpaceSlots,
  onNotify,
}: ScheduleViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | ReelStatus>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadTargetReel, setUploadTargetReel] = useState<ReelProject | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const base = statusFilter === 'all' ? reels : reels.filter((r) => r.status === statusFilter);
    return [...base].sort(
      (a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime()
    );
  }, [reels, statusFilter]);

  const counts = useMemo(
    () => ({
      all: reels.length,
      scheduled: reels.filter((r) => r.status === 'scheduled').length,
      published: reels.filter((r) => r.status === 'published').length,
      draft: reels.filter((r) => r.status === 'draft').length,
    }),
    [reels]
  );

  const handlePublishNow = (reel: ReelProject) => {
    onUpdateReel({
      ...reel,
      status: 'published',
      publishedAt: new Date().toISOString(),
      views: reel.views || 0,
    });
    onNotify(`Published "${reel.title.slice(0, 36)}" to ${reel.platforms.join(', ')}.`, 'success');
  };

  const handleCopyTags = (reel: ReelProject) => {
    const text = `${reel.title}\n\n${reel.description}\n\n${reel.tags.map((t) => `#${t}`).join(' ')}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(reel.id);
    setTimeout(() => setCopiedId(null), 1600);
    onNotify('Copied upload caption and tags.', 'success');
  };

  const handleDownloadYouTubePackage = (reel: ReelProject) => {
    const metadata = buildYouTubeUploadMetadata(reel, 'public');
    const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reel.id}-youtube-metadata.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('Downloaded YouTube Shorts upload metadata JSON.', 'success');
  };

  const triggerYouTubeUpload = (reel: ReelProject) => {
    setUploadTargetReel(reel);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileSelected = async (file: File | null) => {
    const reel = uploadTargetReel;
    if (!file || !reel) return;
    if (file.size > 18 * 1024 * 1024) {
      onNotify('Choose a video file under 18 MB for direct browser upload.', 'error');
      return;
    }

    setUploadingId(reel.id);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected video file.'));
        reader.readAsDataURL(file);
      });

      const metadata = buildYouTubeUploadMetadata(reel, 'public');
      const res = await fetch('/api/youtube/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: metadata.snippet.title,
          description: metadata.snippet.description,
          tags: metadata.snippet.tags,
          privacyStatus: metadata.status.privacyStatus,
          scheduledAt: metadata.status.publishAt || '',
          videoBase64: dataUrl,
          mimeType: file.type === 'video/mp4' ? 'video/mp4' : 'video/webm',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'YouTube upload failed.');

      onUpdateReel({
        ...reel,
        status: data.publishAt ? 'scheduled' : 'published',
        publishedAt: data.publishAt ? undefined : new Date().toISOString(),
        youtubeVideoId: data.videoId,
        youtubeWatchUrl: data.watchUrl,
      });
      onNotify(
        data.publishAt
          ? `Uploaded & scheduled on YouTube Shorts (${data.videoId}).`
          : `Uploaded live to YouTube Shorts (${data.videoId}).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'YouTube upload failed.', 'error');
    } finally {
      setUploadingId(null);
      setUploadTargetReel(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-[#11161F] border border-white/10 p-1">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'scheduled', label: `Scheduled (${counts.scheduled})` },
              { id: 'published', label: `Published (${counts.published})` },
              { id: 'draft', label: `Drafts (${counts.draft})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                statusFilter === item.id
                  ? 'bg-[#1F2937] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-400">
            Spacing guard: <span className="font-mono text-slate-200">90m</span> minimum gap
          </span>
          <button
            type="button"
            onClick={onAutoSpaceSlots}
            disabled={counts.scheduled < 2}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#222C3B] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Auto-Space Slots
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/webm,video/mp4"
        className="hidden"
        onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
      />

      {/* Queue List */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#11161F]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No reels match this filter yet.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {filtered.map((reel) => {
              const conflict =
                reel.status === 'scheduled'
                  ? detectScheduleSlotConflict(reels, reel.scheduledAt, reel.id)
                  : null;
              const dateLabel = new Date(reel.scheduledAt).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              });

              return (
                <div
                  key={reel.id}
                  className="flex flex-col gap-4 p-5 transition-colors hover:bg-white/[0.02] lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                      <span
                        className={`font-medium capitalize ${
                          reel.status === 'published'
                            ? 'text-emerald-400'
                            : reel.status === 'scheduled'
                              ? 'text-amber-400'
                              : 'text-slate-300'
                        }`}
                      >
                        {reel.status}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span>
                        {reel.platforms
                          .map((p) => (p === 'youtube' ? 'YouTube' : p === 'instagram' ? 'Instagram' : 'Facebook'))
                          .join(' / ')}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono tabular-nums inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {dateLabel}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono tabular-nums">{reel.durationSec}s</span>
                    </div>

                    <h3 className="mt-1.5 truncate font-display text-sm font-semibold text-white">
                      {reel.title}
                    </h3>

                    <p className="mt-1 truncate text-xs text-slate-400">
                      {reel.hook}
                    </p>

                    {conflict && (
                      <p className="mt-1.5 text-xs text-amber-400">
                        Close to “{conflict.title.slice(0, 34)}” — consider spacing at least 90 min apart.
                      </p>
                    )}
                  </div>

                  {/* Compact Performance / Actions */}
                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    {reel.status === 'published' && (
                      <div className="flex items-center gap-4 text-right font-mono text-xs tabular-nums">
                        <div>
                          <div className="text-white font-semibold">{formatCompactNumber(reel.views)}</div>
                          <div className="text-[11px] font-sans text-slate-500">Views</div>
                        </div>
                        <div>
                          <div className="text-white font-semibold">{formatCompactNumber(reel.likes)}</div>
                          <div className="text-[11px] font-sans text-slate-500">Likes</div>
                        </div>
                        <div>
                          <div className="text-emerald-400 font-semibold">+{formatCompactNumber(reel.subscribersGained)}</div>
                          <div className="text-[11px] font-sans text-slate-500">Subs</div>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(reel.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
                      >
                        <Play className="h-3 w-3" />
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyTags(reel)}
                        aria-label={`Copy caption for ${reel.title}`}
                        className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-1.5 text-slate-300 hover:text-white"
                      >
                        {copiedId === reel.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadYouTubePackage(reel)}
                        aria-label={`Download YouTube metadata JSON for ${reel.title}`}
                        title="Download YouTube Shorts metadata JSON"
                        className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-1.5 text-slate-300 hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>

                      {reel.youtubeWatchUrl && (
                        <a
                          href={reel.youtubeWatchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Short
                        </a>
                      )}

                      {reel.status !== 'published' && (
                        <>
                          <button
                            type="button"
                            onClick={() => triggerYouTubeUpload(reel)}
                            disabled={uploadingId === reel.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#222C3B] disabled:opacity-60"
                          >
                            {uploadingId === reel.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Upload className="h-3 w-3" />
                            )}
                            YouTube
                          </button>

                          <button
                            type="button"
                            onClick={() => handlePublishNow(reel)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#E5484D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#d53f44]"
                          >
                            <Send className="h-3 w-3" />
                            Publish
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => onDeleteReel(reel.id)}
                        aria-label={`Delete ${reel.title}`}
                        className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-1.5 text-slate-400 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
