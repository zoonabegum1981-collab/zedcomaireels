export type StudioView =
  | 'studio'
  | 'lab'
  | 'artifacts'
  | 'trends'
  | 'schedule'
  | 'agents'
  | 'comments'
  | 'analytics'
  | 'channels';

export type SocialPlatform = 'youtube' | 'instagram' | 'facebook';

export type AvatarId = 'nova' | 'kai' | 'mina' | 'rex';

export type StagePresetId =
  | 'obsidian'
  | 'editorial'
  | 'cyclorama'
  | 'skyline'
  | 'cyber_neon'
  | 'zen_garden'
  | 'obsidian_loft';

export type VoiceId = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type CameraPreset = 'portrait' | 'waist' | 'dynamic' | 'closeup' | 'wide' | 'pov';

export type CaptionStyle = 'karaoke' | 'broadcast' | 'minimal' | 'bold' | 'off';

export type SubtitleHighlightStyle =
  | 'pill'
  | 'neon'
  | 'underline'
  | 'bounce'
  | 'gradient'
  | 'glow_text';

export type ReelStatus = 'draft' | 'scheduled' | 'published' | 'rendering';

export type ContentLanguage = 'hi-IN' | 'hinglish' | 'en-US';

export type DeliveryMode = 'talk' | 'song';

export type RenderQuality = 'hd_1080p' | 'uhd_4k';

export type SceneMood = 'confident' | 'excited' | 'thoughtful' | 'warm' | 'dramatic';

export type CameraMove = 'static' | 'push_in' | 'pull_out' | 'pan_left' | 'pan_right';

export type ColorGradeId =
  | 'studio'
  | 'teal_orange'
  | 'bollywood_warm'
  | 'cyber_neon'
  | 'golden_hour'
  | 'noir';

export type TransitionStyle =
  | 'seamless_glide'
  | 'whip_pan'
  | 'zoom_through'
  | 'light_wipe'
  | 'crossfade'
  | 'dip_black'
  | 'flash'
  | 'cut';

export type CharacterAction =
  | 'idle_talk'
  | 'walk_in'
  | 'walk_across'
  | 'walk_out'
  | 'jog'
  | 'wave'
  | 'point_explain'
  | 'think'
  | 'celebrate'
  | 'work_desk'
  | 'look_around';

export type WalkDirection = 'left_to_right' | 'right_to_left' | 'to_camera' | 'center';

export interface CinematicFxConfig {
  colorGrade: ColorGradeId;
  letterbox: boolean;
  vignette: boolean;
  filmGrain: boolean;
  lensFlare: boolean;
  particles: boolean;
  transition: TransitionStyle;
}

export type MovieShotType = 'solo' | 'two_shot' | 'over_shoulder';

export type SetPropPreset = 'none' | 'desk_mic' | 'neon_city' | 'holo_screen' | 'bookshelf';

export interface MovieScene {
  id: string;
  title: string;
  dialogue: string;
  stageDirection: string;
  characterId: AvatarId;
  secondaryCharacterId?: AvatarId;
  shotType?: MovieShotType;
  propPreset?: SetPropPreset;
  action?: CharacterAction;
  secondaryAction?: CharacterAction;
  walkDirection?: WalkDirection;
  transitionIn?: TransitionStyle;
  continuityNote?: string;
  voice: VoiceId;
  stage: StagePresetId;
  camera: CameraPreset;
  cameraMove: CameraMove;
  mood: SceneMood;
  durationSec: number;
  audioBase64?: string;
}

export interface BrandConfig {
  channelName: string;
  handle: string;
  tagline: string;
  accentColor: string;
  watermarkPosition: 'top-left' | 'top-right' | 'bottom-right' | 'hidden';
  captionStyle: CaptionStyle;
  subtitleHighlight?: SubtitleHighlightStyle;
  subtitleHighlightColor?: string;
  showLowerThird: boolean;
}

export type CharacterRealismMode = 'stylized' | 'balanced' | 'human';

export type SkinFinishPreset = 'natural' | 'dewy' | 'matte' | 'golden';

export interface VoiceToneSettings {
  pitch: number; // 0.6 to 1.5 (1.0 = natural)
  speed: number; // 0.6 to 1.6 (1.0 = natural)
}

export interface AvatarConfig {
  id: AvatarId;
  primaryColor: string;
  accentColor: string;
  skinTone: string;
  hairColor: string;
  gestureIntensity: number; // 0.3 to 1.5
  stage: StagePresetId;
  camera: CameraPreset;
  voice: VoiceId;
  voiceStyle: string;
  voicePitch?: number; // 0.6 to 1.5 (1.0 = neutral)
  voiceSpeed?: number; // 0.6 to 1.6 (1.0 = neutral)
  characterVoiceTones?: Partial<Record<AvatarId, VoiceToneSettings>>;
  eyeColor?: string;
  facialHair?: 'none' | 'stubble';
  language?: ContentLanguage;
  realismMode?: CharacterRealismMode;
  skinFinish?: SkinFinishPreset;
  skinWarmth?: number; // 0 to 1
  skinDetail?: number; // 0 to 1
  hairGloss?: number; // 0 to 1
  eyeSparkle?: number; // 0 to 1
}

export interface CaptionCue {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
}

export type AudioMixTrackId =
  | 'none'
  | 'cinematic_thriller'
  | 'tech_pulse'
  | 'bollywood_warm'
  | 'inspiring_doc'
  | 'lofi_chill'
  | 'epic_action'
  | 'custom';

export interface AudioMixConfig {
  trackId: AudioMixTrackId;
  customLabel?: string;
  musicVolume: number; // 0 to 1
  voiceVolume: number; // 0 to 1
  autoDuck: boolean;
  muted: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  bpmOverride?: number;
}

export interface ReelProject {
  id: string;
  title: string;
  hook: string;
  script: string;
  description: string;
  tags: string[];
  niche: string;
  platforms: SocialPlatform[];
  status: ReelStatus;
  scheduledAt: string; // ISO string
  publishedAt?: string;
  durationSec: number;
  avatar: AvatarConfig;
  brand: BrandConfig;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  subscribersGained: number;
  avgRetentionPct: number;
  viralScore: number;
  audioBase64?: string;
  audioMix?: AudioMixConfig;
  createdAt: string;
  sourceTrendId?: string;
  youtubeVideoId?: string;
  youtubeWatchUrl?: string;
  language?: ContentLanguage;
  deliveryMode?: DeliveryMode;
  movieScenes?: MovieScene[];
  cinematicFx?: CinematicFxConfig;
  storyPlot?: StoryPlotOutline;
  autoGenerated?: boolean;
  thumbnailDataUrl?: string;
  seriesId?: string;
  episodeNumber?: number;
  plotQualityScore?: number;
}

export interface SeriesEpisodeRecord {
  episodeNumber: number;
  reelId: string;
  title: string;
  summary: string;
  cliffhanger: string;
  createdAt: string;
}

export interface StorySeries {
  id: string;
  title: string;
  genre: AutoPilotGenre;
  worldLore: string;
  mainCharacters: AvatarId[];
  episodes: SeriesEpisodeRecord[];
  createdAt: string;
}

export interface StoryPerformanceInsights {
  analyzedCount: number;
  topGenre: string | null;
  topLanguage: ContentLanguage | null;
  avgRetentionPct: number;
  avgEngagementPct: number;
  genreRankings: Array<{ genre: string; count: number; avgScore: number; avgViews: number }>;
  winningHookTip: string;
  recommendationSummary: string;
}

export interface StoryPlotOutline {
  logline: string;
  genre: string;
  cliffhanger?: string;
  plotActs: {
    setup: string;
    conflict: string;
    twist: string;
    resolution: string;
  };
}

export type AutoPilotGenre =
  | 'auto'
  | 'sci-fi'
  | 'moral'
  | 'tech'
  | 'mystery'
  | 'motivational'
  | 'adventure';

export interface AutoPilotConfig {
  enabled: boolean;
  intervalMinutes: number;
  genre: AutoPilotGenre;
  topicSeed: string;
  language: ContentLanguage;
  aspectMode: 'vertical' | 'cinema';
  targetMovieDurationSec?: number;
  multiCast: boolean;
  renderQuality: RenderQuality;
  privacyStatus: 'public' | 'unlisted' | 'private';
  autoUpload: boolean;
  includeAmbientScore: boolean;
  autoScorePlot: boolean;
  useAnalyticsLoop: boolean;
  activeSeriesId: string | null;
  lastAutoRunAt: string | null;
  nextAutoRunAt: string | null;
  totalMoviesCreated: number;
  totalUploaded: number;
}

export type AutoPilotStageId =
  | 'idle'
  | 'story'
  | 'plot'
  | 'storyboard'
  | 'voice'
  | 'render'
  | 'upload'
  | 'done'
  | 'error'
  | 'cancelled';

export interface AutoPilotRunState {
  running: boolean;
  stage: AutoPilotStageId;
  stageMessage: string;
  renderPct: number;
  voiceProgress: string;
  latestTitle: string;
  latestPlot: StoryPlotOutline | null;
  latestPlotScore: number | null;
  latestThumbnailUploaded: boolean;
  latestThumbnailUrl: string;
  latestSceneCount: number;
  latestWatchUrl: string;
  latestDownloadUrl: string;
  latestDownloadName: string;
  latestUploadStatus: 'none' | 'uploaded' | 'queued_local' | 'skipped';
  latestUploadNote: string;
  error: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface TrendItem {
  id: string;
  title: string;
  niche: string;
  hook: string;
  angle: string;
  suggestedTags: string[];
  velocityPct: number;
  estViews: string;
  platform: SocialPlatform;
  competition: 'Low' | 'Medium' | 'High';
  sourceUrl?: string;
  sourceTitle?: string;
  detectedAt: string;
}

export interface CommentItem {
  id: string;
  platform: SocialPlatform;
  reelId: string;
  reelTitle: string;
  author: string;
  authorHandle: string;
  text: string;
  sentiment: 'positive' | 'question' | 'neutral' | 'negative';
  likes: number;
  createdAt: string;
  status: 'pending' | 'replied' | 'pinned' | 'hidden';
  replyText?: string;
  repliedAt?: string;
  repliedBy?: 'agent' | 'human';
  externalCommentId?: string;
}

export type AgentId = 'trend_scout' | 'reel_producer' | 'publisher' | 'comment_manager';

export interface AgentConfig {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  enabled: boolean;
  autoExecute: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  status: 'idle' | 'running' | 'completed' | 'error';
  totalRuns: number;
  itemsProcessed: number;
  lastSummary: string;
}

export interface AgentLogEntry {
  id: string;
  agentId: AgentId;
  agentName: string;
  timestamp: string;
  outcome: 'success' | 'warning' | 'error';
  message: string;
  detail?: string;
}

export interface PlatformConnection {
  platform: SocialPlatform;
  displayName: string;
  connected: boolean;
  source: 'none' | 'env' | 'manual_server';
  maskedKeyPreview: string;
  maskedOauthPreview?: string;
  accountId: string;
  handle: string;
  apiEndpoint: string;
  webhookUrl: string;
  defaultVisibility: 'public' | 'unlisted' | 'private';
  autoUpload: boolean;
  autoReplyComments: boolean;
  postsPerDay: number;
  lastSyncedAt: string | null;
  followerCount: number;
  deferred?: boolean;
}

export interface AnalyticsPoint {
  date: string;
  views: number;
  subscribers: number;
  likes: number;
  comments: number;
  revenueUsd: number;
  youtubeViews: number;
  instagramViews: number;
  facebookViews: number;
}

export type YouTubeCredentialShape =
  | 'empty'
  | 'api_key'
  | 'oauth_access_token'
  | 'oauth_client_id'
  | 'channel_id'
  | 'https_url'
  | 'handle'
  | 'unknown';

export interface YouTubeDiagnostics {
  shapes: {
    apiKey: YouTubeCredentialShape;
    oauthToken: YouTubeCredentialShape;
    channelId: YouTubeCredentialShape;
    handle: YouTubeCredentialShape;
    apiEndpoint: YouTubeCredentialShape;
    webhookUrl: YouTubeCredentialShape;
  };
  readiness: {
    canSyncPublicStats: boolean;
    canSyncComments: boolean;
    canUploadShorts: boolean;
    canReplyComments: boolean;
    canRefreshOAuth?: boolean;
    canUploadThumbnails?: boolean;
  };
  issues: string[];
  channelTitle?: string;
  channelId?: string;
  subscriberCount?: number;
  viewCount?: number;
  videoCount?: number;
  lastSyncedAt: string | null;
}

export type ArtifactKind =
  | 'subtitles_srt'
  | 'subtitles_vtt'
  | 'storyboard_md'
  | 'seo_pack'
  | 'thumbnail_png'
  | 'project_json'
  | 'video_export';

export interface ProjectArtifact {
  id: string;
  reelId: string;
  reelTitle: string;
  kind: ArtifactKind;
  title: string;
  filename: string;
  mimeType: string;
  content: string; // UTF-8 text/JSON or DataURL for image thumbnails / optional blob URL for video exports
  sizeBytes: number;
  createdAt: string;
  plan: 'free';
}
