import type { ArtifactKind, ProjectArtifact, ReelProject } from '../types/studio';
import { buildCaptionCues, estimateScriptDurationSec, getTotalMovieDuration } from './studioLogic';
import { resolveCharacterVoiceTone } from './voiceTone';

export const ARTIFACTS_STORAGE_KEY = 'zedcom_free_artifacts_v1';
export const FREE_PLAN_MAX_ARTIFACTS = 50;

function slugifyFilename(input: string, fallback = 'zedcom-reel'): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return cleaned || fallback;
}

function byteSize(text: string): number {
  try {
    return new Blob([text]).size;
  } catch {
    return text.length;
  }
}

export function formatArtifactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSrtTimestamp(sec: number, separator: ',' | '.' = ','): string {
  const clamped = Math.max(0, sec);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const p3 = (n: number) => String(Math.min(999, n)).padStart(3, '0');
  return `${p2(hrs)}:${p2(mins)}:${p2(secs)}${separator}${p3(ms)}`;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function collectReelCues(reel: ReelProject): Array<{ text: string; startSec: number; endSec: number }> {
  const scenes = reel.movieScenes || [];
  if (scenes.length > 0) {
    const out: Array<{ text: string; startSec: number; endSec: number }> = [];
    let cursor = 0;
    for (const sc of scenes) {
      const dur = Math.max(2, sc.durationSec || 4);
      const local = buildCaptionCues(sc.dialogue || '', dur);
      for (const cue of local) {
        out.push({
          text: cue.text,
          startSec: cursor + cue.startSec,
          endSec: cursor + cue.endSec,
        });
      }
      cursor += dur;
    }
    if (out.length > 0) return out;
  }
  const dur = Math.max(
    reel.durationSec || 0,
    estimateScriptDurationSec(reel.script, reel.language || 'hi-IN') || 10
  );
  return buildCaptionCues(reel.script || reel.hook || reel.title, dur);
}

export function buildSrtArtifact(reel: ReelProject): ProjectArtifact {
  const cues = collectReelCues(reel);
  const body = cues
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTimestamp(c.startSec, ',')} --> ${formatSrtTimestamp(c.endSec, ',')}\n${c.text}\n`
    )
    .join('\n');
  const slug = slugifyFilename(reel.title, reel.id);
  return {
    id: makeId('art-srt'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'subtitles_srt',
    title: `${reel.title.slice(0, 40)} — SRT Subtitles`,
    filename: `${slug}.srt`,
    mimeType: 'application/x-subrip',
    content: body,
    sizeBytes: byteSize(body),
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function buildVttArtifact(reel: ReelProject): ProjectArtifact {
  const cues = collectReelCues(reel);
  const body = `WEBVTT\n\n${cues
    .map(
      (c) =>
        `${formatSrtTimestamp(c.startSec, '.')} --> ${formatSrtTimestamp(c.endSec, '.')}\n${c.text}\n`
    )
    .join('\n')}`;
  const slug = slugifyFilename(reel.title, reel.id);
  return {
    id: makeId('art-vtt'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'subtitles_vtt',
    title: `${reel.title.slice(0, 40)} — WebVTT Captions`,
    filename: `${slug}.vtt`,
    mimeType: 'text/vtt',
    content: body,
    sizeBytes: byteSize(body),
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function buildStoryboardArtifact(reel: ReelProject): ProjectArtifact {
  const scenes = reel.movieScenes || [];
  const totalSec =
    scenes.length > 0
      ? getTotalMovieDuration(scenes)
      : Math.max(reel.durationSec || 0, estimateScriptDurationSec(reel.script, reel.language || 'hi-IN') || 10);
  const tone = resolveCharacterVoiceTone(reel.avatar, reel.avatar.id);
  const lines: string[] = [
    `# ${reel.title}`,
    '',
    `- **Plan:** Free Local Artifacts`,
    `- **Language:** ${reel.language || 'hi-IN'}`,
    `- **Duration:** ${totalSec.toFixed(1)}s`,
    `- **Lead Avatar:** ${reel.avatar.id} · Voice: ${reel.avatar.voice} (Pitch ${tone.pitch.toFixed(2)}×, Speed ${tone.speed.toFixed(2)}×)`,
    `- **Stage Environment:** ${reel.avatar.stage}`,
    `- **Default Camera:** ${reel.avatar.camera}`,
    '',
    `## Hook`,
    reel.hook || '—',
    '',
    `## Full Script`,
    reel.script || '—',
    '',
  ];

  if (scenes.length > 0) {
    lines.push(`## Movie Scenes (${scenes.length})`);
    lines.push('');
    let cursor = 0;
    scenes.forEach((sc, idx) => {
      const dur = Math.max(2, sc.durationSec || 4);
      const scTone = resolveCharacterVoiceTone(reel.avatar, sc.characterId);
      lines.push(
        `### Scene ${idx + 1}: ${sc.title} (${cursor.toFixed(1)}s – ${(cursor + dur).toFixed(1)}s)`
      );
      lines.push(
        `- **Cast:** ${sc.characterId}${sc.secondaryCharacterId ? ` + ${sc.secondaryCharacterId}` : ''} · **Shot:** ${sc.camera} (${sc.cameraMove})`
      );
      lines.push(
        `- **Set:** ${sc.stage} · **Mood:** ${sc.mood} · **Voice:** ${sc.voice} (Pitch ${scTone.pitch.toFixed(2)}×, Speed ${scTone.speed.toFixed(2)}×)`
      );
      lines.push(`- **Action:** ${sc.action || 'idle_talk'} · **Transition:** ${sc.transitionIn || 'seamless_glide'}`);
      if (sc.stageDirection) lines.push(`- **Direction:** ${sc.stageDirection}`);
      lines.push(`- **Dialogue:** ${sc.dialogue}`);
      lines.push('');
      cursor += dur;
    });
  }

  const body = lines.join('\n');
  const slug = slugifyFilename(reel.title, reel.id);
  return {
    id: makeId('art-md'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'storyboard_md',
    title: `${reel.title.slice(0, 40)} — Storyboard Sheet`,
    filename: `${slug}-storyboard.md`,
    mimeType: 'text/markdown',
    content: body,
    sizeBytes: byteSize(body),
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function buildSeoPackArtifact(reel: ReelProject): ProjectArtifact {
  const tags = reel.tags.map((t) => `#${t.replace(/^#+/, '')}`).join(' ');
  const body = [
    `ZEDCOM VideoAgent AI — Publish SEO Pack (Free Plan)`,
    `===================================================`,
    `Title: ${reel.title}`,
    `Niche: ${reel.niche}`,
    `Platforms: ${reel.platforms.join(', ')}`,
    `Scheduled: ${reel.scheduledAt}`,
    ``,
    `Hook:`,
    reel.hook || '—',
    ``,
    `Description:`,
    reel.description || '—',
    ``,
    `Hashtags:`,
    tags || '#shorts #reels',
    ``,
  ].join('\n');
  const slug = slugifyFilename(reel.title, reel.id);
  return {
    id: makeId('art-seo'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'seo_pack',
    title: `${reel.title.slice(0, 40)} — SEO Publish Pack`,
    filename: `${slug}-seo-pack.txt`,
    mimeType: 'text/plain',
    content: body,
    sizeBytes: byteSize(body),
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function buildProjectJsonArtifact(reel: ReelProject): ProjectArtifact {
  // Strip large inline base64 WAV audio payloads so portable JSON stays lightweight on the free plan
  const portable: ReelProject = {
    ...reel,
    audioBase64: undefined,
    thumbnailDataUrl: undefined,
    movieScenes: reel.movieScenes?.map((sc) => ({ ...sc, audioBase64: undefined })),
  };
  const body = JSON.stringify(
    {
      schema: 'zedcom-videoagent-artifact/v1',
      plan: 'free',
      exportedAt: new Date().toISOString(),
      reel: portable,
    },
    null,
    2
  );
  const slug = slugifyFilename(reel.title, reel.id);
  return {
    id: makeId('art-json'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'project_json',
    title: `${reel.title.slice(0, 40)} — Project Bundle`,
    filename: `${slug}-project.json`,
    mimeType: 'application/json',
    content: body,
    sizeBytes: byteSize(body),
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function buildThumbnailArtifact(reel: ReelProject, dataUrl: string, label = '3D Snapshot'): ProjectArtifact {
  const slug = slugifyFilename(reel.title, reel.id);
  const isJpeg = dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg');
  const isWebp = dataUrl.startsWith('data:image/webp');
  const mimeType = isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : 'image/png';
  const ext = isJpeg ? 'jpg' : isWebp ? 'webp' : 'png';
  const payload = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  const estBytes = Math.round((payload.length * 3) / 4);
  return {
    id: makeId('art-img'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'thumbnail_png',
    title: `${reel.title.slice(0, 38)} — ${label}`,
    filename: `${slug}-thumbnail.${ext}`,
    mimeType,
    content: dataUrl,
    sizeBytes: estBytes,
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function buildVideoExportArtifact(
  reel: ReelProject,
  filename: string,
  sizeBytes: number,
  objectUrl: string
): ProjectArtifact {
  return {
    id: makeId('art-vid'),
    reelId: reel.id,
    reelTitle: reel.title,
    kind: 'video_export',
    title: `${reel.title.slice(0, 38)} — Video Export`,
    filename,
    mimeType: 'video/webm',
    content: objectUrl,
    sizeBytes,
    createdAt: new Date().toISOString(),
    plan: 'free',
  };
}

export function generateFreeArtifactBundle(
  reel: ReelProject,
  thumbnailDataUrl?: string | null
): ProjectArtifact[] {
  const items: ProjectArtifact[] = [
    buildSrtArtifact(reel),
    buildVttArtifact(reel),
    buildStoryboardArtifact(reel),
    buildSeoPackArtifact(reel),
    buildProjectJsonArtifact(reel),
  ];
  if (thumbnailDataUrl) {
    items.unshift(buildThumbnailArtifact(reel, thumbnailDataUrl, '3D Snapshot'));
  }
  return items;
}

export function downloadArtifactFile(artifact: ProjectArtifact): void {
  const a = document.createElement('a');
  if (artifact.kind === 'thumbnail_png' || artifact.kind === 'video_export') {
    a.href = artifact.content;
    a.download = artifact.filename;
    a.click();
    return;
  }
  const blob = new Blob([artifact.content], { type: `${artifact.mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = artifact.filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function getArtifactKindLabel(kind: ArtifactKind): string {
  switch (kind) {
    case 'subtitles_srt':
      return 'SRT Subtitles';
    case 'subtitles_vtt':
      return 'WebVTT';
    case 'storyboard_md':
      return 'Storyboard';
    case 'seo_pack':
      return 'SEO Pack';
    case 'thumbnail_png':
      return '3D Snapshot';
    case 'project_json':
      return 'Project JSON';
    case 'video_export':
      return 'Video Export';
  }
}

export function loadArtifactsFromStorage(): ProjectArtifact[] {
  try {
    const raw = localStorage.getItem(ARTIFACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ProjectArtifact =>
          Boolean(item && typeof item.id === 'string' && typeof item.filename === 'string' && typeof item.content === 'string')
      )
      .slice(0, FREE_PLAN_MAX_ARTIFACTS);
  } catch {
    return [];
  }
}

export function saveArtifactsToStorage(artifacts: ProjectArtifact[]): void {
  try {
    // Exclude ephemeral blob: URLs (video exports) and oversized PNG data URLs from localStorage quota
    const persistable = artifacts
      .filter((a) => !a.content.startsWith('blob:'))
      .slice(0, FREE_PLAN_MAX_ARTIFACTS)
      .map((a) => (a.kind === 'thumbnail_png' && a.sizeBytes > 650_000 ? null : a))
      .filter((a): a is ProjectArtifact => a !== null);
    localStorage.setItem(ARTIFACTS_STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Fallback: keep only lightweight text/JSON artifacts when browser storage is tight
    try {
      const textOnly = artifacts
        .filter((a) => a.kind !== 'thumbnail_png' && a.kind !== 'video_export')
        .slice(0, 30);
      localStorage.setItem(ARTIFACTS_STORAGE_KEY, JSON.stringify(textOnly));
    } catch {
      // Ignore storage quota errors silently on free local storage
    }
  }
}
