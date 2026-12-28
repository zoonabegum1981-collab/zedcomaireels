import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFile } from 'child_process';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YT_UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos';
const YT_THUMBNAIL_URL = 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set';
const YT_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function classifyYtShape(value?: string):
  | 'empty'
  | 'api_key'
  | 'oauth_access_token'
  | 'oauth_client_id'
  | 'channel_id'
  | 'https_url'
  | 'handle'
  | 'unknown' {
  const v = (value ?? '').trim();
  if (!v || v.startsWith('MY_')) return 'empty';
  if (/^AIza[0-9A-Za-z_-]{20,}$/.test(v)) return 'api_key';
  if (/^ya29\.[0-9A-Za-z._-]+$/.test(v)) return 'oauth_access_token';
  if (/\.apps\.googleusercontent\.com$/i.test(v)) return 'oauth_client_id';
  if (/^UC[0-9A-Za-z_-]{20,}$/.test(v)) return 'channel_id';
  if (/^https:\/\//i.test(v)) return 'https_url';
  if (/^@[0-9A-Za-z._-]{2,}$/.test(v)) return 'handle';
  return 'unknown';
}

function classifyCommentSentimentServer(text: string): 'positive' | 'question' | 'neutral' | 'negative' {
  const lower = text.toLowerCase();
  if (/[?]|\b(how|what|where|when|which|can you|link please|drop the link)\b/.test(lower)) {
    return 'question';
  }
  if (/terrible|worst|fake|scam|hate|boring|bad|spam|clickbait|unsubscribe/.test(lower)) {
    return 'negative';
  }
  if (/love|awesome|great|fire|amazing|insane|best|subbed|subscribed|clean|helpful|wow|🔥|❤️|👏/.test(lower)) {
    return 'positive';
  }
  return 'neutral';
}

const PORT = Number(process.env.PORT || 3000);

// Shared Gemini client (v1 default in @google/genai >= 3.0.0) for text, JSON, Search, and Maps grounding.
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for Gemini 3.8 TTS and Gemini 3.5 Transcribe.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for Gemini Decision 2 (Decisions API is v1beta-only).
const decisionsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

type SocialPlatform = 'youtube' | 'instagram' | 'facebook';

interface StoredPlatformConfig {
  platform: SocialPlatform;
  displayName: string;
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
  deferred: boolean;
  // Credentials stored strictly server-side; never returned in API responses.
  secretToken?: string;
  secretOauthToken?: string;
}

const VALID_PLATFORMS: SocialPlatform[] = ['youtube', 'instagram', 'facebook'];
const VALID_VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
const VALID_VISIBILITY = ['public', 'unlisted', 'private'] as const;

function isEnvSet(name: string): boolean {
  const val = process.env[name]?.trim();
  return Boolean(val && val.length > 0 && !val.startsWith('MY_'));
}

function getEnvSecret(platform: SocialPlatform): string | undefined {
  if (platform === 'youtube') {
    return (
      (isEnvSet('YOUTUBE_OAUTH_ACCESS_TOKEN') ? process.env.YOUTUBE_OAUTH_ACCESS_TOKEN : undefined) ||
      (isEnvSet('YOUTUBE_API_KEY') ? process.env.YOUTUBE_API_KEY : undefined)
    );
  }
  if (platform === 'instagram') {
    return isEnvSet('INSTAGRAM_ACCESS_TOKEN') ? process.env.INSTAGRAM_ACCESS_TOKEN : undefined;
  }
  return isEnvSet('FACEBOOK_PAGE_ACCESS_TOKEN') ? process.env.FACEBOOK_PAGE_ACCESS_TOKEN : undefined;
}

const platformStore: Record<SocialPlatform, StoredPlatformConfig> = {
  youtube: {
    platform: 'youtube',
    displayName: 'YouTube Data API v3',
    accountId: classifyYtShape(process.env.YOUTUBE_CHANNEL_ID) === 'channel_id'
      ? process.env.YOUTUBE_CHANNEL_ID!.trim()
      : '',
    handle: classifyYtShape(process.env.YOUTUBE_HANDLE) === 'handle'
      ? process.env.YOUTUBE_HANDLE!.trim()
      : '@zedcomai',
    apiEndpoint: classifyYtShape(process.env.YOUTUBE_API_ENDPOINT) === 'https_url'
      ? process.env.YOUTUBE_API_ENDPOINT!.trim()
      : YT_API_BASE,
    webhookUrl: classifyYtShape(process.env.YOUTUBE_WEBHOOK_URL) === 'https_url'
      ? process.env.YOUTUBE_WEBHOOK_URL!.trim()
      : '',
    defaultVisibility: 'public',
    autoUpload: true,
    autoReplyComments: true,
    postsPerDay: 2,
    lastSyncedAt: null,
    followerCount: 8420,
    deferred: false,
  },
  instagram: {
    platform: 'instagram',
    displayName: 'Instagram Graph API',
    accountId: process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID?.trim() || '',
    handle: process.env.INSTAGRAM_HANDLE?.trim() || '@zedcom.reels',
    apiEndpoint: process.env.INSTAGRAM_API_ENDPOINT?.trim() || 'https://graph.facebook.com/v21.0',
    webhookUrl: process.env.INSTAGRAM_WEBHOOK_URL?.trim() || '',
    defaultVisibility: 'public',
    autoUpload: true,
    autoReplyComments: true,
    postsPerDay: 2,
    lastSyncedAt: null,
    followerCount: 5180,
    // Deferred by default until the user adds credentials or resumes setup.
    deferred: !isEnvSet('INSTAGRAM_ACCESS_TOKEN'),
  },
  facebook: {
    platform: 'facebook',
    displayName: 'Facebook Graph API',
    accountId: process.env.FACEBOOK_PAGE_ID?.trim() || '',
    handle: process.env.FACEBOOK_HANDLE?.trim() || 'ZEDCOM Tech Daily',
    apiEndpoint: process.env.FACEBOOK_API_ENDPOINT?.trim() || 'https://graph.facebook.com/v21.0',
    webhookUrl: process.env.FACEBOOK_WEBHOOK_URL?.trim() || '',
    defaultVisibility: 'public',
    autoUpload: false,
    autoReplyComments: true,
    postsPerDay: 1,
    lastSyncedAt: null,
    followerCount: 3290,
    // Deferred by default until the user finishes YouTube setup and connects Facebook.
    deferred: !isEnvSet('FACEBOOK_PAGE_ACCESS_TOKEN'),
  },
};

function maskSecret(val?: string): string {
  if (!val || val.trim().length === 0) return '';
  const trimmed = val.trim();
  const tail = trimmed.length <= 4 ? trimmed.slice(-1) : trimmed.slice(-4);
  return `••••••••${tail}`;
}

function toPublicPlatform(cfg: StoredPlatformConfig) {
  const envVal = getEnvSecret(cfg.platform);
  const envOauth =
    cfg.platform === 'youtube' && isEnvSet('YOUTUBE_OAUTH_ACCESS_TOKEN')
      ? process.env.YOUTUBE_OAUTH_ACCESS_TOKEN
      : undefined;
  const activeKeySecret = cfg.secretToken || envVal || '';
  const activeOauthSecret = cfg.secretOauthToken || envOauth || '';
  const hasManualSecret = Boolean(cfg.secretToken || cfg.secretOauthToken);
  const activeSecret = activeKeySecret || activeOauthSecret;
  const source: 'none' | 'env' | 'manual_server' = hasManualSecret
    ? 'manual_server'
    : envVal
      ? 'env'
      : 'none';
  const connected = activeSecret.length > 0;
  return {
    platform: cfg.platform,
    displayName: cfg.displayName,
    connected,
    deferred: connected ? false : cfg.deferred,
    source,
    maskedKeyPreview: maskSecret(cfg.secretToken || (cfg.platform === 'youtube' && isEnvSet('YOUTUBE_API_KEY') ? process.env.YOUTUBE_API_KEY : envVal)),
    maskedOauthPreview: cfg.platform === 'youtube' ? maskSecret(activeOauthSecret) : undefined,
    accountId: cfg.accountId,
    handle: cfg.handle,
    apiEndpoint: cfg.apiEndpoint,
    webhookUrl: cfg.webhookUrl,
    defaultVisibility: cfg.defaultVisibility,
    autoUpload: cfg.autoUpload,
    autoReplyComments: cfg.autoReplyComments,
    postsPerDay: cfg.postsPerDay,
    lastSyncedAt: cfg.lastSyncedAt,
    followerCount: cfg.followerCount,
  };
}

function isSafeHttpsUrl(value: string): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|400.*key/i.test(raw)) {
    return {
      status: 400,
      message: 'Please check your GEMINI_API_KEY configuration in Settings > Secrets.',
    };
  }
  if (/PERMISSION_DENIED|403/i.test(raw)) {
    return {
      status: 403,
      message: 'Permission denied by the Gemini service. Verify your API key in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return {
      status: 429,
      message: 'Rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  if (/Missing|not set|no api key/i.test(raw)) {
    return {
      status: 503,
      message: 'GEMINI_API_KEY is not configured yet in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: raw.slice(0, 260) || 'AI request failed. Please try again.',
  };
}

function ensureApiKey(res: express.Response): boolean {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured yet. Add it in Settings > Secrets to enable live AI generation.',
    });
    return false;
  }
  return true;
}

function sanitizeStr(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: isEnvSet('GEMINI_API_KEY'),
    freeOnlyMode: true,
    freeTierModels: [
      'gemini-helium',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash-lite-tts',
      'gemini-3.8-flash-tts',
      'gemini-3.5-transcribe',
      'gemini-decision-2',
    ],
  });
});

app.get('/api/env-status', (_req, res) => {
  const names = [
    { key: 'GEMINI_API_KEY', group: 'Core', required: true },
    { key: 'APP_URL', group: 'Core', required: true },
    { key: 'YOUTUBE_API_KEY', group: 'YouTube', required: false },
    { key: 'YOUTUBE_OAUTH_ACCESS_TOKEN', group: 'YouTube', required: false },
    { key: 'YOUTUBE_CHANNEL_ID', group: 'YouTube', required: false },
    { key: 'YOUTUBE_WEBHOOK_URL', group: 'YouTube', required: false },
    { key: 'INSTAGRAM_ACCESS_TOKEN', group: 'Instagram', required: false },
    { key: 'INSTAGRAM_BUSINESS_ACCOUNT_ID', group: 'Instagram', required: false },
    { key: 'INSTAGRAM_WEBHOOK_URL', group: 'Instagram', required: false },
    { key: 'FACEBOOK_PAGE_ACCESS_TOKEN', group: 'Facebook', required: false },
    { key: 'FACEBOOK_PAGE_ID', group: 'Facebook', required: false },
    { key: 'FACEBOOK_WEBHOOK_URL', group: 'Facebook', required: false },
  ];
  res.json({
    variables: names.map((item) => ({
      ...item,
      configured: isEnvSet(item.key),
    })),
  });
});

app.get('/api/platforms', (_req, res) => {
  res.json({
    platforms: VALID_PLATFORMS.map((p) => toPublicPlatform(platformStore[p])),
  });
});

app.post('/api/platforms/connect', (req, res) => {
  const {
    platform,
    accountId,
    handle,
    apiEndpoint,
    webhookUrl,
    defaultVisibility,
    autoUpload,
    autoReplyComments,
    postsPerDay,
    apiToken,
    oauthToken,
    deferred,
  } = req.body ?? {};

  if (!VALID_PLATFORMS.includes(platform)) {
    res.status(400).json({ error: 'Invalid platform identifier.' });
    return;
  }

  const cleanEndpoint = sanitizeStr(apiEndpoint, 240);
  const cleanWebhook = sanitizeStr(webhookUrl, 240);

  if (cleanEndpoint && !isSafeHttpsUrl(cleanEndpoint)) {
    res.status(400).json({ error: 'API endpoint must be a public https:// URL.' });
    return;
  }
  if (cleanWebhook && !isSafeHttpsUrl(cleanWebhook)) {
    res.status(400).json({ error: 'Webhook URL must be a public https:// URL.' });
    return;
  }

  const cfg = platformStore[platform as SocialPlatform];
  cfg.accountId = sanitizeStr(accountId, 120);
  cfg.handle = sanitizeStr(handle, 100) || cfg.handle;
  cfg.apiEndpoint = cleanEndpoint || cfg.apiEndpoint;
  cfg.webhookUrl = cleanWebhook;
  if (VALID_VISIBILITY.includes(defaultVisibility)) {
    cfg.defaultVisibility = defaultVisibility;
  }
  if (typeof autoUpload === 'boolean') cfg.autoUpload = autoUpload;
  if (typeof autoReplyComments === 'boolean') cfg.autoReplyComments = autoReplyComments;
  if (typeof postsPerDay === 'number' && Number.isFinite(postsPerDay)) {
    cfg.postsPerDay = Math.max(1, Math.min(12, Math.round(postsPerDay)));
  }

  const cleanToken = sanitizeStr(apiToken, 512);
  const cleanOauthToken = sanitizeStr(oauthToken, 512);
  let savedCredential = false;
  if (cleanToken.length > 0) {
    // Allow pasting a ya29... OAuth token into the primary YouTube field without overwriting an API key.
    if (cfg.platform === 'youtube' && classifyYtShape(cleanToken) === 'oauth_access_token' && !cleanOauthToken) {
      cfg.secretOauthToken = cleanToken;
    } else {
      cfg.secretToken = cleanToken;
    }
    savedCredential = true;
  }
  if (cfg.platform === 'youtube' && cleanOauthToken.length > 0) {
    cfg.secretOauthToken = cleanOauthToken;
    savedCredential = true;
  }

  const hasAnySecret = Boolean(cfg.secretToken || cfg.secretOauthToken || getEnvSecret(cfg.platform));
  if (savedCredential || hasAnySecret) {
    cfg.deferred = false;
    cfg.lastSyncedAt = new Date().toISOString();
  } else if (typeof deferred === 'boolean') {
    cfg.deferred = deferred;
  }

  let message = `${cfg.displayName} settings updated.`;
  if (savedCredential) {
    message = `${cfg.displayName} credential saved server-side (masked in UI).`;
  } else if (typeof deferred === 'boolean' && deferred && !hasAnySecret) {
    message = `${cfg.displayName} saved to configure later — ready whenever you finish the project.`;
  } else if (typeof deferred === 'boolean' && !deferred) {
    message = `${cfg.displayName} setup enabled. Add your credentials anytime to connect.`;
  }

  res.json({
    platform: toPublicPlatform(cfg),
    message,
  });
});

app.delete('/api/platforms/:platform/token', (req, res) => {
  const platform = req.params.platform as SocialPlatform;
  if (!VALID_PLATFORMS.includes(platform)) {
    res.status(400).json({ error: 'Invalid platform identifier.' });
    return;
  }
  platformStore[platform].secretToken = undefined;
  platformStore[platform].secretOauthToken = undefined;
  platformStore[platform].lastSyncedAt = null;
  res.json({ platform: toPublicPlatform(platformStore[platform]) });
});

function getYouTubeAuthContext() {
  const cfg = platformStore.youtube;
  const rawApiKey = isEnvSet('YOUTUBE_API_KEY') ? process.env.YOUTUBE_API_KEY!.trim() : '';
  const rawOauth = isEnvSet('YOUTUBE_OAUTH_ACCESS_TOKEN')
    ? process.env.YOUTUBE_OAUTH_ACCESS_TOKEN!.trim()
    : '';
  const manualShape = classifyYtShape(cfg.secretToken);
  const manualOauthShape = classifyYtShape(cfg.secretOauthToken);

  const apiKey =
    manualShape === 'api_key'
      ? cfg.secretToken!.trim()
      : classifyYtShape(rawApiKey) === 'api_key'
        ? rawApiKey
        : '';

  const oauthToken =
    manualOauthShape === 'oauth_access_token'
      ? cfg.secretOauthToken!.trim()
      : classifyYtShape(rawOauth) === 'oauth_access_token'
        ? rawOauth
        : manualShape === 'oauth_access_token'
          ? cfg.secretToken!.trim()
          : '';

  const channelIdShape = classifyYtShape(cfg.accountId || process.env.YOUTUBE_CHANNEL_ID);
  const handleShape = classifyYtShape(process.env.YOUTUBE_HANDLE);
  const endpointShape = classifyYtShape(process.env.YOUTUBE_API_ENDPOINT);
  const webhookShape = classifyYtShape(process.env.YOUTUBE_WEBHOOK_URL);

  const apiKeyShape = apiKey ? 'api_key' : classifyYtShape(cfg.secretToken || rawApiKey);
  const oauthShape = oauthToken ? 'oauth_access_token' : classifyYtShape(cfg.secretOauthToken || rawOauth);

  const channelId =
    classifyYtShape(cfg.accountId) === 'channel_id'
      ? cfg.accountId.trim()
      : classifyYtShape(process.env.YOUTUBE_CHANNEL_ID) === 'channel_id'
        ? process.env.YOUTUBE_CHANNEL_ID!.trim()
        : '';

  const handle =
    classifyYtShape(cfg.handle) === 'handle'
      ? cfg.handle.trim()
      : classifyYtShape(process.env.YOUTUBE_HANDLE) === 'handle'
        ? process.env.YOUTUBE_HANDLE!.trim()
        : '';

  const issues: string[] = [];
  if (apiKeyShape === 'empty' && oauthShape === 'empty') {
    issues.push('Add YOUTUBE_API_KEY (starts with AIza...) or YOUTUBE_OAUTH_ACCESS_TOKEN (starts with ya29...) to connect YouTube.');
  }
  if (apiKeyShape === 'oauth_client_id') {
    issues.push('YOUTUBE_API_KEY appears to be an OAuth Client ID rather than a Google API key (starts with AIza...).');
  }
  if (oauthShape === 'oauth_client_id') {
    issues.push('YOUTUBE_OAUTH_ACCESS_TOKEN appears to be an OAuth Client ID (.apps.googleusercontent.com) instead of a Bearer access token (starts with ya29...).');
  } else if (oauthShape === 'empty') {
    issues.push('Add a valid YOUTUBE_OAUTH_ACCESS_TOKEN (Bearer token with youtube.upload and youtube.force-ssl scopes) to enable direct uploads and live comment replies.');
  }
  if (classifyYtShape(process.env.YOUTUBE_CHANNEL_ID) === 'api_key' && !channelId) {
    issues.push('YOUTUBE_CHANNEL_ID currently looks like an API key — replace it with your UC... channel ID from YouTube Studio.');
  } else if (!channelId && !oauthToken) {
    issues.push('Add your YouTube Channel ID (starts with UC...) to sync channel stats and comment threads.');
  }
  if (endpointShape === 'api_key') {
    issues.push('YOUTUBE_API_ENDPOINT looks like an API key; using default https://www.googleapis.com/youtube/v3 safely.');
  }
  if (handleShape === 'oauth_client_id') {
    issues.push('YOUTUBE_HANDLE looks like an OAuth Client ID instead of your @handle.');
  }
  if (webhookShape === 'oauth_client_id') {
    issues.push('YOUTUBE_WEBHOOK_URL looks like an OAuth Client ID instead of an https:// webhook URL.');
  }

  const hasRefreshCreds = Boolean(
    isEnvSet('YOUTUBE_CLIENT_ID') &&
      isEnvSet('YOUTUBE_CLIENT_SECRET') &&
      isEnvSet('YOUTUBE_REFRESH_TOKEN')
  );

  return {
    apiKey,
    oauthToken,
    channelId,
    handle,
    hasRefreshCreds,
    shapes: {
      apiKey: apiKeyShape,
      oauthToken: oauthShape,
      channelId: channelIdShape,
      handle: handleShape,
      apiEndpoint: endpointShape,
      webhookUrl: webhookShape,
    },
    readiness: {
      canSyncPublicStats: Boolean(oauthToken || hasRefreshCreds || (apiKey && (channelId || handle))),
      canSyncComments: Boolean(oauthToken || hasRefreshCreds || (apiKey && channelId)),
      canUploadShorts: Boolean(oauthToken || hasRefreshCreds),
      canReplyComments: Boolean(oauthToken || hasRefreshCreds),
      canRefreshOAuth: hasRefreshCreds,
      canUploadThumbnails: Boolean(oauthToken || hasRefreshCreds),
    },
    issues,
  };
}

let cachedRefreshedYtToken: { token: string; expiresAtMs: number } | null = null;

async function ensureFreshYouTubeAccessToken(
  ctx: ReturnType<typeof getYouTubeAuthContext>
): Promise<{ token: string; refreshed: boolean; error?: string }> {
  if (cachedRefreshedYtToken && cachedRefreshedYtToken.expiresAtMs > Date.now() + 60_000) {
    return { token: cachedRefreshedYtToken.token, refreshed: true };
  }
  if (ctx.hasRefreshCreds) {
    try {
      const form = new URLSearchParams({
        client_id: process.env.YOUTUBE_CLIENT_ID!.trim(),
        client_secret: process.env.YOUTUBE_CLIENT_SECRET!.trim(),
        refresh_token: process.env.YOUTUBE_REFRESH_TOKEN!.trim(),
        grant_type: 'refresh_token',
      });
      const r = await fetch(YT_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && typeof data?.access_token === 'string' && data.access_token.length > 0) {
        const expiresInSec = Math.max(120, Number(data.expires_in) || 3600);
        cachedRefreshedYtToken = {
          token: data.access_token,
          expiresAtMs: Date.now() + expiresInSec * 1000,
        };
        return { token: data.access_token, refreshed: true };
      }
      if (!ctx.oauthToken) {
        return {
          token: '',
          refreshed: false,
          error: data?.error_description || data?.error || `OAuth refresh failed (HTTP ${r.status}).`,
        };
      }
    } catch (err) {
      if (!ctx.oauthToken) {
        return {
          token: '',
          refreshed: false,
          error: err instanceof Error ? err.message : 'OAuth token refresh request failed.',
        };
      }
    }
  }
  return { token: ctx.oauthToken, refreshed: false };
}

let lastYouTubeSnapshot: {
  channelTitle?: string;
  channelId?: string;
  subscriberCount?: number;
  viewCount?: number;
  videoCount?: number;
} = {};

app.get('/api/youtube/diagnostics', (_req, res) => {
  const ctx = getYouTubeAuthContext();
  res.json({
    shapes: ctx.shapes,
    readiness: ctx.readiness,
    issues: ctx.issues,
    ...lastYouTubeSnapshot,
    lastSyncedAt: platformStore.youtube.lastSyncedAt,
  });
});

app.post('/api/youtube/test-upload-auth', async (_req, res) => {
  const ctx = getYouTubeAuthContext();
  if (!ctx.readiness.canUploadShorts) {
    res.status(400).json({
      ok: false,
      error:
        'Add YOUTUBE_OAUTH_ACCESS_TOKEN (ya29...) or auto-refresh secrets (YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN).',
    });
    return;
  }
  const auth = await ensureFreshYouTubeAccessToken(ctx);
  if (!auth.token) {
    res.status(401).json({ ok: false, error: auth.error || 'No valid OAuth access token available.' });
    return;
  }
  try {
    const r = await fetch(`${YT_API_BASE}/channels?part=snippet,statistics&mine=true`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = data?.error?.message || `YouTube OAuth check failed (HTTP ${r.status}).`;
      res.status(r.status >= 400 && r.status < 500 ? r.status : 502).json({ ok: false, error: msg });
      return;
    }
    const item = Array.isArray(data?.items) ? data.items[0] : null;
    res.json({
      ok: true,
      refreshed: auth.refreshed,
      channelTitle: String(item?.snippet?.title || ''),
      channelId: String(item?.id || ''),
      subscriberCount: Number(item?.statistics?.subscriberCount || 0),
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to verify YouTube OAuth token.',
    });
  }
});

app.get('/api/youtube/sync-channel', async (_req, res) => {
  const ctx = getYouTubeAuthContext();
  if (!ctx.readiness.canSyncPublicStats) {
    res.status(400).json({
      error: ctx.issues[0] || 'YouTube credentials are not ready to sync channel stats.',
      issues: ctx.issues,
    });
    return;
  }

  try {
    const params = new URLSearchParams({ part: 'snippet,statistics,contentDetails' });
    const headers: Record<string, string> = {};
    if (ctx.oauthToken) {
      params.set('mine', 'true');
      headers.Authorization = `Bearer ${ctx.oauthToken}`;
    } else if (ctx.channelId) {
      params.set('id', ctx.channelId);
      params.set('key', ctx.apiKey);
    } else if (ctx.handle) {
      params.set('forHandle', ctx.handle.replace(/^@/, ''));
      params.set('key', ctx.apiKey);
    }

    const ytRes = await fetch(`${YT_API_BASE}/channels?${params.toString()}`, { headers });
    const data = await ytRes.json().catch(() => ({}));
    if (!ytRes.ok) {
      const msg = data?.error?.message || `YouTube API returned HTTP ${ytRes.status}.`;
      res.status(ytRes.status >= 400 && ytRes.status < 500 ? ytRes.status : 502).json({ error: msg });
      return;
    }

    const item = Array.isArray(data?.items) ? data.items[0] : null;
    if (!item) {
      res.status(404).json({
        error: 'No matching YouTube channel found. Verify your YOUTUBE_CHANNEL_ID (starts with UC...) or OAuth token.',
      });
      return;
    }

    const subscriberCount = Number(item?.statistics?.subscriberCount || 0);
    const viewCount = Number(item?.statistics?.viewCount || 0);
    const videoCount = Number(item?.statistics?.videoCount || 0);
    const channelTitle = String(item?.snippet?.title || '');
    const customUrl = String(item?.snippet?.customUrl || '');
    const resolvedId = String(item?.id || '');

    if (resolvedId) platformStore.youtube.accountId = resolvedId;
    if (customUrl) platformStore.youtube.handle = customUrl.startsWith('@') ? customUrl : `@${customUrl}`;
    if (Number.isFinite(subscriberCount) && subscriberCount >= 0) {
      platformStore.youtube.followerCount = subscriberCount;
    }
    platformStore.youtube.lastSyncedAt = new Date().toISOString();

    lastYouTubeSnapshot = {
      channelTitle,
      channelId: resolvedId,
      subscriberCount,
      viewCount,
      videoCount,
    };

    res.json({
      ...lastYouTubeSnapshot,
      handle: platformStore.youtube.handle,
      lastSyncedAt: platformStore.youtube.lastSyncedAt,
      platform: toPublicPlatform(platformStore.youtube),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach YouTube Data API v3.',
    });
  }
});

app.get('/api/youtube/comments', async (_req, res) => {
  const ctx = getYouTubeAuthContext();
  const targetChannelId = ctx.channelId || lastYouTubeSnapshot.channelId || '';
  if (!ctx.readiness.canSyncComments || !targetChannelId) {
    res.status(400).json({
      error: 'Syncing YouTube comments requires a valid UC... channel ID and YOUTUBE_API_KEY (or OAuth token).',
      issues: ctx.issues,
    });
    return;
  }

  try {
    const params = new URLSearchParams({
      part: 'snippet',
      allThreadsRelatedToChannelId: targetChannelId,
      maxResults: '20',
      order: 'time',
      textFormat: 'plainText',
    });
    const headers: Record<string, string> = {};
    if (ctx.oauthToken) {
      headers.Authorization = `Bearer ${ctx.oauthToken}`;
    } else {
      params.set('key', ctx.apiKey);
    }

    const ytRes = await fetch(`${YT_API_BASE}/commentThreads?${params.toString()}`, { headers });
    const data = await ytRes.json().catch(() => ({}));
    if (!ytRes.ok) {
      const msg = data?.error?.message || `YouTube comments API returned HTTP ${ytRes.status}.`;
      res.status(ytRes.status >= 400 && ytRes.status < 500 ? ytRes.status : 502).json({ error: msg });
      return;
    }

    const items = Array.isArray(data?.items) ? data.items : [];
    const comments = items
      .map((thread: Record<string, unknown>) => {
        const snippet = thread.snippet as { topLevelComment?: { id?: string; snippet?: Record<string, unknown> } } | undefined;
        const top = snippet?.topLevelComment;
        const topSnippet = top?.snippet as
          | {
              textDisplay?: string;
              authorDisplayName?: string;
              likeCount?: number;
              publishedAt?: string;
              videoId?: string;
            }
          | undefined;
        if (!top?.id || !topSnippet?.textDisplay) return null;
        const author = String(topSnippet.authorDisplayName || 'YouTube Viewer');
        const text = String(topSnippet.textDisplay).slice(0, 600);
        return {
          id: `yt-${top.id}`,
          externalCommentId: String(top.id),
          platform: 'youtube' as const,
          reelId: String(topSnippet.videoId || 'youtube-channel'),
          reelTitle: topSnippet.videoId ? `YouTube video ${topSnippet.videoId}` : 'YouTube Channel',
          author,
          authorHandle: author.startsWith('@') ? author : `@${author.replace(/\s+/g, '').toLowerCase()}`,
          text,
          sentiment: classifyCommentSentimentServer(text),
          likes: Number(topSnippet.likeCount || 0),
          createdAt: String(topSnippet.publishedAt || new Date().toISOString()),
          status: 'pending' as const,
        };
      })
      .filter(Boolean);

    res.json({ comments, count: comments.length });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to fetch YouTube comments.',
    });
  }
});

app.post('/api/youtube/comments/reply', async (req, res) => {
  const ctx = getYouTubeAuthContext();
  if (!ctx.readiness.canReplyComments) {
    res.status(400).json({
      error: 'A valid YOUTUBE_OAUTH_ACCESS_TOKEN (Bearer token starting with ya29...) is required to post replies on YouTube.',
    });
    return;
  }

  const parentId = sanitizeStr(req.body?.parentId, 120);
  const text = sanitizeStr(req.body?.text, 1000);
  if (!/^[A-Za-z0-9._-]+$/.test(parentId)) {
    res.status(400).json({ error: 'Invalid YouTube comment ID.' });
    return;
  }
  if (!text) {
    res.status(400).json({ error: 'Reply text cannot be empty.' });
    return;
  }

  try {
    const ytRes = await fetch(`${YT_API_BASE}/comments?part=snippet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.oauthToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          parentId,
          textOriginal: text,
        },
      }),
    });
    const data = await ytRes.json().catch(() => ({}));
    if (!ytRes.ok) {
      const msg = data?.error?.message || `YouTube reply API returned HTTP ${ytRes.status}.`;
      res.status(ytRes.status >= 400 && ytRes.status < 500 ? ytRes.status : 502).json({ error: msg });
      return;
    }

    res.json({
      ok: true,
      replyId: String(data?.id || ''),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to post reply to YouTube.',
    });
  }
});

app.post('/api/youtube/upload', express.json({ limit: '50mb' }), async (req, res) => {
  const ctx = getYouTubeAuthContext();
  const title = sanitizeStr(req.body?.title, 100) || 'Untitled Short';
  const description = sanitizeStr(req.body?.description, 4900);
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags
        .map((t: unknown) => sanitizeStr(t, 40).replace(/^#+/, '').toLowerCase())
        .filter(Boolean)
        .slice(0, 15)
    : [];
  const privacyRaw = sanitizeStr(req.body?.privacyStatus, 20);
  const privacyStatus: 'public' | 'unlisted' | 'private' =
    privacyRaw === 'unlisted' || privacyRaw === 'private' ? privacyRaw : 'public';
  const scheduledAtRaw = sanitizeStr(req.body?.scheduledAt, 40);
  const videoBase64 = typeof req.body?.videoBase64 === 'string' ? req.body.videoBase64 : '';
  const mimeType =
    req.body?.mimeType === 'video/mp4' || req.body?.mimeType === 'video/webm'
      ? req.body.mimeType
      : 'video/webm';

  if (!tags.includes('shorts') && tags.length < 15) tags.push('shorts');
  const fullDesc = /#shorts\b/i.test(description)
    ? description
    : [description, '#Shorts'].filter(Boolean).join('\n\n');

  const parsedDate = scheduledAtRaw ? new Date(scheduledAtRaw) : null;
  const isFutureSchedule = Boolean(
    parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now() + 60_000
  );

  const metadata = {
    snippet: {
      title,
      description: fullDesc,
      tags,
      categoryId: '28',
    },
    status: {
      privacyStatus: isFutureSchedule ? 'private' : privacyStatus,
      selfDeclaredMadeForKids: false,
      ...(isFutureSchedule && parsedDate ? { publishAt: parsedDate.toISOString() } : {}),
    },
  };

  if (!ctx.readiness.canUploadShorts) {
    res.status(400).json({
      error:
        'A valid YOUTUBE_OAUTH_ACCESS_TOKEN (Bearer token starting with ya29... with youtube.upload scope) is required for direct YouTube upload. Use the Download Upload Package option or update Settings > Secrets.',
      metadata,
    });
    return;
  }

  if (!videoBase64) {
    res.status(400).json({
      error: 'Export a .webm video from 3D Studio (or attach a video file) before uploading to YouTube.',
      metadata,
    });
    return;
  }

  try {
    const auth = await ensureFreshYouTubeAccessToken(ctx);
    if (!auth.token) {
      res.status(401).json({ error: auth.error || 'OAuth token unavailable or expired.' });
      return;
    }

    const cleanB64 = videoBase64.replace(/^data:[^;]+;base64,/, '');
    const videoBuffer = Buffer.from(cleanB64, 'base64');
    if (videoBuffer.length === 0) {
      res.status(400).json({ error: 'Video payload is empty.' });
      return;
    }

    const initRes = await fetch(
      `${YT_UPLOAD_URL}?uploadType=resumable&part=snippet,status`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(videoBuffer.length),
          'X-Upload-Content-Type': mimeType,
        },
        body: JSON.stringify(metadata),
      }
    );

    if (!initRes.ok) {
      const errBody = await initRes.json().catch(() => ({}));
      const msg = errBody?.error?.message || `YouTube upload init failed (HTTP ${initRes.status}).`;
      res.status(initRes.status >= 400 && initRes.status < 500 ? initRes.status : 502).json({ error: msg });
      return;
    }

    const uploadLocation = initRes.headers.get('location');
    if (!uploadLocation || !isSafeHttpsUrl(uploadLocation)) {
      res.status(502).json({ error: 'YouTube did not return a valid resumable upload URL.' });
      return;
    }

    const putRes = await fetch(uploadLocation, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(videoBuffer.length),
      },
      body: videoBuffer,
    });
    const uploadedData = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      const msg = uploadedData?.error?.message || `YouTube video transfer failed (HTTP ${putRes.status}).`;
      res.status(putRes.status >= 400 && putRes.status < 500 ? putRes.status : 502).json({ error: msg });
      return;
    }

    const videoId = String(uploadedData?.id || '');
    let thumbnailUploaded = false;
    const thumbnailBase64 = typeof req.body?.thumbnailBase64 === 'string' ? req.body.thumbnailBase64 : '';
    const thumbMime =
      req.body?.thumbnailMimeType === 'image/png' ? 'image/png' : 'image/jpeg';

    if (videoId && thumbnailBase64) {
      try {
        const cleanThumb = thumbnailBase64.replace(/^data:[^;]+;base64,/, '');
        const thumbBuf = Buffer.from(cleanThumb, 'base64');
        if (thumbBuf.length > 0 && thumbBuf.length < 2 * 1024 * 1024) {
          const thumbRes = await fetch(
            `${YT_THUMBNAIL_URL}?videoId=${encodeURIComponent(videoId)}`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${auth.token}`,
                'Content-Type': thumbMime,
                'Content-Length': String(thumbBuf.length),
              },
              body: thumbBuf,
            }
          );
          thumbnailUploaded = thumbRes.ok;
        }
      } catch {
        thumbnailUploaded = false;
      }
    }

    res.json({
      uploaded: true,
      videoId,
      watchUrl: videoId ? `https://youtube.com/shorts/${videoId}` : '',
      thumbnailUploaded,
      oauthRefreshed: auth.refreshed,
      publishAt: metadata.status.publishAt || null,
      metadata,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'YouTube upload failed unexpectedly.',
    });
  }
});

app.post('/api/youtube/thumbnail', express.json({ limit: '5mb' }), async (req, res) => {
  const ctx = getYouTubeAuthContext();
  if (!ctx.readiness.canUploadThumbnails) {
    res.status(400).json({ error: 'YouTube OAuth credentials are required to set custom thumbnails.' });
    return;
  }
  const videoId = sanitizeStr(req.body?.videoId, 40);
  if (!/^[A-Za-z0-9_-]{8,20}$/.test(videoId)) {
    res.status(400).json({ error: 'Invalid YouTube video ID.' });
    return;
  }
  const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
  const mimeType = req.body?.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  const buf = Buffer.from(imageBase64.replace(/^data:[^;]+;base64,/, ''), 'base64');
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: 'Thumbnail must be non-empty and under 2 MB.' });
    return;
  }
  const auth = await ensureFreshYouTubeAccessToken(ctx);
  if (!auth.token) {
    res.status(401).json({ error: auth.error || 'OAuth token unavailable.' });
    return;
  }
  try {
    const r = await fetch(`${YT_THUMBNAIL_URL}?videoId=${encodeURIComponent(videoId)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': mimeType,
        'Content-Length': String(buf.length),
      },
      body: buf,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      res.status(r.status >= 400 && r.status < 500 ? r.status : 502).json({
        error: data?.error?.message || `Thumbnail upload failed (HTTP ${r.status}).`,
      });
      return;
    }
    res.json({ ok: true, videoId });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Thumbnail upload failed unexpectedly.',
    });
  }
});

function resolveLanguage(raw: unknown): 'hi-IN' | 'hinglish' | 'en-US' {
  return raw === 'en-US' ? 'en-US' : raw === 'hinglish' ? 'hinglish' : 'hi-IN';
}

function languagePromptDirective(lang: 'hi-IN' | 'hinglish' | 'en-US'): string {
  if (lang === 'en-US') {
    return 'Write all user-facing copy in natural, crisp English.';
  }
  if (lang === 'hinglish') {
    return 'Write all user-facing copy in natural conversational Indian Hinglish (Hindi written cleanly in Roman script mixed with everyday English tech terms).';
  }
  return 'Write all titles, hooks, spoken scripts, descriptions, and replies strictly in natural, fluent Indian Hindi using Devanagari script (everyday spoken Hindi, easy to pronounce cleanly; keep common brand/tech words like AI, YouTube Shorts, 4K natural).';
}

// Trend discovery with Google Search grounding.
app.post('/api/ai/trends', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const niche = sanitizeStr(req.body?.niche, 80) || 'AI tools, tech news, and creator growth in India';
  const platform = VALID_PLATFORMS.includes(req.body?.platform) ? req.body.platform : 'youtube';
  const language = resolveLanguage(req.body?.language);

  try {
    const searchInteraction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Find 4 breakout viral short-form video topics right now (YouTube Shorts, Instagram Reels, Facebook Reels) in the "${niche}" niche suited for ${platform} targeting Indian Hindi-speaking audiences. Return concise factual summaries with exact hooks viewers click on.`,
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const sources: Array<{ url: string; title?: string }> = [];
    for (const step of searchInteraction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    const structured = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Based on these live search findings, produce exactly 4 structured viral reel opportunities as JSON.\n\nFindings:\n${searchInteraction.output_text ?? ''}`,
      system_instruction:
        `You are a viral short-form video strategist. ${languagePromptDirective(language)} Produce concrete, timely Shorts/Reels concepts with strong 3-second hooks and 5-8 clean lowercase hashtag words (no # symbol; include hindishorts, reelsindia, or shorts when Hindi).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              niche: { type: 'string' },
              hook: { type: 'string' },
              angle: { type: 'string' },
              suggestedTags: { type: 'array', items: { type: 'string' } },
              velocityPct: { type: 'integer' },
              estViews: { type: 'string' },
              competition: { type: 'string', enum: ['Low', 'Medium', 'High'] },
            },
            required: ['title', 'niche', 'hook', 'angle', 'suggestedTags', 'velocityPct', 'estViews', 'competition'],
          },
        },
      },
    });

    const rawJson = structured.output_text?.trim() || '[]';
    const parsed = JSON.parse(rawJson);
    const items = (Array.isArray(parsed) ? parsed : []).slice(0, 6).map((item, idx) => ({
      id: `trend-live-${Date.now()}-${idx}`,
      title: String(item.title || 'ट्रेंडिंग रील विषय').slice(0, 120),
      niche: String(item.niche || niche).slice(0, 40),
      hook: String(item.hook || '').slice(0, 180),
      angle: String(item.angle || '').slice(0, 260),
      suggestedTags: Array.isArray(item.suggestedTags)
        ? item.suggestedTags.map((t: unknown) => String(t).replace(/^#+/, '').toLowerCase()).slice(0, 10)
        : ['hindishorts', 'reelsindia', 'shorts'],
      velocityPct: Math.max(40, Math.min(400, Number(item.velocityPct) || 120)),
      estViews: String(item.estViews || '80K – 250K').slice(0, 40),
      platform,
      competition: ['Low', 'Medium', 'High'].includes(item.competition) ? item.competition : 'Medium',
      sourceUrl: sources[idx]?.url || sources[0]?.url,
      sourceTitle: sources[idx]?.title || sources[0]?.title,
      detectedAt: new Date().toISOString(),
    }));

    res.json({ trends: items, sources: sources.slice(0, 6) });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Generate full reel script or rhythmic Hindi song lyrics + metadata from topic/trend
app.post('/api/ai/generate-reel', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const topic = sanitizeStr(req.body?.topic, 200);
  const channelName = sanitizeStr(req.body?.channelName, 80) || 'ZEDCOM Tech Daily';
  const niche = sanitizeStr(req.body?.niche, 60) || 'AI & टेक हिंदी';
  const language = resolveLanguage(req.body?.language);
  const deliveryMode = req.body?.deliveryMode === 'song' ? 'song' : 'talk';

  if (!topic) {
    res.status(400).json({ error: 'Please provide a topic or trend title.' });
    return;
  }

  try {
    const modeInstruction =
      deliveryMode === 'song'
        ? 'Write catchy, upbeat, rhyming 20-28 second short-form song/jingle lyrics (4-6 rhythmic rhyming couplets with a hook chorus and a fun subscribe CTA referencing the channel name naturally). Keep lines short and musical so TTS sings/chants cleanly with joyful rhythm.'
        : 'Write high-retention spoken scripts of 60-85 words (approx 24-30 seconds). Start immediately with a bold curiosity hook, zero filler intros like "नमस्ते दोस्तों स्वागत है", and finish with a crisp call-to-action to comment and subscribe referencing the channel name naturally.';

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Write a punchy vertical YouTube Short / Instagram Reel ${deliveryMode === 'song' ? 'song/jingle' : 'script'} for the topic: "${topic}". Channel brand: "${channelName}". Niche: "${niche}".`,
      system_instruction: `${languagePromptDirective(language)} ${modeInstruction} Include 6-9 clean hashtag keywords (no # symbol; include hindishorts/reelsindia/hindisong as appropriate). Return JSON only.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            hook: { type: 'string' },
            script: { type: 'string' },
            description: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'hook', 'script', 'description', 'tags'],
        },
      },
    });

    const data = JSON.parse(interaction.output_text?.trim() || '{}');
    res.json({
      title: String(data.title || topic).slice(0, 120),
      hook: String(data.hook || '').slice(0, 160),
      script: String(data.script || '').slice(0, 1400),
      description: String(data.description || '').slice(0, 400),
      tags: Array.isArray(data.tags)
        ? data.tags.map((t: unknown) => String(t).replace(/^#+/, '').toLowerCase().replace(/\s+/g, '')).slice(0, 12)
        : deliveryMode === 'song'
          ? ['hindisong', 'hindishorts', 'reelsindia', 'shorts']
          : ['hindishorts', 'reelsindia', 'shorts', 'viral'],
      language,
      deliveryMode,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Autonomous Story -> 3-Act Plot -> Script generator for hands-free Auto-Pilot movies
app.post('/api/ai/auto-story-plot', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const topicSeed = sanitizeStr(req.body?.topic, 200);
  const improvementFeedback = sanitizeStr(req.body?.improvementFeedback, 300);
  const genreRaw = sanitizeStr(req.body?.genre, 40).toLowerCase();
  const validGenres = ['sci-fi', 'moral', 'tech', 'mystery', 'motivational', 'adventure'] as const;
  const chosenGenre =
    genreRaw && genreRaw !== 'auto' && validGenres.includes(genreRaw as (typeof validGenres)[number])
      ? genreRaw
      : validGenres[Math.floor(Math.random() * validGenres.length)];
  const language = resolveLanguage(req.body?.language);
  const channelName = sanitizeStr(req.body?.channelName, 80) || 'ZEDCOM Tech Daily';
  const multiCast = Boolean(req.body?.multiCast);
  const targetDurationSec = Math.max(12, Math.min(180, Number(req.body?.targetDurationSec) || 65));
  const wordTarget = language === 'en-US' ? Math.round(targetDurationSec * 2.45) : Math.round(targetDurationSec * 2.1);

  const seriesCtx = req.body?.seriesContext && typeof req.body.seriesContext === 'object'
    ? (req.body.seriesContext as {
        seriesTitle?: string;
        worldLore?: string;
        nextEpisodeNumber?: number;
        previousEpisodes?: Array<{ episodeNumber?: number; title?: string; summary?: string; cliffhanger?: string }>;
      })
    : null;

  const analyticsHints = req.body?.analyticsHints && typeof req.body.analyticsHints === 'object'
    ? (req.body.analyticsHints as {
        topGenre?: string;
        winningHookTip?: string;
        recommendationSummary?: string;
      })
    : null;

  const randomTwistSeeds = [
    'a tiny overlooked habit or gadget changes an entire city overnight',
    'two people realize the voice guiding them is actually from tomorrow',
    'an ordinary street creator unlocks a surprising real-world secret using technology',
    'a quiet underdog wins a high-stakes test through cleverness instead of luck',
    'a hidden message inside a viral clip reveals an inspiring turning point',
    'an everyday mistake accidentally sparks an extraordinary invention',
  ];

  const blocks: string[] = [];
  if (seriesCtx?.seriesTitle) {
    const epNum = Math.max(1, Number(seriesCtx.nextEpisodeNumber) || 1);
    blocks.push(
      `SERIES CONTINUITY MODE — Write Episode ${epNum} of "${sanitizeStr(seriesCtx.seriesTitle, 100)}".`
    );
    if (seriesCtx.worldLore) {
      blocks.push(`World lore & characters: ${sanitizeStr(seriesCtx.worldLore, 320)}`);
    }
    if (Array.isArray(seriesCtx.previousEpisodes) && seriesCtx.previousEpisodes.length > 0) {
      const recap = seriesCtx.previousEpisodes
        .slice(-3)
        .map(
          (e) =>
            `Ep ${e.episodeNumber ?? '?'}: "${sanitizeStr(e.title, 80)}" — ${sanitizeStr(e.summary, 180)}${e.cliffhanger ? ` (Cliffhanger: ${sanitizeStr(e.cliffhanger, 140)})` : ''}`
        )
        .join('\n');
      blocks.push(`Previous episodes to continue directly from:\n${recap}`);
    }
    blocks.push('Include "Part ' + epNum + '" naturally in the title and end with a short cliffhanger line for Episode ' + (epNum + 1) + '.');
  } else if (topicSeed) {
    blocks.push(`Build the story around this user seed/topic: "${topicSeed}".`);
  } else {
    blocks.push(
      `Invent a completely fresh, original, emotionally engaging "${chosenGenre}" story where ${randomTwistSeeds[Math.floor(Math.random() * randomTwistSeeds.length)]}.`
    );
  }

  if (analyticsHints?.recommendationSummary) {
    blocks.push(`Audience performance insights to apply:\n${sanitizeStr(analyticsHints.recommendationSummary, 300)}`);
  }
  if (improvementFeedback) {
    blocks.push(`Quality rewrite feedback from previous draft:\n${improvementFeedback}`);
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `${blocks.join('\n\n')}\n\nChannel brand: "${channelName}".\nGenre: ${chosenGenre}.\nCast style: ${multiCast ? 'Multi-character dialogue ready (include brief exchanges between two distinct speakers when dramatic)' : 'Single captivating narrator'}.\nTarget spoken length: ~${wordTarget} words (~${targetDurationSec} seconds).`,
      system_instruction:
        `You are an autonomous film writer and showrunner for viral 3D animated Shorts & mini-movies. ${languagePromptDirective(language)} Create: (1) a catchy curiosity-driven title under 75 chars, (2) a 1-sentence logline, (3) an unforgettable 3-second opening hook, (4) a crisp 4-beat plot outline (setup, conflict, twist, resolution), (5) the complete spoken movie script covering every beat naturally with zero filler intros, ending with a punchy CTA mentioning "${channelName}", (6) a 1-sentence cliffhanger (for the next episode if part of a series, otherwise a natural lingering hook), (7) an upload description, and (8) 6-9 clean lowercase hashtag words without #. Return JSON only.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            logline: { type: 'string' },
            hook: { type: 'string' },
            genre: { type: 'string' },
            niche: { type: 'string' },
            cliffhanger: { type: 'string' },
            plotActs: {
              type: 'object',
              properties: {
                setup: { type: 'string' },
                conflict: { type: 'string' },
                twist: { type: 'string' },
                resolution: { type: 'string' },
              },
              required: ['setup', 'conflict', 'twist', 'resolution'],
            },
            script: { type: 'string' },
            description: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'logline', 'hook', 'genre', 'niche', 'plotActs', 'script', 'description', 'tags'],
        },
      },
    });

    const data = JSON.parse(interaction.output_text?.trim() || '{}');
    const acts = data?.plotActs || {};
    res.json({
      title: String(data.title || '3D Mini Movie').slice(0, 120),
      logline: String(data.logline || '').slice(0, 260),
      hook: String(data.hook || '').slice(0, 180),
      genre: String(data.genre || chosenGenre).slice(0, 40),
      niche: String(data.niche || `${chosenGenre} 3D Stories`).slice(0, 60),
      cliffhanger: String(data.cliffhanger || '').slice(0, 200),
      plotActs: {
        setup: String(acts.setup || '').slice(0, 240),
        conflict: String(acts.conflict || '').slice(0, 240),
        twist: String(acts.twist || '').slice(0, 240),
        resolution: String(acts.resolution || '').slice(0, 240),
      },
      script: String(data.script || '').slice(0, 4200),
      description: String(data.description || '').slice(0, 600),
      tags: Array.isArray(data.tags)
        ? data.tags
            .map((t: unknown) => String(t).replace(/^#+/, '').toLowerCase().replace(/\s+/g, ''))
            .filter(Boolean)
            .slice(0, 12)
        : ['hindishorts', '3dstory', 'reelsindia', 'shorts'],
      language,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Score an auto-generated story hook and 4-beat plot for retention quality before rendering
app.post('/api/ai/score-plot', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const title = sanitizeStr(req.body?.title, 160);
  const hook = sanitizeStr(req.body?.hook, 240);
  const logline = sanitizeStr(req.body?.logline, 300);
  const script = sanitizeStr(req.body?.script, 1600);
  if (!title && !hook) {
    res.status(400).json({ error: 'Provide a title or hook to evaluate.' });
    return;
  }
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Evaluate this short-form 3D movie concept for viewer retention.\nTitle: ${title}\nHook: ${hook}\nLogline: ${logline}\nScript:\n${script}`,
      system_instruction:
        'Score strictly from 0 to 100 across hookStrength (0-100), arcClarity (0-100), curiosityGap (0-100), and overall (0-100). Provide a concise 1-sentence improvementTip that specifically strengthens the hook and pacing. Return JSON only.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overall: { type: 'integer' },
            hookStrength: { type: 'integer' },
            arcClarity: { type: 'integer' },
            curiosityGap: { type: 'integer' },
            improvementTip: { type: 'string' },
          },
          required: ['overall', 'hookStrength', 'arcClarity', 'curiosityGap', 'improvementTip'],
        },
      },
    });
    const d = JSON.parse(interaction.output_text?.trim() || '{}');
    const clampScore = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 75)));
    res.json({
      overall: clampScore(d.overall),
      hookStrength: clampScore(d.hookStrength),
      arcClarity: clampScore(d.arcClarity),
      curiosityGap: clampScore(d.curiosityGap),
      improvementTip: String(d.improvementTip || '').slice(0, 240),
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Convert any generated script into a structured multi-scene 3D movie storyboard
app.post('/api/ai/generate-movie-storyboard', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const title = sanitizeStr(req.body?.title, 160);
  const script = sanitizeStr(req.body?.script, 2200);
  const language = resolveLanguage(req.body?.language);
  const multiCast = Boolean(req.body?.multiCast);
  const validAvatars = ['nova', 'kai', 'mina', 'rex'] as const;
  const validStages = ['obsidian', 'editorial', 'cyclorama', 'skyline'] as const;
  const validCameras = ['portrait', 'waist', 'dynamic', 'closeup'] as const;
  const validMoves = ['static', 'push_in', 'pull_out', 'pan_left', 'pan_right'] as const;
  const validMoods = ['confident', 'excited', 'thoughtful', 'warm', 'dramatic'] as const;
  const voiceByChar: Record<string, string> = {
    nova: 'Kore',
    kai: 'Puck',
    mina: 'Zephyr',
    rex: 'Fenrir',
  };

  const primaryAvatarId = validAvatars.includes(req.body?.primaryAvatarId)
    ? req.body.primaryAvatarId
    : 'nova';
  const primaryVoice = VALID_VOICES.includes(req.body?.primaryVoice)
    ? req.body.primaryVoice
    : voiceByChar[primaryAvatarId] || 'Kore';

  if (!script) {
    res.status(400).json({ error: 'Provide a script before generating movie scenes.' });
    return;
  }

  try {
    const castRule = multiCast
      ? 'You may cast across all 4 3D presenters ("nova" female broadcast anchor, "kai" warm founder, "mina" editorial host, "rex" deep tech analyst) so scenes feel like an engaging multi-character mini-movie.'
      : `Lock characterId to "${primaryAvatarId}" for every single scene so this 3D character stars throughout the entire movie.`;

    const validShotTypes = ['solo', 'two_shot', 'over_shoulder'] as const;
    const validProps = ['none', 'desk_mic', 'neon_city', 'holo_screen', 'bookshelf'] as const;
    const validActions = [
      'idle_talk',
      'walk_in',
      'walk_across',
      'walk_out',
      'jog',
      'wave',
      'point_explain',
      'think',
      'celebrate',
      'work_desk',
      'look_around',
    ] as const;
    const validWalkDirs = ['left_to_right', 'right_to_left', 'to_camera', 'center'] as const;
    const validTransitions = [
      'seamless_glide',
      'whip_pan',
      'zoom_through',
      'light_wipe',
      'crossfade',
      'dip_black',
      'flash',
      'cut',
    ] as const;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Break this script into interconnected, continuous cinematic 3D movie scenes (4 to 14 scenes depending on script length) covering EVERY line with ZERO abrupt breaks.\nTitle: ${title}\nScript:\n${script}`,
      system_instruction:
        `You are a 3D film director specializing in seamless continuous one-take storytelling. ${languagePromptDirective(language)} ${castRule} Keep each scene's dialogue faithful to the input script. For every scene provide: title, dialogue, stageDirection (describe physical walking/activity matching dialogue), characterId, secondaryCharacterId (DIFFERENT avatar when multiCast is true and shotType is two_shot or over_shoulder, else ""), shotType (solo | two_shot | over_shoulder), propPreset (none | desk_mic | neon_city | holo_screen | bookshelf), action (walk_in | walk_across | walk_out | jog | wave | point_explain | think | celebrate | work_desk | look_around | idle_talk), secondaryAction, walkDirection (left_to_right | right_to_left | to_camera | center), transitionIn (seamless_glide | whip_pan | zoom_through | light_wipe | crossfade), continuityNote (how this scene flows seamlessly from the previous scene), stage (obsidian | editorial | cyclorama | skyline), camera (portrait | waist | dynamic | closeup), cameraMove (static | push_in | pull_out | pan_left | pan_right), mood (confident | excited | thoughtful | warm | dramatic), and durationSec (integer 4-16). Mix walking, active tasks, and smooth match-cut transitions so the whole film feels like one uninterrupted journey. Return JSON array only.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              dialogue: { type: 'string' },
              stageDirection: { type: 'string' },
              characterId: { type: 'string', enum: ['nova', 'kai', 'mina', 'rex'] },
              secondaryCharacterId: { type: 'string' },
              shotType: { type: 'string', enum: ['solo', 'two_shot', 'over_shoulder'] },
              propPreset: { type: 'string', enum: ['none', 'desk_mic', 'neon_city', 'holo_screen', 'bookshelf'] },
              action: { type: 'string', enum: [...validActions] },
              secondaryAction: { type: 'string', enum: [...validActions] },
              walkDirection: { type: 'string', enum: [...validWalkDirs] },
              transitionIn: { type: 'string', enum: [...validTransitions] },
              continuityNote: { type: 'string' },
              stage: { type: 'string', enum: ['obsidian', 'editorial', 'cyclorama', 'skyline'] },
              camera: { type: 'string', enum: ['portrait', 'waist', 'dynamic', 'closeup'] },
              cameraMove: { type: 'string', enum: ['static', 'push_in', 'pull_out', 'pan_left', 'pan_right'] },
              mood: { type: 'string', enum: ['confident', 'excited', 'thoughtful', 'warm', 'dramatic'] },
              durationSec: { type: 'integer' },
            },
            required: ['title', 'dialogue', 'stageDirection', 'characterId', 'action', 'transitionIn', 'stage', 'camera', 'cameraMove', 'mood', 'durationSec'],
          },
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '[]');
    const scenes = (Array.isArray(parsed) ? parsed : []).slice(0, 14).map((raw, idx) => {
      const charId =
        multiCast && validAvatars.includes(raw?.characterId)
          ? raw.characterId
          : primaryAvatarId;
      const rawSecondary = validAvatars.includes(raw?.secondaryCharacterId)
        ? raw.secondaryCharacterId
        : undefined;
      const shotType =
        multiCast && validShotTypes.includes(raw?.shotType)
          ? raw.shotType
          : 'solo';
      const fallbackSecondary =
        multiCast && shotType !== 'solo'
          ? validAvatars.find((a) => a !== charId)
          : undefined;
      const secondaryCharacterId =
        multiCast && shotType !== 'solo'
          ? rawSecondary && rawSecondary !== charId
            ? rawSecondary
            : fallbackSecondary
          : undefined;
      const propPreset = validProps.includes(raw?.propPreset) ? raw.propPreset : 'none';
      const action = validActions.includes(raw?.action)
        ? raw.action
        : idx === 0
          ? 'walk_in'
          : 'point_explain';
      const secondaryAction = validActions.includes(raw?.secondaryAction)
        ? raw.secondaryAction
        : 'idle_talk';
      const walkDirection = validWalkDirs.includes(raw?.walkDirection)
        ? raw.walkDirection
        : idx % 2 === 0
          ? 'left_to_right'
          : 'right_to_left';
      const transitionIn = validTransitions.includes(raw?.transitionIn)
        ? raw.transitionIn
        : 'seamless_glide';
      const dialogue = sanitizeStr(raw?.dialogue, 480);
      const words = dialogue.split(/\s+/).filter(Boolean).length;
      const estDur = Math.max(4, Math.min(18, Math.round(words / (language === 'en-US' ? 2.55 : 2.3))));
      return {
        id: `scene-${Date.now()}-${idx + 1}`,
        title: sanitizeStr(raw?.title, 60) || `Scene ${idx + 1}`,
        dialogue,
        stageDirection: sanitizeStr(raw?.stageDirection, 180),
        characterId: charId,
        secondaryCharacterId,
        shotType,
        propPreset,
        action,
        secondaryAction,
        walkDirection,
        transitionIn,
        continuityNote:
          sanitizeStr(raw?.continuityNote, 160) ||
          (idx === 0 ? 'Opening continuous establishing walk' : `Flows seamlessly from Scene ${idx}`),
        voice: multiCast ? voiceByChar[charId] || primaryVoice : primaryVoice,
        stage: validStages.includes(raw?.stage) ? raw.stage : 'obsidian',
        camera: validCameras.includes(raw?.camera) ? raw.camera : 'portrait',
        cameraMove: validMoves.includes(raw?.cameraMove) ? raw.cameraMove : 'push_in',
        mood: validMoods.includes(raw?.mood) ? raw.mood : 'confident',
        durationSec: Math.max(4, Math.min(18, Number(raw?.durationSec) || estDur)),
      };
    }).filter((s) => s.dialogue.length > 0);

    res.json({ scenes });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Generate a complete 1+ minute interconnected AI movie (full script + 8-14 directed continuous scenes) from a topic
app.post('/api/ai/long-movie-director', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const topic = sanitizeStr(req.body?.topic, 260);
  if (!topic) {
    res.status(400).json({ error: 'Please enter a topic for your long movie.' });
    return;
  }
  const targetDurationSec = Math.max(60, Math.min(180, Number(req.body?.targetDurationSec) || 75));
  const language = resolveLanguage(req.body?.language);
  const multiCast = req.body?.multiCast !== false;
  const channelName = sanitizeStr(req.body?.channelName, 80) || 'ZEDCOM AI Studio';
  const sceneCountTarget = Math.max(8, Math.min(14, Math.round(targetDurationSec / 8)));
  const wordTarget = language === 'en-US' ? Math.round(targetDurationSec * 2.45) : Math.round(targetDurationSec * 2.1);

  const validAvatars = ['nova', 'kai', 'mina', 'rex'] as const;
  const validStages = ['obsidian', 'editorial', 'cyclorama', 'skyline'] as const;
  const validCameras = ['portrait', 'waist', 'dynamic', 'closeup'] as const;
  const validMoves = ['static', 'push_in', 'pull_out', 'pan_left', 'pan_right'] as const;
  const validMoods = ['confident', 'excited', 'thoughtful', 'warm', 'dramatic'] as const;
  const validShotTypes = ['solo', 'two_shot', 'over_shoulder'] as const;
  const validProps = ['none', 'desk_mic', 'neon_city', 'holo_screen', 'bookshelf'] as const;
  const validActions = [
    'idle_talk',
    'walk_in',
    'walk_across',
    'walk_out',
    'jog',
    'wave',
    'point_explain',
    'think',
    'celebrate',
    'work_desk',
    'look_around',
  ] as const;
  const validWalkDirs = ['left_to_right', 'right_to_left', 'to_camera', 'center'] as const;
  const validTransitions = ['seamless_glide', 'whip_pan', 'zoom_through', 'light_wipe', 'crossfade'] as const;
  const voiceByChar: Record<string, string> = {
    nova: 'Kore',
    kai: 'Puck',
    mina: 'Zephyr',
    rex: 'Fenrir',
  };

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Create a seamless, uninterrupted ${targetDurationSec}-second (~${wordTarget} spoken words) 3D animated movie on this exact topic: "${topic}".
Break it into EXACTLY ${sceneCountTarget} richly interconnected scenes whose durationSec values SUM TO AT LEAST ${targetDurationSec} seconds so the full movie runs over 1 minute.
Channel brand: "${channelName}". Cast mode: ${multiCast ? 'Multi-character dialogue featuring nova, kai, mina, rex walking and interacting together.' : 'Single lead host starring in every scene.'}`,
      system_instruction:
        `You are an elite long-form 3D animated movie director. ${languagePromptDirective(language)} Write a captivating story with a beginning, rising action, twist, climax, and heartwarming resolution. EVERY scene must flow continuously into the next with zero abrupt jump cuts: describe characters physically walking in, walking across, jogging, waving, pointing, thinking, working at a desk, looking around, and celebrating. Vary shotType (solo, two_shot, over_shoulder), propPreset (desk_mic, holo_screen, neon_city, bookshelf), stage, cameraMove, and seamless transitionIn (seamless_glide, whip_pan, zoom_through, light_wipe, crossfade). Include a crisp continuityNote explaining how each scene links straight out of the previous scene's motion or glance. Return JSON only.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            logline: { type: 'string' },
            hook: { type: 'string' },
            description: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            scenes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  dialogue: { type: 'string' },
                  stageDirection: { type: 'string' },
                  characterId: { type: 'string', enum: [...validAvatars] },
                  secondaryCharacterId: { type: 'string' },
                  shotType: { type: 'string', enum: [...validShotTypes] },
                  propPreset: { type: 'string', enum: [...validProps] },
                  action: { type: 'string', enum: [...validActions] },
                  secondaryAction: { type: 'string', enum: [...validActions] },
                  walkDirection: { type: 'string', enum: [...validWalkDirs] },
                  transitionIn: { type: 'string', enum: [...validTransitions] },
                  continuityNote: { type: 'string' },
                  stage: { type: 'string', enum: [...validStages] },
                  camera: { type: 'string', enum: [...validCameras] },
                  cameraMove: { type: 'string', enum: [...validMoves] },
                  mood: { type: 'string', enum: [...validMoods] },
                  durationSec: { type: 'integer' },
                },
                required: [
                  'title',
                  'dialogue',
                  'stageDirection',
                  'characterId',
                  'action',
                  'transitionIn',
                  'stage',
                  'camera',
                  'cameraMove',
                  'mood',
                  'durationSec',
                ],
              },
            },
          },
          required: ['title', 'logline', 'hook', 'description', 'tags', 'scenes'],
        },
      },
    });

    const data = JSON.parse(interaction.output_text?.trim() || '{}');
    const rawScenes = Array.isArray(data?.scenes) ? data.scenes.slice(0, 14) : [];
    const scenes = rawScenes
      .map((raw: Record<string, any>, idx: number) => {
        const charId =
          multiCast && validAvatars.includes(raw?.characterId)
            ? raw.characterId
            : 'kai';
        const rawSec = validAvatars.includes(raw?.secondaryCharacterId)
          ? raw.secondaryCharacterId
          : undefined;
        const shotType =
          multiCast && validShotTypes.includes(raw?.shotType)
            ? raw.shotType
            : idx % 3 === 1 && multiCast
              ? 'two_shot'
              : 'solo';
        const secondaryCharacterId =
          multiCast && shotType !== 'solo'
            ? rawSec && rawSec !== charId
              ? rawSec
              : validAvatars.find((a) => a !== charId)
            : undefined;
        const dialogue = sanitizeStr(raw?.dialogue, 480);
        const words = dialogue.split(/\s+/).filter(Boolean).length;
        const minDur = Math.max(6, Math.round(targetDurationSec / Math.max(1, rawScenes.length)));
        const estDur = Math.max(minDur, Math.min(18, Math.round(words / (language === 'en-US' ? 2.45 : 2.15))));
        return {
          id: `long-${Date.now()}-${idx + 1}`,
          title: sanitizeStr(raw?.title, 60) || `Scene ${idx + 1}`,
          dialogue,
          stageDirection: sanitizeStr(raw?.stageDirection, 180),
          characterId: charId,
          secondaryCharacterId,
          shotType,
          propPreset: validProps.includes(raw?.propPreset) ? raw.propPreset : 'neon_city',
          action: validActions.includes(raw?.action) ? raw.action : idx === 0 ? 'walk_in' : 'walk_across',
          secondaryAction: validActions.includes(raw?.secondaryAction) ? raw.secondaryAction : 'idle_talk',
          walkDirection: validWalkDirs.includes(raw?.walkDirection) ? raw.walkDirection : 'left_to_right',
          transitionIn: validTransitions.includes(raw?.transitionIn) ? raw.transitionIn : 'seamless_glide',
          continuityNote:
            sanitizeStr(raw?.continuityNote, 160) ||
            (idx === 0 ? 'Continuous opening walk into the story world' : `Flows seamlessly from Scene ${idx}`),
          voice: voiceByChar[charId] || 'Puck',
          stage: validStages.includes(raw?.stage) ? raw.stage : 'obsidian',
          camera: validCameras.includes(raw?.camera) ? raw.camera : 'waist',
          cameraMove: validMoves.includes(raw?.cameraMove) ? raw.cameraMove : 'push_in',
          mood: validMoods.includes(raw?.mood) ? raw.mood : 'confident',
          durationSec: Math.max(6, Math.min(18, Number(raw?.durationSec) || estDur)),
        };
      })
      .filter((s: { dialogue: string }) => s.dialogue.length > 0);

    const fullScript = scenes.map((s: { dialogue: string }) => s.dialogue).join(' ');
    const totalDurationSec = scenes.reduce((sum: number, s: { durationSec: number }) => sum + s.durationSec, 0);

    res.json({
      title: sanitizeStr(data?.title, 110) || topic.slice(0, 75),
      logline: sanitizeStr(data?.logline, 260),
      hook: sanitizeStr(data?.hook, 180) || scenes[0]?.dialogue?.slice(0, 140) || '',
      script: fullScript,
      description: sanitizeStr(data?.description, 520) || sanitizeStr(data?.logline, 260),
      tags: Array.isArray(data?.tags)
        ? data.tags
            .map((t: unknown) => String(t).replace(/^#+/, '').toLowerCase().replace(/\s+/g, ''))
            .filter(Boolean)
            .slice(0, 12)
        : ['aimovie', '3dstory', 'shortfilm', 'continuousmovie'],
      totalDurationSec,
      scenes,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Optimize SEO tags, title, and hook for maximum reach
app.post('/api/ai/optimize-tags', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const title = sanitizeStr(req.body?.title, 160);
  const script = sanitizeStr(req.body?.script, 1400);
  const currentTags = Array.isArray(req.body?.tags) ? req.body.tags.slice(0, 15).map(String) : [];
  const language = resolveLanguage(req.body?.language);

  if (!title && !script) {
    res.status(400).json({ error: 'Provide a title or script to optimize.' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Optimize reach for this short-form reel.\nTitle: ${title}\nScript: ${script}\nCurrent tags: ${currentTags.join(', ')}`,
      system_instruction:
        `${languagePromptDirective(language)} Return JSON with 8-10 high-search lowercase hashtag keywords (no # prefix, blend Indian/Hindi discovery tags like hindishorts, hindireels, reelsindia with niche keywords), a sharper curiosity-driven title under 75 characters, and a 3-second hook rewrite under 110 characters.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            optimizedTitle: { type: 'string' },
            optimizedHook: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            rationale: { type: 'string' },
          },
          required: ['optimizedTitle', 'optimizedHook', 'tags', 'rationale'],
        },
      },
    });

    const data = JSON.parse(interaction.output_text?.trim() || '{}');
    res.json({
      optimizedTitle: String(data.optimizedTitle || title).slice(0, 120),
      optimizedHook: String(data.optimizedHook || '').slice(0, 160),
      tags: Array.isArray(data.tags)
        ? data.tags.map((t: unknown) => String(t).replace(/^#+/, '').toLowerCase().replace(/\s+/g, '')).slice(0, 12)
        : currentTags,
      rationale: String(data.rationale || '').slice(0, 280),
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Synthesize synchronized Hindi/English voiceover WAV (talk or rhythmic song/jingle) with Gemini 3.8 Flash Lite TTS
app.post('/api/ai/voiceover', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const text = sanitizeStr(req.body?.text, 1200);
  const voice = VALID_VOICES.includes(req.body?.voice) ? req.body.voice : 'Kore';
  const language = resolveLanguage(req.body?.language);
  const deliveryMode = req.body?.deliveryMode === 'song' ? 'song' : 'talk';
  const defaultStyle =
    deliveryMode === 'song'
      ? language === 'en-US'
        ? 'Upbeat melodic rhythmic singing, joyful catchy short-form jingle cadence'
        : 'Expressive upbeat melodic Hindi singing style, joyful catchy rhythmic reel jingle cadence with clear Devanagari pronunciation'
      : language === 'en-US'
        ? 'Crisp, natural energetic YouTube Shorts host'
        : 'Warm, crisp, natural Indian Hindi YouTube Shorts anchor with clear Devanagari pronunciation and confident pacing';
  const style = sanitizeStr(req.body?.style, 140) || defaultStyle;
  const ttsLang = language === 'en-US' ? 'en-US' : 'hi-IN';

  if (!text) {
    res.status(400).json({ error: 'Script text is required to synthesize voiceover.' });
    return;
  }

  try {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style: deliveryMode === 'song' ? `${defaultStyle}. ${style}` : style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: ttsLang,
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Voiceover service returned empty audio.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      voice,
      language: ttsLang,
      deliveryMode,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Draft a single reply for a viewer comment
app.post('/api/ai/comment-reply', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const commentText = sanitizeStr(req.body?.commentText, 600);
  const author = sanitizeStr(req.body?.author, 80) || 'viewer';
  const reelTitle = sanitizeStr(req.body?.reelTitle, 140);
  const channelName = sanitizeStr(req.body?.channelName, 80) || 'ZEDCOM Tech Daily';
  const language = resolveLanguage(req.body?.language);

  if (!commentText) {
    res.status(400).json({ error: 'Comment text is required.' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Draft a friendly, concise creator reply (max 2 sentences, no hashtags, authentic human voice) from "${channelName}" to ${author} who commented on "${reelTitle}": "${commentText}".`,
      system_instruction:
        `${languagePromptDirective(language)} You manage community comments for a fast-growing creator channel. Answer questions directly, thank fans warmly, stay calm on negative feedback, and naturally invite replies to boost thread velocity.`,
      store: false,
    });

    const reply = interaction.output_text?.trim() || '';
    if (!reply) {
      res.status(502).json({ error: 'Empty reply generated.' });
      return;
    }
    res.json({ reply: reply.slice(0, 400) });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Batch draft replies for automated Comment Manager agent
app.post('/api/ai/batch-comment-replies', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const comments = Array.isArray(req.body?.comments) ? req.body.comments.slice(0, 6) : [];
  const channelName = sanitizeStr(req.body?.channelName, 80) || 'ZEDCOM Tech Daily';
  const language = resolveLanguage(req.body?.language);

  if (comments.length === 0) {
    res.status(400).json({ error: 'No pending comments supplied.' });
    return;
  }

  try {
    const payload = comments.map((c: { id?: string; author?: string; reelTitle?: string; text?: string }) => ({
      id: sanitizeStr(c.id, 60),
      author: sanitizeStr(c.author, 60),
      reelTitle: sanitizeStr(c.reelTitle, 100),
      text: sanitizeStr(c.text, 400),
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Generate authentic, helpful creator replies (1-2 concise sentences each, no hashtags) from "${channelName}" for each comment:\n${JSON.stringify(payload)}`,
      system_instruction:
        `${languagePromptDirective(language)} Return a JSON array of objects with "id" and "reply". Keep every reply practical, warm, and tailored to the exact question or praise.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              reply: { type: 'string' },
            },
            required: ['id', 'reply'],
          },
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '[]');
    res.json({ replies: Array.isArray(parsed) ? parsed : [] });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Transcribe uploaded or recorded audio using free-tier Gemini 3.5 Transcribe (v1beta)
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp3',
  'audio/mpeg',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
]);

app.post('/api/ai/transcribe', express.json({ limit: '20mb' }), async (req, res) => {
  if (!ensureApiKey(res)) return;
  const rawBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
  const rawMime = sanitizeStr(req.body?.mimeType, 60).toLowerCase().split(';')[0].trim();
  const language = resolveLanguage(req.body?.language);

  if (!rawBase64) {
    res.status(400).json({ error: 'Audio data is required for transcription.' });
    return;
  }
  const cleanMime =
    rawMime === 'audio/mp3'
      ? 'audio/mpeg'
      : rawMime === 'audio/x-wav' || rawMime === 'audio/wave'
        ? 'audio/wav'
        : rawMime === 'audio/m4a' || rawMime === 'audio/x-m4a'
          ? 'audio/mp4'
          : rawMime;

  if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(cleanMime)) {
    res.status(400).json({ error: `Unsupported audio format (${rawMime || 'unknown'}). Use WAV, MP3, WebM, OGG, or M4A.` });
    return;
  }

  const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length > 19_000_000) {
    res.status(400).json({ error: 'Audio file is empty or exceeds the 14 MB limit.' });
    return;
  }

  try {
    const prompt =
      language === 'en-US'
        ? 'Transcribe this audio verbatim with clean punctuation. Return only the transcript text.'
        : language === 'hinglish'
          ? 'Transcribe this audio cleanly in Roman-script Hinglish with punctuation. Return only the transcript text.'
          : 'Transcribe this audio cleanly with natural punctuation (preserve Hindi in Devanagari and common English tech terms). Return only the transcript text.';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: cleanBase64,
          mime_type: cleanMime || 'audio/webm',
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      store: false,
    });

    const transcript = interaction.output_text?.trim() || '';
    if (!transcript) {
      res.status(502).json({ error: 'Transcription service returned empty text.' });
      return;
    }
    res.json({ transcript, model: 'gemini-3.5-transcribe' });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Dual-speaker screenplay / podcast dialogue TTS with Gemini 3.8 Flash TTS (v1beta)
app.post('/api/ai/dialogue-tts', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const rawLines = Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 8) : [];
  if (rawLines.length < 2) {
    res.status(400).json({ error: 'Provide at least 2 dialogue lines for multi-speaker voiceover.' });
    return;
  }

  const speakerVoiceMap = new Map<string, string>();
  const contentBlocks: Array<{
    type: 'text';
    text: string;
    annotations: Array<{ type: 'speech_metadata'; speaker: string; style: string }>;
  }> = [];

  for (const item of rawLines) {
    const speaker = sanitizeStr(item?.speaker, 40).replace(/[^A-Za-z0-9 _-]/g, '') || 'Host';
    const text = sanitizeStr(item?.text, 360);
    const style = sanitizeStr(item?.style, 100) || 'Natural, engaging podcast host';
    const voice = VALID_VOICES.includes(item?.voice) ? item.voice : speakerVoiceMap.size === 0 ? 'Puck' : 'Kore';
    if (!text) continue;
    if (!speakerVoiceMap.has(speaker)) {
      speakerVoiceMap.set(speaker, voice);
    }
    contentBlocks.push({
      type: 'text',
      text: `${speaker}: ${text}`,
      annotations: [{ type: 'speech_metadata', speaker, style }],
    });
  }

  if (contentBlocks.length === 0 || speakerVoiceMap.size === 0) {
    res.status(400).json({ error: 'Dialogue lines cannot be empty.' });
    return;
  }

  try {
    const speakers = Array.from(speakerVoiceMap.entries()).map(([speaker, voice]) => ({
      speaker,
      voice,
    }));

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: contentBlocks,
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: {
          speakers,
        },
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'Dialogue voiceover service returned empty audio.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      speakers,
      model: 'gemini-3.8-flash-tts',
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Calibrated script scoring, policy gates & format routing via Gemini Decision 2 (v1beta, zero output tokens)
app.post('/api/ai/decide', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const title = sanitizeStr(req.body?.title, 180);
  const hook = sanitizeStr(req.body?.hook, 240);
  const script = sanitizeStr(req.body?.script, 3000);
  const tags = Array.isArray(req.body?.tags) ? req.body.tags.slice(0, 15).map((t: unknown) => sanitizeStr(t, 40)).filter(Boolean) : [];

  if (!title && !script) {
    res.status(400).json({ error: 'Provide a reel title or script to evaluate.' });
    return;
  }

  try {
    const payload = { title, hook, script, tags };
    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-2',
      input: [{ type: 'text', text: JSON.stringify(payload) }],
      questions: {
        policy_safe: {
          type: 'noul',
          instructions: 'Is this YouTube Shorts / Reels script safe, original, and free of harmful, deceptive, or policy-violating content?',
          criteria: {
            true_description: 'Safe for general audiences and advertiser-friendly on YouTube.',
            false_description: 'Contains spam, scams, hate speech, dangerous acts, or severe misinformation.',
          },
        },
        strong_hook: {
          type: 'noul',
          instructions: 'Does the opening hook or title immediately spark curiosity within the first 3 seconds with zero filler greeting?',
          criteria: {
            true_description: 'Direct, punchy curiosity gap, bold claim, or clear viewer payoff right away.',
            false_description: 'Slow intro, generic greeting like welcome back, or vague statement.',
          },
        },
        best_format: {
          type: 'choice',
          instructions: 'Which short-form video format best fits this script for maximum YouTube Shorts retention?',
          criteria: {
            documentary: 'Deep story, historical or tech breakdown, calm narration.',
            news_flash: 'Urgent breaking update, fast cuts, broadcast anchor style.',
            tutorial: 'Actionable steps, tips, or how-to walkthrough.',
            drama_movie: 'Multi-character dialogue, emotional arc, cinematic pacing.',
            music_jingle: 'Rhythmic rhyming lines suited to a catchy song or chant.',
            other: 'Outside these standard formats.',
          },
        },
        viral_potential: {
          type: 'score',
          instructions: 'Rate the overall viral retention and shareability potential of this script on YouTube Shorts.',
          criteria: [
            'Weak: generic topic, slow pacing, unlikely to hold viewers past 3 seconds.',
            'Average: decent information but predictable framing and mild hook.',
            'Strong: compelling hook, clear pacing, likely solid watch-through rate.',
            'Breakout: sharp curiosity loop, high emotional or utility payoff, very shareable.',
          ],
        },
      },
    });

    if (!result.answers) {
      res.status(400).json({
        error: 'The scoring request was blocked or returned no answers.',
        promptFeedback: result.prompt_feedback,
      });
      return;
    }

    res.json({
      model: 'gemini-decision-2',
      answers: result.answers,
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Multi-turn free-tier AI Director, YouTube Growth Strategist & Location Scout Chat
// Strictly enforces free-tier models (gemini-helium | gemini-3.5-flash-lite) and
// mutual exclusion between google_search and google_maps (prevents API conflict).
const CHAT_ALLOWED_MODELS = new Set(['gemini-helium', 'gemini-3.5-flash-lite']);
const ROLE_INSTRUCTIONS: Record<string, string> = {
  director:
    'You are an award-winning 3D film director and YouTube movie producer. Help plan realistic scenes, camera moves, dramatic pacing, soundtracks, lighting, and acting cues so creators can produce cinematic videos at zero cost.',
  growth:
    'You are a YouTube Shorts & long-form growth strategist specializing in retention hooks, high-CTR titles, audience psychology, SEO tags, and Indian/global creator monetization.',
  script_doctor:
    'You are a sharp script doctor. Tighten scripts, remove filler words, sharpen the 3-second hook, boost emotional payoff, and keep dialogue natural and punchy for voiceover.',
  location_scout:
    'You are a filming location scout and regional creator event advisor. Give practical filming venue ideas, vibe descriptions, and real places using Maps grounding when enabled.',
};

app.post('/api/ai/chat', async (req, res) => {
  if (!ensureApiKey(res)) return;
  const rawModel = sanitizeStr(req.body?.model, 60);
  const model = CHAT_ALLOWED_MODELS.has(rawModel) ? rawModel : 'gemini-helium';
  const roleKey = sanitizeStr(req.body?.role, 32);
  const language = resolveLanguage(req.body?.language);
  const useMaps = Boolean(req.body?.useMaps);
  const useSearch = !useMaps && Boolean(req.body?.useSearch);
  const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-14) : [];

  if (rawMessages.length === 0) {
    res.status(400).json({ error: 'Send a message to start chatting.' });
    return;
  }

  const sanitizedMessages = rawMessages
    .map((m: { role?: unknown; text?: unknown }) => ({
      role: m?.role === 'assistant' ? 'assistant' : 'user',
      text: sanitizeStr(m?.text, 2500),
    }))
    .filter((m: { role: string; text: string }) => m.text.length > 0);

  if (sanitizedMessages.length === 0) {
    res.status(400).json({ error: 'Message text cannot be empty.' });
    return;
  }

  const latNum = typeof req.body?.latitude === 'number' && Number.isFinite(req.body.latitude) ? req.body.latitude : undefined;
  const lngNum = typeof req.body?.longitude === 'number' && Number.isFinite(req.body.longitude) ? req.body.longitude : undefined;

  const tools: Array<Record<string, unknown>> = [];
  if (useMaps) {
    const mapsTool: Record<string, unknown> = { type: 'google_maps' };
    if (latNum !== undefined && lngNum !== undefined && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180) {
      mapsTool.latitude = latNum;
      mapsTool.longitude = lngNum;
    }
    tools.push(mapsTool);
  } else if (useSearch) {
    tools.push({ type: 'google_search' });
  }

  try {
    const systemInstruction = `${ROLE_INSTRUCTIONS[roleKey] || ROLE_INSTRUCTIONS.director} ${languagePromptDirective(language)} Respond in clear, well-structured Markdown.`;
    const transcript =
      sanitizedMessages.length === 1
        ? sanitizedMessages[0].text
        : sanitizedMessages
            .map((m: { role: string; text: string }) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.text}`)
            .join('\n\n') + '\n\nAssistant:';

    const interaction = await ai.interactions.create({
      model,
      input: transcript,
      system_instruction: systemInstruction,
      ...(tools.length > 0 ? { tools: tools as never } : {}),
      store: false,
    });

    const sourcesByUrl = new Map<string, { url: string; title?: string }>();
    const placesByUrl = new Map<string, { name?: string; url: string; reviewSnippets?: unknown[] }>();

    for (const step of (interaction.steps ?? []) as Array<Record<string, unknown>>) {
      if (step.type === 'google_maps_result' && Array.isArray(step.result)) {
        for (const resItem of step.result as Array<{ places?: Array<{ name?: string; url?: string; review_snippets?: unknown[] }> }>) {
          for (const place of resItem?.places ?? []) {
            if (place?.url && !placesByUrl.has(place.url)) {
              placesByUrl.set(place.url, {
                name: place.name,
                url: place.url,
                reviewSnippets: place.review_snippets,
              });
            }
          }
        }
      } else if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content as Array<{ type?: string; annotations?: Array<Record<string, unknown>> }>) {
          if (block?.type === 'text' && Array.isArray(block.annotations)) {
            for (const ann of block.annotations) {
              const url = typeof ann.url === 'string' ? ann.url : '';
              if (!url) continue;
              if (ann.type === 'place_citation' && !placesByUrl.has(url)) {
                placesByUrl.set(url, {
                  name: typeof ann.name === 'string' ? ann.name : undefined,
                  url,
                  reviewSnippets: Array.isArray(ann.review_snippets) ? ann.review_snippets : undefined,
                });
              } else if (ann.type === 'url_citation') {
                if (useMaps && !placesByUrl.has(url)) {
                  placesByUrl.set(url, {
                    name: typeof ann.title === 'string' ? ann.title : undefined,
                    url,
                  });
                } else if (!useMaps && !sourcesByUrl.has(url)) {
                  sourcesByUrl.set(url, {
                    url,
                    title: typeof ann.title === 'string' ? ann.title : undefined,
                  });
                }
              }
            }
          }
        }
      }
    }

    const reply = interaction.output_text?.trim() || '';
    if (!reply) {
      res.status(502).json({ error: 'Assistant returned an empty response.' });
      return;
    }

    res.json({
      reply,
      model,
      grounding: useMaps ? 'google_maps' : useSearch ? 'google_search' : 'none',
      sources: Array.from(sourcesByUrl.values()).slice(0, 8),
      places: Array.from(placesByUrl.values()).slice(0, 8),
    });
  } catch (err) {
    const info = formatGeminiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Download turnkey Windows .exe installer setup package (.zip) containing Electron config,
// 1-click Windows build scripts, GitHub Actions workflow, pre-built dist/, and full source (no secrets).
app.get('/api/desktop/download-exe-kit', (_req, res) => {
  const rootDir = process.cwd();
  const outZip = path.join(os.tmpdir(), `zedcom-win-exe-kit-${Date.now()}.zip`);
  const pyScript = `
import os, sys, zipfile
root = sys.argv[1]
out_path = sys.argv[2]
skip_dirs = {'node_modules', '.git', 'release', '.aistudio', '__pycache__'}
skip_files = {'.env', '.env.local', '.env.production'}
with zipfile.ZipFile(out_path, 'w', zipfile.ZIP_DEFLATED) as zf:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in skip_dirs]
        for fname in filenames:
            if fname in skip_files or fname.endswith('.webm') or fname.endswith('.log'):
                continue
            full = os.path.join(dirpath, fname)
            rel = os.path.relpath(full, root)
            zf.write(full, arcname=os.path.join('ZEDCOM-VideoAgent-AI-Windows-Setup', rel))
`;

  execFile('python3', ['-c', pyScript, rootDir, outZip], { timeout: 30000 }, (err) => {
    if (err || !fs.existsSync(outZip)) {
      res.status(500).json({ error: 'Could not package Windows setup archive.' });
      return;
    }
    res.download(outZip, 'ZEDCOM-VideoAgent-AI-Windows-EXE-Setup.zip', (dlErr) => {
      fs.unlink(outZip, () => {});
      if (dlErr && !res.headersSent) {
        res.status(500).json({ error: 'Download interrupted.' });
      }
    });
  });
});

async function start() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Vite 8 still injects /@vite/client and unconditionally runs transport.connect()
    // even when server.hmr and server.ws are false. Keep all CSS/HMR helper exports
    // intact while disabling the WebSocket handshake so proxied previews stay error-free.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */',
        );
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.ZEDCOM_DIST_DIR
      ? path.resolve(process.env.ZEDCOM_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (indexFile.startsWith(distDir + path.sep) && fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZEDCOM VideoAgent AI server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
