import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Film,
  FolderArchive,
  Image as ImageIcon,
  Plus,
  Search,
  Sparkles,
  Subtitles,
  Trash2,
} from 'lucide-react';
import type { ArtifactKind, ProjectArtifact, ReelProject } from '../types/studio';
import {
  buildProjectJsonArtifact,
  buildSeoPackArtifact,
  buildSrtArtifact,
  buildStoryboardArtifact,
  buildVttArtifact,
  downloadArtifactFile,
  formatArtifactBytes,
  FREE_PLAN_MAX_ARTIFACTS,
  generateFreeArtifactBundle,
  getArtifactKindLabel,
} from '../utils/artifacts';

interface ArtifactsViewProps {
  activeReel: ReelProject;
  artifacts: ProjectArtifact[];
  onAddArtifacts: (items: ProjectArtifact[]) => void;
  onDeleteArtifact: (id: string) => void;
  onClearArtifacts: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type FilterId = 'all' | 'subtitles' | 'storyboard_md' | 'seo_pack' | 'thumbnail_png' | 'project_json' | 'video_export';

const FILTER_TABS: Array<{ id: FilterId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'subtitles', label: 'Subtitles' },
  { id: 'storyboard_md', label: 'Storyboards' },
  { id: 'seo_pack', label: 'SEO Packs' },
  { id: 'thumbnail_png', label: 'Snapshots' },
  { id: 'project_json', label: 'JSON' },
  { id: 'video_export', label: 'Exports' },
];

function KindIcon({ kind }: { kind: ArtifactKind }) {
  switch (kind) {
    case 'subtitles_srt':
    case 'subtitles_vtt':
      return <Subtitles className="h-4 w-4 text-sky-400" />;
    case 'storyboard_md':
      return <FileText className="h-4 w-4 text-emerald-400" />;
    case 'seo_pack':
      return <FileCode2 className="h-4 w-4 text-amber-400" />;
    case 'thumbnail_png':
      return <ImageIcon className="h-4 w-4 text-pink-400" />;
    case 'project_json':
      return <FileJson className="h-4 w-4 text-violet-400" />;
    case 'video_export':
      return <Film className="h-4 w-4 text-[#F87171]" />;
  }
}

export function ArtifactsView({
  activeReel,
  artifacts,
  onAddArtifacts,
  onDeleteArtifact,
  onClearArtifacts,
  onNotify,
}: ArtifactsViewProps) {
  const [filter, setFilter] = useState<FilterId>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(artifacts[0]?.id ?? null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return artifacts.filter((item) => {
      if (filter === 'subtitles' && item.kind !== 'subtitles_srt' && item.kind !== 'subtitles_vtt') {
        return false;
      }
      if (filter !== 'all' && filter !== 'subtitles' && item.kind !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.filename.toLowerCase().includes(q) ||
        item.reelTitle.toLowerCase().includes(q) ||
        getArtifactKindLabel(item.kind).toLowerCase().includes(q)
      );
    });
  }, [artifacts, filter, query]);

  const selected = useMemo(
    () => filtered.find((a) => a.id === selectedId) || filtered[0] || null,
    [filtered, selectedId]
  );

  const totalBytes = useMemo(
    () => artifacts.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [artifacts]
  );

  const handleGenerateOne = (item: ProjectArtifact) => {
    onAddArtifacts([item]);
    setSelectedId(item.id);
    onNotify(`Saved ${item.filename} to Free Artifacts.`, 'success');
  };

  const handleGenerateBundle = () => {
    const bundle = generateFreeArtifactBundle(activeReel);
    onAddArtifacts(bundle);
    setSelectedId(bundle[0]?.id ?? null);
    onNotify(`Generated ${bundle.length} free artifacts for "${activeReel.title.slice(0, 32)}".`, 'success');
  };

  const handleCopy = async (item: ProjectArtifact) => {
    if (item.kind === 'thumbnail_png' || item.kind === 'video_export') {
      onNotify('Download image or video artifacts directly.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(item.content);
      setCopiedId(item.id);
      onNotify(`Copied ${item.filename} to clipboard.`, 'success');
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      onNotify('Clipboard copy blocked by browser.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Free Plan Artifacts Header & Quick Generator */}
      <section className="rounded-xl border border-white/10 bg-[#11161F] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <FolderArchive className="h-5 w-5 text-[#E5484D]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Project Artifacts Library
              </h2>
              <span className="rounded border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                Free Plan · Local Storage
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Generate, preview, copy, and download reusable captions, storyboards, SEO packs, 3D snapshots, and portable project JSON with zero API cost.
            </p>
          </div>

          <div className="flex items-center gap-3 text-right">
            <div>
              <div className="font-mono text-sm font-semibold tabular-nums text-white">
                {artifacts.length} / {FREE_PLAN_MAX_ARTIFACTS}
              </div>
              <div className="text-[11px] text-slate-400">{formatArtifactBytes(totalBytes)} saved</div>
            </div>
            <button
              type="button"
              onClick={handleGenerateBundle}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#d53f44] whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Generate All Free
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          <span className="mr-1 text-[11px] font-medium text-slate-400">
            Active reel: <span className="text-slate-200">{activeReel.title.slice(0, 42)}</span>
          </span>
          {(
            [
              { label: 'SRT Subtitles', build: () => buildSrtArtifact(activeReel) },
              { label: 'WebVTT', build: () => buildVttArtifact(activeReel) },
              { label: 'Storyboard .md', build: () => buildStoryboardArtifact(activeReel) },
              { label: 'SEO Pack .txt', build: () => buildSeoPackArtifact(activeReel) },
              { label: 'Project .json', build: () => buildProjectJsonArtifact(activeReel) },
            ] as const
          ).map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={() => handleGenerateOne(btn.build())}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-[#E5484D]/50 hover:text-white whitespace-nowrap"
            >
              <Plus className="h-3 w-3 text-[#E5484D]" />
              {btn.label}
            </button>
          ))}
        </div>
      </section>

      {/* Search, Filters & Split List/Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        {/* Left List */}
        <section className="rounded-xl border border-white/10 bg-[#11161F] p-4 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search artifacts..."
              aria-label="Search artifacts"
              className="w-full rounded-lg border border-white/10 bg-[#0A0D12] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter artifacts by type">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                      : 'border-white/8 bg-[#18202C] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 bg-[#0A0D12]/60 px-4 py-10 text-center space-y-3">
              <FolderArchive className="mx-auto h-6 w-6 text-slate-600" />
              <div>
                <p className="text-xs font-medium text-slate-300">
                  {artifacts.length === 0 ? 'No saved artifacts yet' : 'No matching artifacts'}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {artifacts.length === 0
                    ? 'Free Plan artifacts run 100% locally in your browser with zero API usage.'
                    : 'Clear your search or switch filter tabs.'}
                </p>
              </div>
              {artifacts.length === 0 && (
                <button
                  type="button"
                  onClick={handleGenerateBundle}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#d53f44]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate Free Bundle
                </button>
              )}
            </div>
          ) : (
            <div className="max-h-[480px] space-y-1.5 overflow-y-auto pr-1">
              {filtered.map((item) => {
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-[#E5484D]/60 bg-[#E5484D]/12 text-white'
                        : 'border-white/6 bg-[#18202C]/70 text-slate-300 hover:border-white/18 hover:bg-[#18202C]'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">
                      <KindIcon kind={item.kind} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">{item.title}</div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                        <span className="truncate font-mono">{item.filename}</span>
                        <span className="shrink-0 tabular-nums">{formatArtifactBytes(item.sizeBytes)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {artifacts.length > 0 && (
            <div className="border-t border-white/10 pt-3 flex items-center justify-between">
              <span className="text-[11px] text-slate-500">Saved locally in this browser</span>
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="text-[11px] font-medium text-slate-400 hover:text-[#F87171] transition-colors"
                >
                  Clear All
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClearArtifacts();
                      setSelectedId(null);
                      setConfirmClear(false);
                      onNotify('Cleared local free artifacts.', 'info');
                    }}
                    className="rounded bg-[#E5484D]/20 px-2 py-0.5 text-[11px] font-semibold text-[#FCA5A5] hover:bg-[#E5484D]/30"
                  >
                    Confirm
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right Preview */}
        <section className="rounded-xl border border-white/10 bg-[#11161F] p-5 flex flex-col min-h-[380px]">
          {!selected ? (
            <div className="m-auto text-center max-w-xs">
              <Sparkles className="mx-auto mb-2.5 h-7 w-7 text-slate-600" />
              <h3 className="text-sm font-semibold text-white">Select or generate an artifact</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                All captions, storyboards, SEO packs, 3D thumbnails, and project JSON stay free on your device with instant copy and download.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <KindIcon kind={selected.kind} />
                    <h3 className="truncate text-sm font-semibold text-white">{selected.title}</h3>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-mono text-slate-300">{selected.filename}</span>
                    <span aria-hidden="true">·</span>
                    <span>{getArtifactKindLabel(selected.kind)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatArtifactBytes(selected.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(selected.createdAt).toLocaleString()}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {selected.kind !== 'thumbnail_png' && selected.kind !== 'video_export' && (
                    <button
                      type="button"
                      onClick={() => handleCopy(selected)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-white/25 hover:text-white transition-colors"
                    >
                      {copiedId === selected.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === selected.id ? 'Copied' : 'Copy'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      downloadArtifactFile(selected);
                      onNotify(`Downloaded ${selected.filename}.`, 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[#E5484D] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#d53f44] transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </button>
                  <button
                    type="button"
                    aria-label="Delete artifact"
                    onClick={() => {
                      onDeleteArtifact(selected.id);
                      onNotify(`Removed ${selected.filename}.`, 'info');
                    }}
                    className="inline-flex items-center justify-center rounded-md border border-white/10 bg-[#18202C] p-1.5 text-slate-400 hover:border-[#E5484D]/50 hover:text-[#FCA5A5] transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {selected.kind === 'thumbnail_png' ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-white/8 bg-[#0A0D12] p-4">
                  <img
                    src={selected.content}
                    alt={selected.title}
                    className="max-h-[420px] rounded-md object-contain"
                  />
                </div>
              ) : selected.kind === 'video_export' ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-white/8 bg-[#0A0D12] p-4">
                  <video
                    src={selected.content}
                    controls
                    className="max-h-[420px] w-full rounded-md object-contain"
                  />
                  <p className="text-[11px] text-slate-400">
                    Session video export — download now to keep permanently on your device.
                  </p>
                </div>
              ) : (
                <pre className="flex-1 overflow-auto rounded-lg border border-white/8 bg-[#0A0D12] p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap break-words max-h-[460px]">
                  {selected.content}
                </pre>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
