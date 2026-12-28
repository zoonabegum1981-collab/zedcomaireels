import { useMemo, useState } from 'react';
import { EyeOff, Loader2, Pin, RefreshCw, Send, Sparkles } from 'lucide-react';
import type { CommentItem, SocialPlatform } from '../types/studio';

interface CommentsViewProps {
  comments: CommentItem[];
  channelName: string;
  onUpdateComment: (updated: CommentItem) => void;
  onAutoReplyAll: () => Promise<void>;
  onSyncYouTubeComments: () => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function CommentsView({
  comments,
  channelName,
  onUpdateComment,
  onAutoReplyAll,
  onSyncYouTubeComments,
  onNotify,
}: CommentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'replied'>('all');
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatform>('all');
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [draftingId, setDraftingId] = useState<string | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [syncingYt, setSyncingYt] = useState(false);

  const pendingCount = useMemo(
    () => comments.filter((c) => c.status === 'pending').length,
    [comments]
  );

  const filtered = useMemo(
    () =>
      comments.filter((c) => {
        if (statusFilter === 'pending' && c.status !== 'pending') return false;
        if (statusFilter === 'replied' && c.status !== 'replied') return false;
        if (platformFilter !== 'all' && c.platform !== platformFilter) return false;
        return true;
      }),
    [comments, statusFilter, platformFilter]
  );

  const handleDraftReply = async (comment: CommentItem) => {
    setDraftingId(comment.id);
    try {
      const res = await fetch('/api/ai/comment-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commentText: comment.text,
          author: comment.author,
          reelTitle: comment.reelTitle,
          channelName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not draft reply.');
      setDraftReplies((prev) => ({ ...prev, [comment.id]: data.reply }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reply drafting failed.', 'error');
    } finally {
      setDraftingId(null);
    }
  };

  const handleSendReply = async (comment: CommentItem) => {
    const text = (draftReplies[comment.id] || '').trim();
    if (!text) {
      onNotify('Write or draft a reply first.', 'error');
      return;
    }

    if (comment.platform === 'youtube' && comment.externalCommentId) {
      try {
        const res = await fetch('/api/youtube/comments/reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            parentId: comment.externalCommentId,
            text,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not post live YouTube reply.');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Live YouTube reply failed.', 'error');
        return;
      }
    }

    onUpdateComment({
      ...comment,
      status: 'replied',
      replyText: text,
      repliedAt: new Date().toISOString(),
      repliedBy: 'human',
    });
    setDraftReplies((prev) => {
      const copy = { ...prev };
      delete copy[comment.id];
      return copy;
    });
    onNotify(
      comment.externalCommentId
        ? `Posted live reply to ${comment.authorHandle} on YouTube.`
        : `Reply saved for ${comment.authorHandle} on ${comment.platform}.`,
      'success'
    );
  };

  const handleBulkRun = async () => {
    setBulkRunning(true);
    try {
      await onAutoReplyAll();
    } finally {
      setBulkRunning(false);
    }
  };

  const handleSyncYt = async () => {
    setSyncingYt(true);
    try {
      await onSyncYouTubeComments();
    } finally {
      setSyncingYt(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#11161F] p-1">
            {(['all', 'pending', 'replied'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  statusFilter === s ? 'bg-[#1F2937] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {s === 'pending' ? `Pending (${pendingCount})` : s}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter comments by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as 'all' | SocialPlatform)}
            className="rounded-lg border border-white/10 bg-[#11161F] px-3 py-2 text-xs text-slate-200 focus:border-[#E5484D] focus:outline-none"
          >
            <option value="all">All Platforms</option>
            <option value="youtube">YouTube Shorts</option>
            <option value="instagram">Instagram Reels</option>
            <option value="facebook">Facebook Reels</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncYt}
            disabled={syncingYt}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {syncingYt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Sync YouTube
          </button>

          <button
            type="button"
            onClick={handleBulkRun}
            disabled={bulkRunning || pendingCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {bulkRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {bulkRunning ? 'Replying...' : `Auto-Reply Pending (${pendingCount})`}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#11161F] p-10 text-center text-sm text-slate-400">
            No comments match the selected filter.
          </div>
        ) : (
          filtered.map((comment) => {
            const draft = draftReplies[comment.id] ?? '';
            return (
              <article
                key={comment.id}
                className="rounded-xl border border-white/10 bg-[#11161F] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <div>
                    <span className="font-semibold text-white">{comment.author}</span>
                    <span className="ml-1.5 font-mono text-slate-500">{comment.authorHandle}</span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                    <span>
                      {comment.platform === 'youtube'
                        ? 'YouTube'
                        : comment.platform === 'instagram'
                          ? 'Instagram'
                          : 'Facebook'}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                    <span
                      className={`capitalize ${
                        comment.sentiment === 'positive'
                          ? 'text-emerald-400'
                          : comment.sentiment === 'question'
                            ? 'text-sky-400'
                            : comment.sentiment === 'negative'
                              ? 'text-red-400'
                              : 'text-slate-400'
                      }`}
                    >
                      {comment.sentiment}
                    </span>
                  </div>

                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                    {comment.likes} likes
                    <span aria-hidden="true" className="mx-1.5 text-slate-700">·</span>
                    {comment.status}
                  </span>
                </div>

                <p className="mt-2 text-sm text-slate-100">{comment.text}</p>
                <p className="mt-1 text-[11px] text-slate-500 truncate">
                  On: {comment.reelTitle}
                </p>

                {comment.replyText && (
                  <div className="mt-3 rounded-lg border border-white/8 bg-[#0C1118] px-3.5 py-2.5 text-xs text-slate-300">
                    <span className="font-medium text-emerald-400 mr-2">
                      {comment.repliedBy === 'agent' ? 'Agent Reply:' : 'Your Reply:'}
                    </span>
                    {comment.replyText}
                  </div>
                )}

                {comment.status !== 'replied' && (
                  <div className="mt-4 space-y-2">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        aria-label={`Reply to ${comment.author}`}
                        value={draft}
                        onChange={(e) =>
                          setDraftReplies((prev) => ({ ...prev, [comment.id]: e.target.value }))
                        }
                        onKeyDown={(e) => e.key === 'Enter' && handleSendReply(comment)}
                        placeholder="Write a reply or generate one automatically..."
                        className="flex-1 rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDraftReply(comment)}
                          disabled={draftingId === comment.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B] disabled:opacity-60 whitespace-nowrap"
                        >
                          {draftingId === comment.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          Draft Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendReply(comment)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#E5484D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] whitespace-nowrap"
                        >
                          <Send className="h-3 w-3" />
                          Send
                        </button>
                        <button
                          type="button"
                          aria-label={`Pin comment by ${comment.author}`}
                          onClick={() => onUpdateComment({ ...comment, status: 'pinned' })}
                          className="rounded-lg border border-white/10 bg-[#18202C] p-2 text-slate-400 hover:text-white"
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Hide comment by ${comment.author}`}
                          onClick={() => onUpdateComment({ ...comment, status: 'hidden' })}
                          className="rounded-lg border border-white/10 bg-[#18202C] p-2 text-slate-400 hover:text-red-400"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
