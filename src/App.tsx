import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bot,
  Calendar,
  Download,
  Film,
  Flame,
  FolderArchive,
  Link2,
  Menu,
  MessageSquare,
  Plus,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { StudioView, type StudioViewHandle } from './components/StudioView';
import { FreeMediaLabView } from './components/FreeMediaLabView';
import { ArtifactsView } from './components/ArtifactsView';
import { TrendsView } from './components/TrendsView';
import { ScheduleView } from './components/ScheduleView';
import { AgentsView } from './components/AgentsView';
import { CommentsView } from './components/CommentsView';
import { AnalyticsView } from './components/AnalyticsView';
import { ChannelsView } from './components/ChannelsView';
import {
  AVATAR_PRESETS,
  DEFAULT_BRAND,
  SEED_AGENTS,
  SEED_AGENT_LOGS,
  SEED_ANALYTICS_HISTORY,
  SEED_COMMENTS,
  SEED_REELS,
  SEED_TRENDS,
} from './data/seedData';
import {
  autoSpaceScheduleSlots,
  blobToBase64,
  buildAutoPilotFilename,
  buildLocalMovieStoryboard,
  computeStoryPerformanceInsights,
  detectScheduleSlotConflict,
  estimateScriptDurationSec,
  getTotalMovieDuration,
} from './utils/studioLogic';
import {
  FREE_PLAN_MAX_ARTIFACTS,
  generateFreeArtifactBundle,
  loadArtifactsFromStorage,
  saveArtifactsToStorage,
} from './utils/artifacts';
import type {
  AgentConfig,
  AgentId,
  AgentLogEntry,
  AnalyticsPoint,
  AutoPilotConfig,
  AutoPilotGenre,
  AutoPilotRunState,
  CommentItem,
  MovieScene,
  PlatformConnection,
  ProjectArtifact,
  ReelProject,
  SeriesEpisodeRecord,
  StoryPlotOutline,
  StorySeries,
  StudioView as StudioViewId,
  TrendItem,
} from './types/studio';

const STORAGE_KEY = 'zedcom_videoagent_state_v2';
const AUTOPILOT_STORAGE_KEY = 'zedcom_autopilot_config_v1';
const SERIES_STORAGE_KEY = 'zedcom_story_series_v1';

const DEFAULT_SERIES: StorySeries[] = [
  {
    id: 'series-neon-chai',
    title: 'Neon Chai Chronicles',
    genre: 'sci-fi',
    worldLore:
      'In a futuristic Mumbai where neon drones deliver chai at midnight, Kai and Nova uncover hidden signals inside everyday street gadgets.',
    mainCharacters: ['kai', 'nova'],
    episodes: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

function loadSeriesList(): StorySeries[] {
  try {
    const raw = localStorage.getItem(SERIES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as StorySeries[];
    }
  } catch {
    // Fallback to starter series
  }
  return DEFAULT_SERIES;
}

const DEFAULT_AUTOPILOT_CONFIG: AutoPilotConfig = {
  enabled: false,
  intervalMinutes: 180,
  genre: 'auto',
  topicSeed: '',
  language: 'hi-IN',
  aspectMode: 'vertical',
  targetMovieDurationSec: 65,
  multiCast: true,
  renderQuality: 'hd_1080p',
  privacyStatus: 'public',
  autoUpload: true,
  includeAmbientScore: true,
  autoScorePlot: true,
  useAnalyticsLoop: true,
  activeSeriesId: null,
  lastAutoRunAt: null,
  nextAutoRunAt: null,
  totalMoviesCreated: 0,
  totalUploaded: 0,
};

const INITIAL_AUTOPILOT_STATE: AutoPilotRunState = {
  running: false,
  stage: 'idle',
  stageMessage: '',
  renderPct: 0,
  voiceProgress: '',
  latestTitle: '',
  latestPlot: null,
  latestPlotScore: null,
  latestThumbnailUploaded: false,
  latestThumbnailUrl: '',
  latestSceneCount: 0,
  latestWatchUrl: '',
  latestDownloadUrl: '',
  latestDownloadName: '',
  latestUploadStatus: 'none',
  latestUploadNote: '',
  error: '',
  startedAt: null,
  completedAt: null,
};

function loadAutoPilotConfig(): AutoPilotConfig {
  try {
    const raw = localStorage.getItem(AUTOPILOT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AutoPilotConfig>;
      return { ...DEFAULT_AUTOPILOT_CONFIG, ...parsed };
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_AUTOPILOT_CONFIG;
}

interface PersistedState {
  reels: ReelProject[];
  activeReelId: string;
  trends: TrendItem[];
  comments: CommentItem[];
  agents: AgentConfig[];
  logs: AgentLogEntry[];
  analytics: AnalyticsPoint[];
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.reels) && parsed.reels.length > 0) {
        return {
          reels: parsed.reels,
          activeReelId: parsed.activeReelId || parsed.reels[0].id,
          trends: Array.isArray(parsed.trends) ? parsed.trends : SEED_TRENDS,
          comments: Array.isArray(parsed.comments) ? parsed.comments : SEED_COMMENTS,
          agents: Array.isArray(parsed.agents) ? parsed.agents : SEED_AGENTS,
          logs: Array.isArray(parsed.logs) ? parsed.logs : SEED_AGENT_LOGS,
          analytics: Array.isArray(parsed.analytics) ? parsed.analytics : SEED_ANALYTICS_HISTORY,
        };
      }
    }
  } catch {
    // Fallback to seed data
  }
  return {
    reels: SEED_REELS,
    activeReelId: SEED_REELS[0].id,
    trends: SEED_TRENDS,
    comments: SEED_COMMENTS,
    agents: SEED_AGENTS,
    logs: SEED_AGENT_LOGS,
    analytics: SEED_ANALYTICS_HISTORY,
  };
}

const NAV_ITEMS: Array<{ id: StudioViewId; label: string; icon: typeof Video; title: string; subtitle: string }> = [
  { id: 'studio', label: '3D Studio', icon: Video, title: '3D Reel Studio', subtitle: 'Customize avatars, synced voiceovers, branding, and export 9:16 reels' },
  { id: 'lab', label: 'Free Media Lab', icon: Wand2, title: 'Free Movie & Media Lab', subtitle: 'Zero-cost soundtrack composer, SVG thumbnail studio, mic transcriber, and free AI director chat' },
  { id: 'artifacts', label: 'Artifacts', icon: FolderArchive, title: 'Free Plan Artifacts', subtitle: 'Generate, preview, copy, and download SRT/VTT captions, storyboards, SEO packs, snapshots, and project JSON locally' },
  { id: 'trends', label: 'Viral Trends', icon: Flame, title: 'Viral Trend Radar', subtitle: 'Discover breakout Shorts & Reels topics and generate scripts automatically' },
  { id: 'schedule', label: 'Schedule', icon: Calendar, title: 'Channel Schedule', subtitle: 'Queue, space, copy metadata, and publish across YouTube, Instagram, and Facebook' },
  { id: 'agents', label: 'Agents', icon: Bot, title: 'Autonomous Agents', subtitle: 'Automate trend scouting, production, scheduling, and comment moderation' },
  { id: 'comments', label: 'Comments', icon: MessageSquare, title: 'Comment Manager', subtitle: 'Review sentiment and automate replies across all connected channels' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, title: 'Analytics & Monetization', subtitle: 'Track views, subscribers, likes, RPM, and Partner Program readiness' },
  { id: 'channels', label: 'Channels & APIs', icon: Link2, title: 'Channels & Platform APIs', subtitle: 'Connect YouTube, Instagram, and Facebook endpoints securely on the server' },
];

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [view, setView] = useState<StudioViewId>('studio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [reels, setReels] = useState<ReelProject[]>(initial.reels);
  const [activeReelId, setActiveReelId] = useState<string>(initial.activeReelId);
  const [trends, setTrends] = useState<TrendItem[]>(initial.trends);
  const [comments, setComments] = useState<CommentItem[]>(initial.comments);
  const [agents, setAgents] = useState<AgentConfig[]>(initial.agents);
  const [logs, setLogs] = useState<AgentLogEntry[]>(initial.logs);
  const [analytics, setAnalytics] = useState<AnalyticsPoint[]>(initial.analytics);
  const [liveSimulation, setLiveSimulation] = useState(false);
  const [soundtrackUrl, setSoundtrackUrl] = useState<string | null>(null);
  const [soundtrackLabel, setSoundtrackLabel] = useState<string>('');
  const [autoPilotConfig, setAutoPilotConfig] = useState<AutoPilotConfig>(() => loadAutoPilotConfig());
  const [autoPilotState, setAutoPilotState] = useState<AutoPilotRunState>(INITIAL_AUTOPILOT_STATE);
  const [seriesList, setSeriesList] = useState<StorySeries[]>(() => loadSeriesList());
  const [artifacts, setArtifacts] = useState<ProjectArtifact[]>(() => {
    const existing = loadArtifactsFromStorage();
    if (existing.length > 0) return existing;
    const starterReel =
      initial.reels.find((r) => r.id === initial.activeReelId) || initial.reels[0];
    if (!starterReel) return [];
    const seeded = generateFreeArtifactBundle(starterReel);
    saveArtifactsToStorage(seeded);
    return seeded;
  });
  const [youtubeCanUpload, setYoutubeCanUpload] = useState(false);
  const [exeModalOpen, setExeModalOpen] = useState(false);

  const handleAddArtifacts = useCallback((items: ProjectArtifact[]) => {
    setArtifacts((prev) => {
      const next = [...items, ...prev].slice(0, FREE_PLAN_MAX_ARTIFACTS);
      saveArtifactsToStorage(next);
      return next;
    });
  }, []);

  const handleDeleteArtifact = useCallback((id: string) => {
    setArtifacts((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveArtifactsToStorage(next);
      return next;
    });
  }, []);

  const handleClearArtifacts = useCallback(() => {
    setArtifacts([]);
    saveArtifactsToStorage([]);
  }, []);

  const studioViewRef = useRef<StudioViewHandle | null>(null);
  const cancelAutoPilotRef = useRef(false);
  const autoPilotRunningRef = useRef(false);
  const autoPilotDownloadUrlRef = useRef('');

  const [platforms, setPlatforms] = useState<PlatformConnection[]>([
    {
      platform: 'youtube',
      displayName: 'YouTube Data API v3',
      connected: false,
      source: 'none',
      maskedKeyPreview: '',
      accountId: '',
      handle: '@zedcomai',
      apiEndpoint: 'https://www.googleapis.com/youtube/v3',
      webhookUrl: '',
      defaultVisibility: 'public',
      autoUpload: true,
      autoReplyComments: true,
      postsPerDay: 2,
      lastSyncedAt: null,
      followerCount: 8420,
    },
    {
      platform: 'instagram',
      displayName: 'Instagram Graph API',
      connected: false,
      source: 'none',
      maskedKeyPreview: '',
      accountId: '',
      handle: '@zedcom.reels',
      apiEndpoint: 'https://graph.facebook.com/v21.0',
      webhookUrl: '',
      defaultVisibility: 'public',
      autoUpload: true,
      autoReplyComments: true,
      postsPerDay: 2,
      lastSyncedAt: null,
      followerCount: 5180,
      deferred: true,
    },
    {
      platform: 'facebook',
      displayName: 'Facebook Graph API',
      connected: false,
      source: 'none',
      maskedKeyPreview: '',
      accountId: '',
      handle: 'ZEDCOM Tech Daily',
      apiEndpoint: 'https://graph.facebook.com/v21.0',
      webhookUrl: '',
      defaultVisibility: 'public',
      autoUpload: false,
      autoReplyComments: true,
      postsPerDay: 1,
      lastSyncedAt: null,
      followerCount: 3290,
      deferred: true,
    },
  ]);

  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  }, []);

  // Persist non-sensitive workspace state in localStorage (skip base64 audio & thumbnail blobs to stay compact)
  useEffect(() => {
    try {
      const compactReels = reels.map(({ audioBase64: _skip, thumbnailDataUrl: _thumb, ...rest }) => rest);
      const payload: PersistedState = {
        reels: compactReels,
        activeReelId,
        trends,
        comments,
        agents,
        logs: logs.slice(0, 40),
        analytics,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [reels, activeReelId, trends, comments, agents, logs, analytics]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTOPILOT_STORAGE_KEY, JSON.stringify(autoPilotConfig));
    } catch {
      // Ignore quota errors
    }
  }, [autoPilotConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(SERIES_STORAGE_KEY, JSON.stringify(seriesList));
    } catch {
      // Ignore quota errors
    }
  }, [seriesList]);

  useEffect(() => {
    return () => {
      if (autoPilotDownloadUrlRef.current) {
        URL.revokeObjectURL(autoPilotDownloadUrlRef.current);
      }
    };
  }, []);

  const fetchPlatforms = useCallback(async () => {
    try {
      const [platRes, diagRes] = await Promise.all([
        fetch('/api/platforms'),
        fetch('/api/youtube/diagnostics').catch(() => null),
      ]);
      if (platRes.ok) {
        const data = await platRes.json();
        if (Array.isArray(data.platforms)) {
          setPlatforms(data.platforms);
        }
      }
      if (diagRes && diagRes.ok) {
        const diag = await diagRes.json();
        setYoutubeCanUpload(Boolean(diag?.readiness?.canUploadShorts));
      }
    } catch {
      // Ignore initial network hiccup
    }
  }, []);

  useEffect(() => {
    fetchPlatforms();
  }, [fetchPlatforms]);

  // Optional demo real-time growth ticker on Analytics view
  useEffect(() => {
    if (!liveSimulation) return;
    const timer = window.setInterval(() => {
      setAnalytics((prev) => {
        if (prev.length === 0) return prev;
        const copy = [...prev];
        const last = { ...copy[copy.length - 1] };
        const addViews = 140 + Math.floor(Math.random() * 210);
        const addSubs = Math.random() > 0.45 ? 1 + Math.floor(Math.random() * 3) : 0;
        const addLikes = Math.floor(addViews * 0.085);
        last.views += addViews;
        last.youtubeViews += Math.round(addViews * 0.6);
        last.instagramViews += Math.round(addViews * 0.27);
        last.facebookViews += Math.round(addViews * 0.13);
        last.subscribers += addSubs;
        last.likes += addLikes;
        last.revenueUsd = Math.round((last.revenueUsd + (addViews / 1000) * 0.24) * 100) / 100;
        copy[copy.length - 1] = last;
        return copy;
      });
      setReels((prev) =>
        prev.map((r, idx) =>
          idx === 0 && r.status === 'published'
            ? {
                ...r,
                views: r.views + 45 + Math.floor(Math.random() * 60),
                likes: r.likes + 4 + Math.floor(Math.random() * 6),
              }
            : r
        )
      );
    }, 3000);
    return () => window.clearInterval(timer);
  }, [liveSimulation]);

  const activeReel = useMemo(
    () => reels.find((r) => r.id === activeReelId) || reels[0],
    [reels, activeReelId]
  );

  const pendingCommentCount = useMemo(
    () => comments.filter((c) => c.status === 'pending').length,
    [comments]
  );

  const scheduledCount = useMemo(
    () => reels.filter((r) => r.status === 'scheduled').length,
    [reels]
  );

  const storyInsights = useMemo(
    () => computeStoryPerformanceInsights(reels),
    [reels]
  );

  const appendLog = (entry: Omit<AgentLogEntry, 'id' | 'timestamp'>) => {
    setLogs((prev) => [
      {
        ...entry,
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      },
      ...prev.slice(0, 39),
    ]);
  };

  const handleUpdateReel = (updated: ReelProject) => {
    setReels((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleCreateBlankReel = () => {
    const newId = `reel-${Date.now()}`;
    const preset = AVATAR_PRESETS[reels.length % AVATAR_PRESETS.length];
    const nextSlot = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const created: ReelProject = {
      id: newId,
      title: 'नई हिंदी 3D रील',
      hook: 'आज हर टॉप क्रिएटर यही एक बदलाव कर रहा है।',
      script:
        'आज हर टॉप क्रिएटर यही एक बदलाव कर रहा है। घंटों एडिटिंग करने के बजाय ऑटोमेटेड 3D होस्ट मिनटों में शानदार हिंदी रील्स बना रहे हैं। अभी चैनल को फॉलो करें और कमेंट में गाइड लिखें।',
      description: 'ZEDCOM VideoAgent AI में बनाई गई हिंदी 3D रील।',
      tags: ['hindishorts', 'hindireels', 'reelsindia', 'ai', 'shorts'],
      niche: 'AI & टेक हिंदी',
      language: 'hi-IN',
      deliveryMode: 'talk',
      platforms: (() => {
        const active = platforms.filter((p) => !p.deferred).map((p) => p.platform);
        return active.length > 0 ? active : ['youtube'];
      })(),
      status: 'draft',
      scheduledAt: nextSlot,
      durationSec: 18,
      avatar: { ...preset.defaults, stage: 'obsidian', camera: 'waist', language: 'hi-IN' },
      brand: { ...DEFAULT_BRAND },
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      subscribersGained: 0,
      avgRetentionPct: 0,
      viralScore: 80,
      createdAt: new Date().toISOString(),
    };
    setReels((prev) => [created, ...prev]);
    setActiveReelId(newId);
    setView('studio');
    notify('नई हिंदी 3D रील ड्राफ्ट तैयार हो गई।', 'success');
  };

  const handleScheduleReel = (reel: ReelProject) => {
    const conflict = detectScheduleSlotConflict(reels, reel.scheduledAt, reel.id);
    const updated: ReelProject = { ...reel, status: 'scheduled' };
    handleUpdateReel(updated);
    if (conflict) {
      notify(`Queued to schedule (note: within 90m of "${conflict.title.slice(0, 26)}").`, 'info');
    } else {
      notify('Reel queued to publishing schedule.', 'success');
    }
    setView('schedule');
  };

  const handleDeleteReel = (reelId: string) => {
    setReels((prev) => {
      if (prev.length <= 1) {
        notify('Keep at least one project in the studio.', 'info');
        return prev;
      }
      const next = prev.filter((r) => r.id !== reelId);
      if (activeReelId === reelId) setActiveReelId(next[0].id);
      return next;
    });
    notify('Removed reel from queue.', 'info');
  };

  const handleAutoSpaceSlots = () => {
    const { updatedReels, adjustedCount } = autoSpaceScheduleSlots(reels, 120);
    setReels(updatedReels);
    if (adjustedCount > 0) {
      notify(`Auto-spaced ${adjustedCount} scheduled reel slot(s) at least 2 hours apart.`, 'success');
    } else {
      notify('All scheduled slots already have clean spacing.', 'info');
    }
  };

  const handleSyncYouTubeComments = async () => {
    try {
      const res = await fetch('/api/youtube/comments');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not sync YouTube comments.');
      const incoming = Array.isArray(data.comments) ? (data.comments as CommentItem[]) : [];
      if (incoming.length === 0) {
        notify('Connected to YouTube, no recent comment threads found.', 'info');
        return;
      }
      let added = 0;
      setComments((prev) => {
        const existingIds = new Set(prev.map((c) => c.externalCommentId || c.id));
        const fresh = incoming.filter((c) => !existingIds.has(c.externalCommentId || c.id));
        added = fresh.length;
        return fresh.length > 0 ? [...fresh, ...prev] : prev;
      });
      appendLog({
        agentId: 'comment_manager',
        agentName: 'Comment Manager',
        outcome: 'success',
        message: `Synced ${incoming.length} YouTube comment thread(s) (${added} new)`,
      });
      notify(
        added > 0
          ? `Imported ${added} new YouTube comments.`
          : 'YouTube comments are already up to date.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'YouTube comment sync failed.', 'error');
    }
  };

  const handleCreateReelFromTrend = async (trend: TrendItem) => {
    const nextSlot = new Date(Date.now() + (reels.length + 1) * 4 * 3600 * 1000).toISOString();
    const preset = AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)];

    let title = trend.title;
    let hook = trend.hook;
    let script = `${trend.hook} ${trend.angle} Follow ${DEFAULT_BRAND.channelName} and drop a comment if you want the full breakdown.`;
    let description = trend.angle;
    let tags = trend.suggestedTags;

    try {
      const res = await fetch('/api/ai/generate-reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: `${trend.title} — ${trend.hook}`,
          channelName: DEFAULT_BRAND.channelName,
          niche: trend.niche,
          language: 'hi-IN',
          deliveryMode: 'talk',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        title = data.title || title;
        hook = data.hook || hook;
        script = data.script || script;
        description = data.description || description;
        tags = Array.isArray(data.tags) && data.tags.length > 0 ? data.tags : tags;
        notify('Generated full viral Hindi script from live trend.', 'success');
      } else {
        const errData = await res.json().catch(() => ({}));
        notify(errData.error || 'Loaded trend angle directly into studio.', 'info');
      }
    } catch {
      notify('Loaded trend angle directly into studio.', 'info');
    }

    const newReel: ReelProject = {
      id: `reel-${Date.now()}`,
      title,
      hook,
      script,
      description,
      tags,
      niche: trend.niche,
      language: 'hi-IN',
      deliveryMode: 'talk',
      platforms: (() => {
        const active = platforms.filter((p) => !p.deferred).map((p) => p.platform);
        return active.length > 0 ? active : ['youtube'];
      })(),
      status: 'draft',
      scheduledAt: nextSlot,
      durationSec: estimateScriptDurationSec(script, 'hi-IN'),
      avatar: { ...preset.defaults, stage: 'obsidian', camera: 'waist', language: 'hi-IN' },
      brand: { ...DEFAULT_BRAND },
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      subscribersGained: 0,
      avgRetentionPct: 0,
      viralScore: Math.min(98, Math.round(trend.velocityPct / 2.2)),
      createdAt: new Date().toISOString(),
      sourceTrendId: trend.id,
    };

    setReels((prev) => [newReel, ...prev]);
    setActiveReelId(newReel.id);
    setView('studio');
  };

  const handleAutoReplyAll = async () => {
    const pending = comments.filter((c) => c.status === 'pending').slice(0, 6);
    if (pending.length === 0) {
      notify('All comments are already handled.', 'info');
      return;
    }

    try {
      const res = await fetch('/api/ai/batch-comment-replies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comments: pending.map((c) => ({
            id: c.id,
            author: c.author,
            reelTitle: c.reelTitle,
            text: c.text,
          })),
          channelName: activeReel.brand.channelName,
          language: activeReel.language || 'hi-IN',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto-reply batch failed.');
      const replyMap = new Map<string, string>();
      for (const item of data.replies || []) {
        if (item?.id && item?.reply) replyMap.set(String(item.id), String(item.reply));
      }
      if (replyMap.size === 0) throw new Error('No replies were generated.');

      setComments((prev) =>
        prev.map((c) =>
          replyMap.has(c.id)
            ? {
                ...c,
                status: 'replied',
                replyText: replyMap.get(c.id),
                repliedAt: new Date().toISOString(),
                repliedBy: 'agent',
              }
            : c
        )
      );
      appendLog({
        agentId: 'comment_manager',
        agentName: 'Comment Manager',
        outcome: 'success',
        message: `Auto-replied to ${replyMap.size} pending viewer comments`,
      });
      notify(`Posted ${replyMap.size} automated comment replies.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Auto-reply failed.', 'error');
    }
  };

  const handleRunAgent = async (id: AgentId) => {
    setAgents((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'running' } : a)));

    try {
      if (id === 'trend_scout') {
        const res = await fetch('/api/ai/trends', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            niche: 'AI tools and creator growth',
            platform: 'youtube',
            language: 'hi-IN',
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Trend Scout failed.');
        if (Array.isArray(data.trends) && data.trends.length > 0) {
          setTrends(data.trends);
        }
        const count = data.trends?.length ?? 0;
        setAgents((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'idle',
                  lastRunAt: new Date().toISOString(),
                  totalRuns: a.totalRuns + 1,
                  itemsProcessed: a.itemsProcessed + count,
                  lastSummary: `Refreshed radar with ${count} live breakout topics.`,
                }
              : a
          )
        );
        appendLog({
          agentId: id,
          agentName: 'Trend Scout',
          outcome: 'success',
          message: `Discovered ${count} trending topics for Shorts & Reels`,
          detail: data.trends?.[0]?.title,
        });
        notify(`Trend Scout found ${count} new viral topics.`, 'success');
      } else if (id === 'reel_producer') {
        const topTrend = trends[0];
        if (!topTrend) throw new Error('Run Trend Scout first to feed topics.');
        await handleCreateReelFromTrend(topTrend);
        setAgents((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'idle',
                  lastRunAt: new Date().toISOString(),
                  totalRuns: a.totalRuns + 1,
                  itemsProcessed: a.itemsProcessed + 1,
                  lastSummary: `Generated draft reel: "${topTrend.title}".`,
                }
              : a
          )
        );
        appendLog({
          agentId: id,
          agentName: '3D Reel Producer',
          outcome: 'success',
          message: `Built 3D reel draft from "${topTrend.title}"`,
        });
      } else if (id === 'publisher') {
        const queued = reels.filter((r) => r.status === 'scheduled');
        const activePlatforms = platforms.filter((p) => !p.deferred);
        const deferredNames = platforms
          .filter((p) => p.deferred && !p.connected)
          .map((p) => (p.platform === 'youtube' ? 'YouTube' : p.platform === 'instagram' ? 'Instagram' : 'Facebook'));
        const connectedCount = activePlatforms.filter((p) => p.connected).length;
        const deferredNote =
          deferredNames.length > 0 ? `; ${deferredNames.join(', ')} saved for later` : '';
        const summary =
          queued.length > 0
            ? `Verified ${queued.length} queued reels (${connectedCount}/${activePlatforms.length} active APIs connected${deferredNote}).`
            : 'Queue is clear. Move a draft from 3D Studio to schedule.';
        setAgents((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'idle',
                  lastRunAt: new Date().toISOString(),
                  totalRuns: a.totalRuns + 1,
                  itemsProcessed: a.itemsProcessed + queued.length,
                  lastSummary: summary,
                }
              : a
          )
        );
        appendLog({
          agentId: id,
          agentName: 'Publisher & Scheduler',
          outcome: connectedCount > 0 ? 'success' : 'warning',
          message: summary,
        });
        notify(summary, connectedCount > 0 ? 'success' : 'info');
      } else if (id === 'comment_manager') {
        await handleAutoReplyAll();
        setAgents((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  status: 'idle',
                  lastRunAt: new Date().toISOString(),
                  totalRuns: a.totalRuns + 1,
                  lastSummary: 'Completed automated comment moderation pass.',
                }
              : a
          )
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Agent run encountered an error.';
      setAgents((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: 'error', lastSummary: msg } : a))
      );
      appendLog({
        agentId: id,
        agentName: agents.find((a) => a.id === id)?.name || id,
        outcome: 'error',
        message: msg,
      });
      notify(msg, 'error');
    }
  };

  const handleRunYouTubePipeline = async () => {
    const deferredNames = platforms
      .filter((p) => p.deferred && !p.connected)
      .map((p) => (p.platform === 'youtube' ? 'YouTube' : p.platform === 'instagram' ? 'Instagram' : 'Facebook'));
    const deferredNote = deferredNames.length > 0 ? ` (${deferredNames.join(', ')} deferred)` : '';
    appendLog({
      agentId: 'publisher',
      agentName: 'YouTube Pipeline',
      outcome: 'success',
      message: `Started full YouTube Shorts automation sequence${deferredNote}`,
    });
    await handleRunAgent('trend_scout');
    await handleRunAgent('reel_producer');
    handleAutoSpaceSlots();
    await handleRunAgent('publisher');
    await handleRunAgent('comment_manager');
    notify('Completed YouTube Shorts automation pipeline.', 'success');
  };

  const handleUpdateAutoPilotConfig = useCallback((patch: Partial<AutoPilotConfig>) => {
    setAutoPilotConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleCreateSeries = useCallback(
    (title: string, genre: AutoPilotGenre, worldLore: string) => {
      const trimmedTitle = title.trim();
      if (!trimmedTitle) return;
      const created: StorySeries = {
        id: `series-${Date.now()}`,
        title: trimmedTitle,
        genre,
        worldLore:
          worldLore.trim() ||
          `Recurring ${genre} short-film series starring Kai and Nova with connected cliffhangers.`,
        mainCharacters: ['kai', 'nova'],
        episodes: [],
        createdAt: new Date().toISOString(),
      };
      setSeriesList((prev) => [created, ...prev]);
      setAutoPilotConfig((prev) => ({ ...prev, activeSeriesId: created.id, genre }));
      notify(`Created series "${trimmedTitle}" for episode continuity.`, 'success');
    },
    [notify]
  );

  const handleDeleteSeries = useCallback(
    (id: string) => {
      setSeriesList((prev) => prev.filter((s) => s.id !== id));
      setAutoPilotConfig((prev) =>
        prev.activeSeriesId === id ? { ...prev, activeSeriesId: null } : prev
      );
      notify('Deleted story series.', 'info');
    },
    [notify]
  );

  const handleCancelAutoPilot = useCallback(() => {
    cancelAutoPilotRef.current = true;
    setAutoPilotState((prev) => ({
      ...prev,
      stageMessage: 'Stopping after current step...',
    }));
  }, []);

  const handleLaunchAutoPilot = useCallback(async () => {
    if (autoPilotRunningRef.current) return;
    autoPilotRunningRef.current = true;
    cancelAutoPilotRef.current = false;

    const cfg = autoPilotConfig;
    const ensureNotCancelled = () => {
      if (cancelAutoPilotRef.current) {
        throw new Error('AUTO_PILOT_CANCELLED');
      }
    };

    const setStage = (patch: Partial<AutoPilotRunState>) => {
      setAutoPilotState((prev) => ({ ...prev, ...patch }));
    };

    setAutoPilotState({
      ...INITIAL_AUTOPILOT_STATE,
      running: true,
      stage: 'story',
      stageMessage: 'Inventing an original story concept...',
      startedAt: new Date().toISOString(),
    });

    try {
      const activeSeries = cfg.activeSeriesId
        ? seriesList.find((s) => s.id === cfg.activeSeriesId) || null
        : null;
      const nextEpisodeNumber = activeSeries ? activeSeries.episodes.length + 1 : undefined;
      const seriesContext = activeSeries
        ? {
            seriesTitle: activeSeries.title,
            worldLore: activeSeries.worldLore,
            nextEpisodeNumber,
            previousEpisodes: activeSeries.episodes.slice(-3).map((ep) => ({
              episodeNumber: ep.episodeNumber,
              title: ep.title,
              summary: ep.summary,
              cliffhanger: ep.cliffhanger,
            })),
          }
        : undefined;
      const analyticsHints =
        cfg.useAnalyticsLoop && storyInsights.analyzedCount > 0
          ? {
              topGenre: storyInsights.topGenre || undefined,
              winningHookTip: storyInsights.winningHookTip,
              recommendationSummary: storyInsights.recommendationSummary,
            }
          : undefined;

      const requestStoryDraft = async (improvementFeedback?: string) => {
        const res = await fetch('/api/ai/auto-story-plot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            topic: cfg.topicSeed.trim() || undefined,
            genre: activeSeries ? activeSeries.genre : cfg.genre,
            language: cfg.language,
            channelName: activeReel.brand.channelName || DEFAULT_BRAND.channelName,
            targetDurationSec: cfg.targetMovieDurationSec || (cfg.aspectMode === 'cinema' ? 65 : 22),
            multiCast: cfg.multiCast,
            seriesContext,
            analyticsHints,
            improvementFeedback,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Story & plot generation failed.');
        }
        return data as Record<string, any>;
      };

      const scoreDraft = async (draft: Record<string, any>) => {
        try {
          const res = await fetch('/api/ai/score-plot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: String(draft.title || ''),
              hook: String(draft.hook || ''),
              logline: String(draft.logline || ''),
              script: String(draft.script || ''),
            }),
          });
          if (!res.ok) return null;
          const data = await res.json().catch(() => null);
          if (!data || typeof data.overall !== 'number') return null;
          return {
            overall: Math.max(0, Math.min(100, Math.round(data.overall))),
            improvementTip: String(data.improvementTip || ''),
          };
        } catch {
          return null;
        }
      };

      // Stage 1 & 2: Autonomous Story & 4-Beat Plot Development (+ optional quality gate)
      let storyData = await requestStoryDraft();
      ensureNotCancelled();

      let plotScore: number | null = null;
      if (cfg.autoScorePlot) {
        setStage({
          stage: 'plot',
          stageMessage: 'Scoring story hook & retention potential...',
        });
        const firstScore = await scoreDraft(storyData);
        if (firstScore) {
          plotScore = firstScore.overall;
          if (firstScore.overall < 72 && firstScore.improvementTip) {
            setStage({
              stage: 'plot',
              stageMessage: `Refining hook (draft scored ${firstScore.overall}/100)...`,
              latestPlotScore: firstScore.overall,
            });
            ensureNotCancelled();
            const retryData = await requestStoryDraft(firstScore.improvementTip);
            const retryScore = await scoreDraft(retryData);
            if (!retryScore || retryScore.overall >= firstScore.overall) {
              storyData = retryData;
              plotScore = retryScore ? retryScore.overall : firstScore.overall;
            }
          }
        }
      }
      ensureNotCancelled();

      const storyPlot: StoryPlotOutline = {
        logline: String(storyData.logline || ''),
        genre: String(storyData.genre || (activeSeries ? activeSeries.genre : cfg.genre)),
        cliffhanger: storyData.cliffhanger ? String(storyData.cliffhanger) : undefined,
        plotActs: {
          setup: String(storyData?.plotActs?.setup || ''),
          conflict: String(storyData?.plotActs?.conflict || ''),
          twist: String(storyData?.plotActs?.twist || ''),
          resolution: String(storyData?.plotActs?.resolution || ''),
        },
      };

      const chosenTitle = String(storyData.title || '3D Auto Movie');
      const chosenHook = String(storyData.hook || '');
      const chosenScript = String(storyData.script || chosenHook);
      const chosenDesc = String(storyData.description || storyPlot.logline);
      const chosenTags =
        Array.isArray(storyData.tags) && storyData.tags.length > 0
          ? (storyData.tags as string[])
          : ['hindishorts', '3dstory', 'shorts'];

      setStage({
        stage: 'plot',
        stageMessage: `Developed 4-beat plot for "${chosenTitle}"${plotScore !== null ? ` (${plotScore}/100)` : ''}`,
        latestTitle: chosenTitle,
        latestPlot: storyPlot,
        latestPlotScore: plotScore,
      });

      const preset = AVATAR_PRESETS[Math.floor(Math.random() * AVATAR_PRESETS.length)];
      const newId = `auto-${Date.now()}`;
      const baseAvatar = {
        ...preset.defaults,
        stage: 'obsidian' as const,
        camera: 'waist' as const,
        language: cfg.language,
        realismMode: 'human' as const,
      };

      // Stage 3: Multi-Scene 3D Movie Storyboard
      setStage({
        stage: 'storyboard',
        stageMessage: 'Directing multi-scene 3D camera cuts and cast...',
      });

      let scenes: MovieScene[] = [];
      try {
        const sbRes = await fetch('/api/ai/generate-movie-storyboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: chosenTitle,
            script: chosenScript,
            primaryAvatarId: baseAvatar.id,
            primaryVoice: baseAvatar.voice,
            language: cfg.language,
            multiCast: cfg.multiCast,
          }),
        });
        const sbData = await sbRes.json().catch(() => ({}));
        if (sbRes.ok && Array.isArray(sbData.scenes) && sbData.scenes.length > 0) {
          scenes = sbData.scenes as MovieScene[];
        }
      } catch {
        // Fallback cleanly to deterministic local storyboard
      }
      if (scenes.length === 0) {
        scenes = buildLocalMovieStoryboard(chosenScript, baseAvatar, cfg.language, cfg.multiCast);
      }
      ensureNotCancelled();

      setStage({
        latestSceneCount: scenes.length,
        stage: 'voice',
        voiceProgress: `0/${scenes.length}`,
        stageMessage: `Synthesizing AI voiceovers for ${scenes.length} scene(s)...`,
      });

      // Stage 4: Free AI Voiceover Synthesis per scene (resilient fallback per clip)
      const voicedScenes: MovieScene[] = [...scenes];
      let voicedCount = 0;
      for (let i = 0; i < voicedScenes.length; i++) {
        ensureNotCancelled();
        setStage({ voiceProgress: `${i + 1}/${voicedScenes.length}` });
        const sc = voicedScenes[i];
        if (!sc.dialogue.trim()) continue;
        try {
          const voRes = await fetch('/api/ai/voiceover', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: sc.dialogue,
              voice: sc.voice,
              style:
                sc.mood === 'dramatic'
                  ? 'Dramatic expressive cinematic storyteller'
                  : sc.mood === 'excited'
                    ? 'Energetic engaging narrator'
                    : baseAvatar.voiceStyle,
              language: cfg.language,
              deliveryMode: 'talk',
            }),
          });
          if (voRes.ok) {
            const voData = await voRes.json();
            if (voData?.audioBase64) {
              voicedScenes[i] = { ...sc, audioBase64: String(voData.audioBase64) };
              voicedCount++;
            }
          }
        } catch {
          // Continue cleanly if one TTS clip fails
        }
      }

      const totalMovieDur = Math.min(180, Math.max(6, getTotalMovieDuration(voicedScenes)));
      const newReel: ReelProject = {
        id: newId,
        title: chosenTitle,
        hook: chosenHook,
        script: chosenScript,
        description: chosenDesc,
        tags: chosenTags,
        niche: String(storyData.niche || `${storyPlot.genre} Stories`),
        language: cfg.language,
        deliveryMode: 'talk',
        platforms: ['youtube'],
        status: 'rendering',
        scheduledAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
        durationSec: totalMovieDur,
        avatar: baseAvatar,
        brand: { ...DEFAULT_BRAND, channelName: activeReel.brand.channelName || DEFAULT_BRAND.channelName },
        views: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        subscribersGained: 0,
        avgRetentionPct: 0,
        viralScore: 88,
        createdAt: new Date().toISOString(),
        movieScenes: voicedScenes,
        cinematicFx: {
          colorGrade: 'teal_orange',
          letterbox: cfg.aspectMode === 'cinema',
          vignette: true,
          filmGrain: true,
          lensFlare: true,
          particles: true,
          transition: 'seamless_glide',
        },
        storyPlot,
        autoGenerated: true,
        seriesId: activeSeries?.id,
        episodeNumber: nextEpisodeNumber,
        plotQualityScore: plotScore ?? undefined,
      };

      setReels((prev) => [newReel, ...prev]);
      setActiveReelId(newId);
      setView('studio');

      setStage({
        stage: 'render',
        renderPct: 0,
        stageMessage: `Filming 3D movie (${voicedScenes.length} scenes, ${voicedCount} voiced)...`,
      });

      // Wait briefly for StudioView & ReelStage3D WebGL stage to mount with the new reel
      let readyTries = 0;
      while (!studioViewRef.current && readyTries < 20) {
        await new Promise((r) => setTimeout(r, 150));
        readyTries++;
      }
      if (!studioViewRef.current) {
        throw new Error('Could not initialize 3D stage for autonomous movie export.');
      }
      await new Promise((r) => setTimeout(r, 320));
      ensureNotCancelled();

      // Stage 5: Render 3D Movie with Baked Audio & Karaoke Subtitles
      const videoBlob = await studioViewRef.current.exportMovieBlob({
        scenes: voicedScenes,
        durationSec: totalMovieDur,
        aspectMode: cfg.aspectMode,
        renderQuality: cfg.renderQuality,
        includeAmbientScore: cfg.includeAmbientScore,
        uploadSafeBitrate: true,
        onProgress: (pct) => setStage({ renderPct: pct }),
      });
      ensureNotCancelled();

      // Capture JPEG thumbnail from the mounted 3D stage for YouTube custom thumbnail upload
      let thumbnailDataUrl = '';
      try {
        thumbnailDataUrl = studioViewRef.current.captureThumbnailDataUrl?.() || '';
      } catch {
        thumbnailDataUrl = '';
      }

      const fileName = buildAutoPilotFilename(chosenTitle, cfg.renderQuality);
      if (autoPilotDownloadUrlRef.current) {
        URL.revokeObjectURL(autoPilotDownloadUrlRef.current);
      }
      const downloadUrl = URL.createObjectURL(videoBlob);
      autoPilotDownloadUrlRef.current = downloadUrl;

      // Stage 6: SEO Tag Optimization + Direct YouTube Upload (or safe local save + queue)
      setStage({
        stage: 'upload',
        renderPct: 100,
        stageMessage: cfg.autoUpload
          ? 'Optimizing SEO tags and uploading movie to YouTube...'
          : 'Optimizing SEO tags and packaging finished movie...',
        latestDownloadUrl: downloadUrl,
        latestDownloadName: fileName,
        latestThumbnailUrl: thumbnailDataUrl,
      });

      let finalTitle = chosenTitle;
      let finalHook = chosenHook;
      let finalTags = chosenTags;
      try {
        const optRes = await fetch('/api/ai/optimize-tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: chosenTitle,
            script: chosenScript,
            tags: chosenTags,
            language: cfg.language,
          }),
        });
        if (optRes.ok) {
          const opt = await optRes.json();
          finalTitle = String(opt.optimizedTitle || finalTitle).slice(0, 100);
          finalHook = String(opt.optimizedHook || finalHook);
          if (Array.isArray(opt.tags) && opt.tags.length > 0) finalTags = opt.tags;
        }
      } catch {
        // Keep generated tags on hiccup
      }

      let uploaded = false;
      let thumbnailUploaded = false;
      let watchUrl = '';
      let videoId = '';
      let uploadNote = '';
      let uploadStatus: AutoPilotRunState['latestUploadStatus'] = 'skipped';

      const maxUploadBytes = 32 * 1024 * 1024;
      if (!cfg.autoUpload) {
        uploadStatus = 'skipped';
        uploadNote = 'Auto-upload disabled — movie saved for download and queued in Schedule.';
      } else if (!youtubeCanUpload) {
        uploadStatus = 'queued_local';
        uploadNote =
          'YouTube OAuth upload credentials are not set yet — downloaded .webm and queued metadata in Schedule for 1-click upload later.';
      } else if (videoBlob.size > maxUploadBytes) {
        uploadStatus = 'queued_local';
        uploadNote =
          'Rendered file exceeded 32 MB API limit — downloaded .webm locally. Switch Quality to 1080p HD for automatic uploads.';
      } else {
        const videoBase64 = await blobToBase64(videoBlob);
        const upRes = await fetch('/api/youtube/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: finalTitle,
            description: `${chosenDesc}\n\n${storyPlot.logline}`,
            tags: finalTags,
            privacyStatus: cfg.privacyStatus,
            videoBase64,
            mimeType: 'video/webm',
            ...(thumbnailDataUrl
              ? { thumbnailBase64: thumbnailDataUrl, thumbnailMimeType: 'image/jpeg' }
              : {}),
          }),
        });
        const upData = await upRes.json().catch(() => ({}));
        if (upRes.ok && upData?.uploaded) {
          uploaded = true;
          thumbnailUploaded = Boolean(upData.thumbnailUploaded);
          videoId = String(upData.videoId || '');
          watchUrl = String(upData.watchUrl || '');
          uploadStatus = 'uploaded';
          uploadNote = `Uploaded directly to YouTube (${cfg.privacyStatus})${thumbnailUploaded ? ' with custom thumbnail' : ''}${upData.oauthRefreshed ? ' · OAuth refreshed' : ''}.`;
        } else {
          uploadStatus = 'queued_local';
          uploadNote =
            upData?.error ||
            'YouTube upload was declined — saved .webm download and queued in Schedule.';
        }
      }

      if (!uploaded) {
        // Auto-save finished voiced movie locally so zero work is ever lost
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = fileName;
        a.click();
      }

      const nowIso = new Date().toISOString();
      const finalizedReel: ReelProject = {
        ...newReel,
        title: finalTitle,
        hook: finalHook,
        tags: finalTags,
        status: uploaded ? 'published' : 'scheduled',
        publishedAt: uploaded ? nowIso : undefined,
        youtubeVideoId: videoId || undefined,
        youtubeWatchUrl: watchUrl || undefined,
        thumbnailDataUrl: thumbnailDataUrl || undefined,
      };
      setReels((prev) => prev.map((r) => (r.id === newId ? finalizedReel : r)));

      if (activeSeries && nextEpisodeNumber !== undefined) {
        const epRecord: SeriesEpisodeRecord = {
          episodeNumber: nextEpisodeNumber,
          reelId: newId,
          title: finalTitle,
          summary: storyPlot.logline || chosenDesc.slice(0, 180),
          cliffhanger: storyPlot.cliffhanger || storyPlot.plotActs.resolution,
          createdAt: nowIso,
        };
        setSeriesList((prev) =>
          prev.map((s) =>
            s.id === activeSeries.id ? { ...s, episodes: [...s.episodes, epRecord] } : s
          )
        );
      }

      setAutoPilotConfig((prev) => ({
        ...prev,
        lastAutoRunAt: nowIso,
        nextAutoRunAt: prev.enabled
          ? new Date(Date.now() + prev.intervalMinutes * 60 * 1000).toISOString()
          : null,
        totalMoviesCreated: prev.totalMoviesCreated + 1,
        totalUploaded: prev.totalUploaded + (uploaded ? 1 : 0),
      }));

      setAutoPilotState((prev) => ({
        ...prev,
        running: false,
        stage: 'done',
        stageMessage: uploaded
          ? `Movie "${finalTitle}" created and uploaded to YouTube.`
          : `Movie "${finalTitle}" rendered (${fileName}) and queued.`,
        latestTitle: finalTitle,
        latestPlotScore: plotScore,
        latestThumbnailUploaded: thumbnailUploaded,
        latestThumbnailUrl: thumbnailDataUrl,
        latestWatchUrl: watchUrl,
        latestUploadStatus: uploadStatus,
        latestUploadNote: uploadNote,
        completedAt: nowIso,
        error: '',
      }));

      appendLog({
        agentId: 'publisher',
        agentName: 'Auto-Pilot Director',
        outcome: uploaded ? 'success' : 'warning',
        message: uploaded
          ? `Created & uploaded "${finalTitle}" (${voicedScenes.length} scenes)`
          : `Created & saved "${finalTitle}" (${voicedScenes.length} scenes)`,
        detail: uploadNote,
      });

      notify(
        uploaded
          ? `Auto-Pilot uploaded "${finalTitle}" to YouTube.`
          : `Auto-Pilot finished "${finalTitle}" — .webm downloaded & queued.`,
        uploaded ? 'success' : 'info'
      );
      setView('agents');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Auto-Pilot run failed.';
      if (msg === 'AUTO_PILOT_CANCELLED') {
        setAutoPilotState((prev) => ({
          ...prev,
          running: false,
          stage: 'cancelled',
          stageMessage: 'Auto-Pilot run cancelled.',
          error: '',
        }));
        notify('Auto-Pilot run stopped.', 'info');
      } else {
        setAutoPilotState((prev) => ({
          ...prev,
          running: false,
          stage: 'error',
          stageMessage: '',
          error: msg,
        }));
        appendLog({
          agentId: 'reel_producer',
          agentName: 'Auto-Pilot Director',
          outcome: 'error',
          message: msg,
        });
        notify(msg, 'error');
      }
      setAutoPilotConfig((prev) => ({
        ...prev,
        nextAutoRunAt: prev.enabled
          ? new Date(Date.now() + prev.intervalMinutes * 60 * 1000).toISOString()
          : null,
      }));
    } finally {
      autoPilotRunningRef.current = false;
    }
  }, [
    activeReel.brand.channelName,
    autoPilotConfig,
    notify,
    seriesList,
    storyInsights,
    youtubeCanUpload,
  ]);

  // Hands-free recurring Auto-Pilot scheduler (runs while tab is open)
  useEffect(() => {
    if (!autoPilotConfig.enabled || !autoPilotConfig.nextAutoRunAt) return;
    const id = window.setInterval(() => {
      if (autoPilotRunningRef.current) return;
      const dueMs = new Date(autoPilotConfig.nextAutoRunAt!).getTime();
      if (!Number.isNaN(dueMs) && Date.now() >= dueMs) {
        handleLaunchAutoPilot();
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoPilotConfig.enabled, autoPilotConfig.nextAutoRunAt, handleLaunchAutoPilot]);

  const currentNav = NAV_ITEMS.find((n) => n.id === view) || NAV_ITEMS[0];

  const renderSidebar = () => (
    <div className="flex h-full flex-col justify-between bg-[#0D1118] border-r border-white/8 px-3.5 py-5">
      <div>
        <div className="mb-7 flex items-center justify-between px-2.5">
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            ZEDCOM VideoAgent
          </span>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden rounded-md p-1 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary studio navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            const countText =
              item.id === 'comments' && pendingCommentCount > 0
                ? String(pendingCommentCount)
                : item.id === 'schedule' && scheduledCount > 0
                  ? String(scheduledCount)
                  : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#18202C] text-white'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-[#E5484D]' : 'text-slate-500'}`} />
                  {item.label}
                </span>
                {countText && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {countText}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/8 px-2.5 pt-4 text-xs text-slate-400">
        <div className="font-medium text-slate-200 truncate">{activeReel.brand.channelName}</div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
          {activeReel.brand.handle}
        </div>
        <div className="mt-0.5 font-mono text-[11px] text-slate-400">
          {(() => {
            const active = platforms.filter((p) => !p.deferred);
            const live = active.filter((p) => p.connected).length;
            const deferred = platforms.filter((p) => p.deferred && !p.connected);
            if (deferred.length === 0) return `${live}/${platforms.length} APIs live`;
            const tags = deferred
              .map((p) => (p.platform === 'youtube' ? 'YT' : p.platform === 'instagram' ? 'IG' : 'FB'))
              .join('/');
            return `${live}/${active.length} active · ${tags} later`;
          })()}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0A0D12] text-[#F1F5F9] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-[236px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {renderSidebar()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[250px] h-full">{renderSidebar()}</div>
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/60"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/8 bg-[#0A0D12] px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-white/10 bg-[#11161F] p-2 text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-semibold text-white">
                {currentNav.title}
              </h1>
              <p className="hidden sm:block truncate text-xs text-slate-400">
                {currentNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExeModalOpen(true)}
              title="Download full project & Windows .EXE setup ZIP to your PC"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#11161F] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#18202C] transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-[#E5484D]" />
              <span className="hidden sm:inline">Download ZIP</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setView('agents');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                autoPilotState.running || autoPilotConfig.enabled
                  ? 'border-[#E5484D]/50 bg-[#E5484D]/12 text-[#FCA5A5] hover:bg-[#E5484D]/20'
                  : 'border-white/10 bg-[#11161F] text-slate-200 hover:bg-[#18202C]'
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              {autoPilotState.running
                ? 'Auto-Pilot Live'
                : autoPilotConfig.enabled
                  ? 'Auto-Pilot ON'
                  : 'Auto-Pilot'}
            </button>
            <button
              type="button"
              onClick={handleCreateBlankReel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New 3D Reel
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {view === 'studio' && (
            <StudioView
              ref={studioViewRef}
              activeReel={activeReel}
              deferredPlatforms={platforms
                .filter((p) => p.deferred && !p.connected)
                .map((p) => p.platform)}
              soundtrackUrl={soundtrackUrl}
              soundtrackLabel={soundtrackLabel}
              autoPilotBanner={
                autoPilotState.running
                  ? {
                      message: autoPilotState.stageMessage || 'Auto-Pilot creating movie...',
                      renderPct: autoPilotState.renderPct,
                      onStop: handleCancelAutoPilot,
                    }
                  : null
              }
              onUpdateReel={handleUpdateReel}
              onScheduleReel={handleScheduleReel}
              onSaveArtifacts={handleAddArtifacts}
              onOpenArtifacts={() => setView('artifacts')}
              onNotify={notify}
            />
          )}

          {view === 'lab' && (
            <FreeMediaLabView
              activeReel={activeReel}
              onUpdateReel={handleUpdateReel}
              onAttachSoundtrack={(url, label) => {
                setSoundtrackUrl(url);
                setSoundtrackLabel(label);
                notify(`Attached "${label}" to 3D Studio playback.`, 'success');
              }}
              activeSoundtrackLabel={soundtrackLabel}
              onNotify={notify}
            />
          )}

          {view === 'artifacts' && (
            <ArtifactsView
              activeReel={activeReel}
              artifacts={artifacts}
              onAddArtifacts={handleAddArtifacts}
              onDeleteArtifact={handleDeleteArtifact}
              onClearArtifacts={handleClearArtifacts}
              onNotify={notify}
            />
          )}

          {view === 'trends' && (
            <TrendsView
              trends={trends}
              onReplaceTrends={setTrends}
              onCreateReelFromTrend={handleCreateReelFromTrend}
              onNotify={notify}
            />
          )}

          {view === 'schedule' && (
            <ScheduleView
              reels={reels}
              onOpenInStudio={(id) => {
                setActiveReelId(id);
                setView('studio');
              }}
              onUpdateReel={handleUpdateReel}
              onDeleteReel={handleDeleteReel}
              onAutoSpaceSlots={handleAutoSpaceSlots}
              onNotify={notify}
            />
          )}

          {view === 'agents' && (
            <AgentsView
              agents={agents}
              logs={logs}
              autoPilotConfig={autoPilotConfig}
              autoPilotState={autoPilotState}
              youtubeCanUpload={youtubeCanUpload}
              seriesList={seriesList}
              insights={storyInsights}
              onCreateSeries={handleCreateSeries}
              onDeleteSeries={handleDeleteSeries}
              onUpdateAutoPilotConfig={handleUpdateAutoPilotConfig}
              onLaunchAutoPilot={handleLaunchAutoPilot}
              onCancelAutoPilot={handleCancelAutoPilot}
              onOpenChannels={() => setView('channels')}
              onOpenStudio={() => setView('studio')}
              onToggleAgent={(id, field) =>
                setAgents((prev) =>
                  prev.map((a) => (a.id === id ? { ...a, [field]: !a[field] } : a))
                )
              }
              onUpdateInterval={(id, minutes) =>
                setAgents((prev) =>
                  prev.map((a) => (a.id === id ? { ...a, intervalMinutes: minutes } : a))
                )
              }
              onRunAgent={handleRunAgent}
              onRunYouTubePipeline={handleRunYouTubePipeline}
            />
          )}

          {view === 'comments' && (
            <CommentsView
              comments={comments}
              channelName={activeReel.brand.channelName}
              onUpdateComment={(updated) =>
                setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
              }
              onAutoReplyAll={handleAutoReplyAll}
              onSyncYouTubeComments={handleSyncYouTubeComments}
              onNotify={notify}
            />
          )}

          {view === 'analytics' && (
            <AnalyticsView
              reels={reels}
              history={analytics}
              liveSimulation={liveSimulation}
              onToggleLiveSimulation={() => setLiveSimulation((v) => !v)}
              onNotify={notify}
            />
          )}

          {view === 'channels' && (
            <ChannelsView
              platforms={platforms}
              onRefreshPlatforms={fetchPlatforms}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Windows EXE Installer Setup Modal */}
      {exeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Download Windows EXE Setup"
        >
          <div className="w-full max-w-md rounded-xl border border-white/12 bg-[#11161F] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Windows .EXE Setup Package
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  This cloud workspace runs Linux, so it packages a ready-to-build Electron NSIS &amp; Portable Windows installer kit (.zip) instead of an unverified binary.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close download dialog"
                onClick={() => setExeModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-white/8 bg-[#0B0F17] p-3 text-xs text-slate-300 space-y-1.5">
              <div className="font-medium text-white">After downloading &amp; extracting:</div>
              <div>1. Double-click <span className="font-mono text-[#FCA5A5]">scripts\build-windows-exe.bat</span> on Windows (requires Node.js 20+).</div>
              <div>2. Or push to GitHub and run <span className="font-mono text-[#FCA5A5]">Build Windows EXE Setup</span> in Actions to download the compiled <span className="font-mono">.exe</span>.</div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setExeModalOpen(false)}
                className="rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B]"
              >
                Close
              </button>
              <a
                href="/api/desktop/download-exe-kit"
                download="ZEDCOM-VideoAgent-AI-Windows-EXE-Setup.zip"
                onClick={() => {
                  notify('Downloading Windows .EXE setup kit (.zip)...', 'success');
                  setExeModalOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#d53f44]"
              >
                <Download className="h-3.5 w-3.5" />
                Download Setup Kit (.zip)
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Transient Notification Banner */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'border-red-500/40 bg-[#1B1114] text-red-200'
              : toast.tone === 'success'
                ? 'border-emerald-500/40 bg-[#0F1B15] text-emerald-200'
                : 'border-white/15 bg-[#161D28] text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
