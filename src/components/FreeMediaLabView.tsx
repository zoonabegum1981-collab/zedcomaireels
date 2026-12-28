import { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileAudio,
  Globe,
  Layers,
  Loader2,
  MapPin,
  Mic,
  Music,
  Send,
  ShieldCheck,
  Square,
  Upload,
} from 'lucide-react';
import {
  SOUNDTRACK_MOODS,
  renderProceduralSoundtrack,
  type GeneratedSoundtrack,
  type SoundtrackMoodId,
} from '../utils/musicSynth';
import type { ContentLanguage, ReelProject } from '../types/studio';

interface FreeMediaLabViewProps {
  activeReel: ReelProject;
  onUpdateReel: (updated: ReelProject) => void;
  onAttachSoundtrack: (url: string, label: string) => void;
  activeSoundtrackLabel?: string;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type LabTab = 'soundtrack' | 'layers' | 'transcribe' | 'director';

interface SvgLayerItem {
  id: string;
  label: string;
  visible: boolean;
  kind: 'bg' | 'glow' | 'grid' | 'badge' | 'headline' | 'subline' | 'handle';
}

interface DecisionAnswers {
  policy_safe?: { type: 'noul'; noul: number; confidence: number };
  strong_hook?: { type: 'noul'; noul: number; confidence: number };
  best_format?: { type: 'choice'; choice: string; confidence: number; probabilities: Record<string, number> };
  viral_potential?: { type: 'score'; score: number; confidence: number; legend: Record<string, string>; probabilities: Record<string, number> };
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
  grounding?: 'none' | 'google_search' | 'google_maps';
  sources?: Array<{ url: string; title?: string }>;
  places?: Array<{ name?: string; url: string; reviewSnippets?: unknown[] }>;
}

const DEFAULT_LAYERS: SvgLayerItem[] = [
  { id: 'bg', label: 'Cinematic Backdrop', visible: true, kind: 'bg' },
  { id: 'glow', label: 'Key Light Beams', visible: true, kind: 'glow' },
  { id: 'grid', label: 'Perspective Grid', visible: true, kind: 'grid' },
  { id: 'badge', label: 'Category Badge', visible: true, kind: 'badge' },
  { id: 'headline', label: 'Main Headline Text', visible: true, kind: 'headline' },
  { id: 'subline', label: 'Subheadline Text', visible: true, kind: 'subline' },
  { id: 'handle', label: 'Channel Handle', visible: true, kind: 'handle' },
];

const CHAT_ROLES = [
  { id: 'director', label: '3D Film Director' },
  { id: 'growth', label: 'YouTube Growth' },
  { id: 'script_doctor', label: 'Script Doctor' },
  { id: 'location_scout', label: 'Location Scout' },
] as const;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTextLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function safeExternalUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function FreeMediaLabView({
  activeReel,
  onUpdateReel,
  onAttachSoundtrack,
  activeSoundtrackLabel,
  onNotify,
}: FreeMediaLabViewProps) {
  const [tab, setTab] = useState<LabTab>('soundtrack');

  const [mood, setMood] = useState<SoundtrackMoodId>('tech_pulse');
  const [bpm, setBpm] = useState<number>(118);
  const [durationSec, setDurationSec] = useState<number>(Math.max(12, Math.min(60, activeReel.durationSec || 24)));
  const [intensity, setIntensity] = useState<number>(0.72);
  const [renderingMusic, setRenderingMusic] = useState(false);
  const [soundtrack, setSoundtrack] = useState<GeneratedSoundtrack | null>(null);

  const prevUrlRef = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (prevUrlRef.current && prevUrlRef.current !== soundtrack?.url) {
        URL.revokeObjectURL(prevUrlRef.current);
      }
    };
  }, [soundtrack?.url]);

  const handleMoodSelect = (id: SoundtrackMoodId) => {
    setMood(id);
    const preset = SOUNDTRACK_MOODS.find((m) => m.id === id);
    if (preset) setBpm(preset.defaultBpm);
  };

  const handleGenerateMusic = async () => {
    setRenderingMusic(true);
    try {
      const result = await renderProceduralSoundtrack({ mood, durationSec, bpm, intensity });
      prevUrlRef.current = soundtrack?.url || null;
      setSoundtrack(result);
      onNotify('Generated royalty-free stereo WAV soundtrack in browser.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to synthesize audio.', 'error');
    } finally {
      setRenderingMusic(false);
    }
  };

  const handleDownloadWav = () => {
    if (!soundtrack) return;
    const a = document.createElement('a');
    a.href = soundtrack.url;
    a.download = `zedcom-${soundtrack.mood}-${soundtrack.durationSec}s.wav`;
    a.click();
  };

  const [svgFormat, setSvgFormat] = useState<'16:9' | '9:16'>('16:9');
  const [layers, setLayers] = useState<SvgLayerItem[]>(DEFAULT_LAYERS);
  const [badgeText, setBadgeText] = useState(activeReel.niche || 'AI CINEMA');
  const [headlineText, setHeadlineText] = useState(activeReel.title || 'New 3D Movie Short');
  const [sublineText, setSublineText] = useState(activeReel.hook || 'Built 100% free inside ZEDCOM Studio');
  const [handleText, setHandleText] = useState(activeReel.brand.handle || '@zedcomai');
  const [bgStart, setBgStart] = useState('#090D16');
  const [bgEnd, setBgEnd] = useState('#1A1025');
  const [accentHex, setAccentHex] = useState(activeReel.brand.accentColor || '#E5484D');
  const [textHex, setTextHex] = useState('#FFFFFF');
  const [importedSvg, setImportedSvg] = useState<string | null>(null);

  const generatedSvg = useMemo(() => {
    if (importedSvg) return importedSvg;
    const w = svgFormat === '16:9' ? 1280 : 720;
    const h = svgFormat === '16:9' ? 720 : 1280;
    const padX = svgFormat === '16:9' ? 88 : 64;
    const titleSize = svgFormat === '16:9' ? 74 : 62;
    const titleLines = wrapTextLines(headlineText, svgFormat === '16:9' ? 22 : 16, 3);
    const subLines = wrapTextLines(sublineText, svgFormat === '16:9' ? 42 : 28, 2);
    const titleStartY = svgFormat === '16:9' ? 300 : 490;
    const subStartY = titleStartY + titleLines.length * (titleSize * 1.15) + 26;

    const defs = `
      <defs>
        <linearGradient id="zc-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${escapeXml(bgStart)}" />
          <stop offset="100%" stop-color="${escapeXml(bgEnd)}" />
        </linearGradient>
        <radialGradient id="zc-glow-a" cx="82%" cy="22%" r="58%">
          <stop offset="0%" stop-color="${escapeXml(accentHex)}" stop-opacity="0.52" />
          <stop offset="100%" stop-color="${escapeXml(accentHex)}" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="zc-glow-b" cx="15%" cy="88%" r="55%">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#38BDF8" stop-opacity="0" />
        </radialGradient>
      </defs>
    `;

    const layerSvg = layers
      .filter((l) => l.visible)
      .map((l) => {
        if (l.kind === 'bg') {
          return `<g id="layer-bg"><rect width="${w}" height="${h}" fill="url(#zc-bg)" /></g>`;
        }
        if (l.kind === 'glow') {
          return `<g id="layer-glow">
            <rect width="${w}" height="${h}" fill="url(#zc-glow-a)" />
            <rect width="${w}" height="${h}" fill="url(#zc-glow-b)" />
            <polygon points="${Math.round(w * 0.58)},0 ${Math.round(w * 0.85)},0 ${Math.round(w * 0.42)},${h} ${Math.round(w * 0.18)},${h}" fill="${escapeXml(accentHex)}" opacity="0.08" />
          </g>`;
        }
        if (l.kind === 'grid') {
          const vLines: string[] = [];
          const step = svgFormat === '16:9' ? 80 : 60;
          for (let x = step; x < w; x += step) {
            vLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="#FFFFFF" stroke-opacity="0.05" stroke-width="1" />`);
          }
          for (let y = step; y < h; y += step) {
            vLines.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="#FFFFFF" stroke-opacity="0.05" stroke-width="1" />`);
          }
          return `<g id="layer-grid">${vLines.join('')}</g>`;
        }
        if (l.kind === 'badge') {
          const bw = Math.max(170, badgeText.length * 14 + 44);
          const by = svgFormat === '16:9' ? 148 : 340;
          return `<g id="layer-badge">
            <rect x="${padX}" y="${by}" width="${bw}" height="46" rx="8" fill="${escapeXml(accentHex)}" />
            <text x="${padX + 22}" y="${by + 30}" fill="#FFFFFF" font-family="Outfit, sans-serif" font-size="22" font-weight="700" letter-spacing="1.8">${escapeXml(badgeText.toUpperCase())}</text>
          </g>`;
        }
        if (l.kind === 'headline') {
          const tspans = titleLines
            .map((line, i) => `<tspan x="${padX}" dy="${i === 0 ? 0 : Math.round(titleSize * 1.14)}">${escapeXml(line)}</tspan>`)
            .join('');
          return `<g id="layer-headline">
            <text x="${padX}" y="${titleStartY}" fill="${escapeXml(textHex)}" font-family="Outfit, Noto Sans Devanagari, sans-serif" font-size="${titleSize}" font-weight="700">${tspans}</text>
          </g>`;
        }
        if (l.kind === 'subline') {
          const tspans = subLines
            .map((line, i) => `<tspan x="${padX}" dy="${i === 0 ? 0 : 42}">${escapeXml(line)}</tspan>`)
            .join('');
          return `<g id="layer-subline">
            <text x="${padX}" y="${subStartY}" fill="#CBD5E1" font-family="Plus Jakarta Sans, Noto Sans Devanagari, sans-serif" font-size="30" font-weight="500">${tspans}</text>
          </g>`;
        }
        return `<g id="layer-handle">
          <rect x="${padX}" y="${h - 96}" width="10" height="34" rx="3" fill="${escapeXml(accentHex)}" />
          <text x="${padX + 24}" y="${h - 70}" fill="#F1F5F9" font-family="JetBrains Mono, monospace" font-size="26" font-weight="600">${escapeXml(handleText)}</text>
        </g>`;
      })
      .join('\n');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${defs}${layerSvg}</svg>`;
  }, [importedSvg, svgFormat, layers, badgeText, headlineText, sublineText, handleText, bgStart, bgEnd, accentHex, textHex]);

  const sanitizedSvg = useMemo(
    () => DOMPurify.sanitize(generatedSvg, { USE_PROFILES: { svg: true } }),
    [generatedSvg]
  );

  const moveLayer = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= layers.length) return;
    setLayers((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleImportSvg = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_000_000) {
      onNotify('SVG file must be under 2 MB.', 'error');
      return;
    }
    const text = await file.text();
    const clean = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true } });
    if (!clean.includes('<svg')) {
      onNotify('Selected file does not contain valid SVG markup.', 'error');
      return;
    }
    setImportedSvg(clean);
    onNotify('Imported and sanitized SVG artwork.', 'success');
  };

  const handleExportSvg = () => {
    const blob = new Blob([sanitizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zedcom-thumbnail-${svgFormat === '16:9' ? '16x9' : '9x16'}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPng = () => {
    const w = svgFormat === '16:9' ? 1280 : 720;
    const h = svgFormat === '16:9' ? 720 : 1280;
    const svgBlob = new Blob([sanitizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) {
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = `zedcom-thumbnail-${svgFormat === '16:9' ? '16x9' : '9x16'}.png`;
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
          }
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Could not rasterize SVG to PNG.', 'error');
    };
    img.src = url;
  };

  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [liveDictating, setLiveDictating] = useState(false);
  const [transcribeLang, setTranscribeLang] = useState<ContentLanguage>(activeReel.language || 'hi-IN');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  const transcribeBlob = async (blob: Blob, mimeType: string) => {
    setTranscribing(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read audio file.'));
        reader.readAsDataURL(blob);
      });
      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: base64, mimeType, language: transcribeLang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Transcription failed (HTTP ${res.status}).`);
      }
      setTranscript((prev) => (prev ? `${prev}\n${data.transcript}` : data.transcript));
      onNotify('Audio transcribed with Gemini 3.5 Transcribe.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Transcription error.', 'error');
    } finally {
      setTranscribing(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) void transcribeBlob(blob, 'audio/webm');
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      onNotify('Microphone permission denied or unavailable.', 'error');
    }
  };

  const toggleBrowserDictation = () => {
    if (liveDictating) {
      speechRecRef.current?.stop();
      setLiveDictating(false);
      return;
    }
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRecCtor) {
      onNotify('Browser live dictation is not supported in this browser. Use audio recording or file upload.', 'error');
      return;
    }
    const rec = new SpeechRecCtor() as {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    rec.lang = transcribeLang === 'en-US' ? 'en-US' : 'hi-IN';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const additions: string[] = [];
      for (let i = 0; i < e.results.length; i += 1) {
        if (e.results[i].isFinal && e.results[i][0]?.transcript) {
          additions.push(e.results[i][0].transcript.trim());
        }
      }
      if (additions.length > 0) {
        setTranscript(additions.join(' '));
      }
    };
    rec.onerror = () => setLiveDictating(false);
    rec.onend = () => setLiveDictating(false);
    rec.start();
    speechRecRef.current = rec;
    setLiveDictating(true);
  };

  const handleApplyTranscript = () => {
    if (!transcript.trim()) return;
    onUpdateReel({
      ...activeReel,
      script: transcript.trim(),
      audioBase64: undefined,
    });
    onNotify('Applied transcript to the active reel script.', 'success');
  };

  const [scoring, setScoring] = useState(false);
  const [decisionAnswers, setDecisionAnswers] = useState<DecisionAnswers | null>(null);
  const [scoreError, setScoreError] = useState('');

  const [chatModel, setChatModel] = useState<'gemini-helium' | 'gemini-3.5-flash-lite'>('gemini-helium');
  const [chatRole, setChatRole] = useState<string>('director');
  const [groundingMode, setGroundingMode] = useState<'none' | 'search' | 'maps'>('none');
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Welcome to the Free AI Director room. Ask me for cinematic 3D movie ideas, sharper YouTube Shorts hooks, viral scripts, or real-world filming locations (enable Maps Grounding for place links).',
      model: 'gemini-helium',
      grounding: 'none',
    },
  ]);

  const handleScoreActiveReel = async () => {
    setScoring(true);
    setScoreError('');
    try {
      const res = await fetch('/api/ai/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeReel.title,
          hook: activeReel.hook,
          script: activeReel.script,
          tags: activeReel.tags,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Scoring failed (HTTP ${res.status}).`);
      }
      setDecisionAnswers(data.answers as DecisionAnswers);
      onNotify('Reel scored with Gemini Decision 2.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to score script.';
      setScoreError(msg);
      onNotify(msg, 'error');
    } finally {
      setScoring(false);
    }
  };

  const handleSendChat = async () => {
    const text = chatInput.trim();
    if (!text || chatSending) return;
    const nextUser: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text };
    const nextHistory = [...messages, nextUser];
    setMessages(nextHistory);
    setChatInput('');
    setChatSending(true);
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chatModel,
          role: chatRole,
          language: activeReel.language || 'hi-IN',
          useSearch: groundingMode === 'search',
          useMaps: groundingMode === 'maps',
          messages: nextHistory
            .filter((m) => m.id !== 'welcome')
            .map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Chat failed (HTTP ${res.status}).`);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: String(data.reply || ''),
          model: data.model,
          grounding: data.grounding,
          sources: Array.isArray(data.sources) ? data.sources : [],
          places: Array.isArray(data.places) ? data.places : [],
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat request failed.';
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: msg },
      ]);
      onNotify(msg, 'error');
    } finally {
      setChatSending(false);
    }
  };

  const TABS: Array<{ id: LabTab; label: string; icon: typeof Music }> = [
    { id: 'soundtrack', label: 'Free Music Studio', icon: Music },
    { id: 'layers', label: 'SVG Layer Studio', icon: Layers },
    { id: 'transcribe', label: 'Transcribe & Mic', icon: Mic },
    { id: 'director', label: 'Scorer & Director Chat', icon: Bot },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#11161F] p-2">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#E5484D] text-white'
                    : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        <span className="px-2.5 text-[11px] font-mono text-emerald-300">
          Zero-Cost Mode · Browser Engines + Free-Tier APIs
        </span>
      </div>

      {tab === 'soundtrack' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-7">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Royalty-Free Cinematic Soundtrack Composer
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Synthesizes stereo 44.1 kHz WAV music beds right inside your browser—100% free, unlimited renders, zero copyright claims, no API key needed.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {SOUNDTRACK_MOODS.map((m) => {
                const active = mood === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleMoodSelect(m.id)}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? 'border-[#E5484D] bg-[#E5484D]/10 text-white'
                        : 'border-white/8 bg-[#161D28] text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-xs font-semibold">{m.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{m.description}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 sm:grid-cols-3 pt-1">
              <label className="block">
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>Tempo (BPM)</span>
                  <span className="font-mono text-white">{bpm}</span>
                </div>
                <input
                  type="range"
                  min={64}
                  max={148}
                  value={bpm}
                  onChange={(e) => setBpm(Number(e.target.value))}
                  className="w-full accent-[#E5484D]"
                />
              </label>

              <label className="block">
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>Duration</span>
                  <span className="font-mono text-white">{durationSec}s</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full accent-[#E5484D]"
                />
              </label>

              <label className="block">
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>Energy</span>
                  <span className="font-mono text-white">{Math.round(intensity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={intensity}
                  onChange={(e) => setIntensity(Number(e.target.value))}
                  className="w-full accent-[#E5484D]"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={handleGenerateMusic}
              disabled={renderingMusic}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E5484D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors"
            >
              {renderingMusic ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music className="h-4 w-4" />}
              {renderingMusic ? 'Rendering Stereo WAV...' : 'Generate Free WAV Soundtrack'}
            </button>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-5">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-white">Preview &amp; Studio Sync</h3>
              {soundtrack ? (
                <>
                  <audio controls src={soundtrack.url} className="w-full" />
                  <div className="font-mono text-[11px] text-slate-400">
                    {SOUNDTRACK_MOODS.find((m) => m.id === soundtrack.mood)?.label} · {soundtrack.bpm} BPM · {soundtrack.durationSec}s stereo WAV
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        const label = `${SOUNDTRACK_MOODS.find((m) => m.id === soundtrack.mood)?.label || soundtrack.mood} (${soundtrack.bpm} BPM)`;
                        onAttachSoundtrack(soundtrack.url, label);
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#0A0D12] hover:bg-slate-200 transition-colors"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Attach to Active Reel
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWav}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#18202C] px-3 py-2 text-xs font-medium text-white hover:bg-[#222C3B] transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Save WAV
                    </button>
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-dashed border-white/12 bg-[#0D121A] p-8 text-center text-xs text-slate-400">
                  Pick a mood and click <strong className="text-white">Generate Free WAV Soundtrack</strong> to compose a custom background track for your movie.
                </div>
              )}
            </div>

            {activeSoundtrackLabel && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                Attached to Studio playback: <span className="font-semibold">{activeSoundtrackLabel}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'layers' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-white">
                Thumbnail &amp; Graphic Layer Preview
              </h2>
              <div className="flex items-center gap-1 rounded-lg bg-[#161D28] p-1">
                {(['16:9', '9:16'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setImportedSvg(null);
                      setSvgFormat(fmt);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-mono font-semibold ${
                      svgFormat === fmt ? 'bg-[#E5484D] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-center rounded-lg border border-white/8 bg-[#0A0D12] p-4">
              <div
                className={`overflow-hidden rounded-lg border border-white/10 shadow-2xl ${
                  svgFormat === '16:9' ? 'w-full aspect-video' : 'h-[420px] aspect-[9/16]'
                } [&_svg]:h-full [&_svg]:w-full`}
                dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportSvg}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#d53f44]"
              >
                <Download className="h-3.5 w-3.5" />
                Download SVG
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#0A0D12] hover:bg-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#18202C] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B]">
                <Upload className="h-3.5 w-3.5" />
                Import SVG
                <input
                  type="file"
                  accept=".svg,image/svg+xml"
                  className="hidden"
                  onChange={(e) => void handleImportSvg(e.target.files?.[0])}
                />
              </label>
              {importedSvg && (
                <button
                  type="button"
                  onClick={() => setImportedSvg(null)}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:text-white"
                >
                  Reset to Builder
                </button>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-5">
            <h3 className="text-sm font-semibold text-white">Editable Text &amp; Colors</h3>
            <div className="space-y-2.5">
              <input
                type="text"
                value={badgeText}
                onChange={(e) => {
                  setImportedSvg(null);
                  setBadgeText(e.target.value);
                }}
                placeholder="Badge label"
                className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
              />
              <input
                type="text"
                value={headlineText}
                onChange={(e) => {
                  setImportedSvg(null);
                  setHeadlineText(e.target.value);
                }}
                placeholder="Main headline"
                className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
              />
              <input
                type="text"
                value={sublineText}
                onChange={(e) => {
                  setImportedSvg(null);
                  setSublineText(e.target.value);
                }}
                placeholder="Subtitle text"
                className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
              />
              <input
                type="text"
                value={handleText}
                onChange={(e) => {
                  setImportedSvg(null);
                  setHandleText(e.target.value);
                }}
                placeholder="@channelhandle"
                className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-mono text-white focus:border-[#E5484D] focus:outline-none"
              />

              <div className="grid grid-cols-4 gap-2 pt-1 text-[10px] text-slate-400">
                <label className="flex flex-col gap-1">
                  Top Bg
                  <input type="color" value={bgStart} onChange={(e) => { setImportedSvg(null); setBgStart(e.target.value); }} className="h-8 w-full cursor-pointer rounded bg-transparent" />
                </label>
                <label className="flex flex-col gap-1">
                  End Bg
                  <input type="color" value={bgEnd} onChange={(e) => { setImportedSvg(null); setBgEnd(e.target.value); }} className="h-8 w-full cursor-pointer rounded bg-transparent" />
                </label>
                <label className="flex flex-col gap-1">
                  Accent
                  <input type="color" value={accentHex} onChange={(e) => { setImportedSvg(null); setAccentHex(e.target.value); }} className="h-8 w-full cursor-pointer rounded bg-transparent" />
                </label>
                <label className="flex flex-col gap-1">
                  Text
                  <input type="color" value={textHex} onChange={(e) => { setImportedSvg(null); setTextHex(e.target.value); }} className="h-8 w-full cursor-pointer rounded bg-transparent" />
                </label>
              </div>
            </div>

            <div className="border-t border-white/8 pt-3">
              <h4 className="mb-2 text-xs font-semibold text-white">Layer Order &amp; Visibility</h4>
              <div className="space-y-1.5">
                {layers.map((layer, idx) => (
                  <div
                    key={layer.id}
                    className="flex items-center justify-between rounded-md border border-white/8 bg-[#161D28] px-2.5 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setLayers((prev) =>
                          prev.map((l) => (l.id === layer.id ? { ...l, visible: !l.visible } : l))
                        )
                      }
                      className={`inline-flex items-center gap-2 ${layer.visible ? 'text-slate-100' : 'text-slate-500 line-through'}`}
                    >
                      {layer.visible ? <Eye className="h-3.5 w-3.5 text-emerald-400" /> : <EyeOff className="h-3.5 w-3.5" />}
                      {layer.label}
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move ${layer.label} up`}
                        disabled={idx === 0}
                        onClick={() => moveLayer(idx, -1)}
                        className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${layer.label} down`}
                        disabled={idx === layers.length - 1}
                        onClick={() => moveLayer(idx, 1)}
                        className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'transcribe' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-5">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Voice Dictation &amp; Audio Transcriber
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Use instant free browser dictation with zero API key, or record/upload audio files for free-tier <span className="font-mono">gemini-3.5-transcribe</span>.
              </p>
            </div>

            <label className="block">
              <span className="mb-1 block text-[11px] text-slate-400">Transcript Language</span>
              <select
                value={transcribeLang}
                onChange={(e) => setTranscribeLang(e.target.value as ContentLanguage)}
                className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
              >
                <option value="hi-IN">Hindi (Devanagari)</option>
                <option value="hinglish">Hinglish (Roman)</option>
                <option value="en-US">English</option>
              </select>
            </label>

            <div className="grid gap-2.5">
              <button
                type="button"
                onClick={toggleBrowserDictation}
                className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors ${
                  liveDictating
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#E5484D] text-white hover:bg-[#d53f44]'
                }`}
              >
                {liveDictating ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {liveDictating ? 'Stop Live Dictation (Free Browser)' : 'Start Free Live Dictation'}
              </button>

              <button
                type="button"
                onClick={() => void toggleRecording()}
                disabled={transcribing}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#18202C] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#222C3B] disabled:opacity-60"
              >
                {recording ? <Square className="h-3.5 w-3.5 text-red-400" /> : <FileAudio className="h-3.5 w-3.5" />}
                {recording ? 'Stop & Transcribe Recording' : 'Record Audio for Gemini Transcribe'}
              </button>

              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-[#0D121A] px-4 py-3 text-xs text-slate-300 hover:border-white/30">
                {transcribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {transcribing ? 'Transcribing audio...' : 'Upload WAV / MP3 / WebM / M4A'}
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void transcribeBlob(f, f.type || 'audio/wav');
                  }}
                />
              </label>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Transcript Output</h3>
              <button
                type="button"
                onClick={handleApplyTranscript}
                disabled={!transcript.trim()}
                className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0A0D12] hover:bg-slate-200 disabled:opacity-40"
              >
                Send to Active Reel Script
              </button>
            </div>
            <textarea
              rows={11}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Your live dictation or uploaded audio transcript will appear here..."
              className="w-full resize-y rounded-lg border border-white/10 bg-[#0D121A] px-3.5 py-3 text-sm leading-relaxed text-slate-100 focus:border-[#E5484D] focus:outline-none"
            />
          </div>
        </div>
      )}

      {tab === 'director' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-white/8 bg-[#11161F] p-5 lg:col-span-5">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-[#E5484D]" />
                Viral &amp; Policy Scorer
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Evaluates <strong className="text-slate-200">{activeReel.title}</strong> with zero-output-token calibrated probabilities (<span className="font-mono">gemini-decision-2</span>).
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleScoreActiveReel()}
              disabled={scoring}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E5484D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60"
            >
              {scoring ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {scoring ? 'Scoring Active Reel...' : 'Score Hook, Policy & Virality'}
            </button>

            {scoreError && (
              <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
                {scoreError}
              </div>
            )}

            {decisionAnswers && (
              <div className="space-y-3 pt-1">
                {decisionAnswers.policy_safe && (
                  <div className="rounded-lg border border-white/8 bg-[#161D28] p-3 flex justify-between text-xs">
                    <span className="text-slate-300">YouTube Policy Safe</span>
                    <span className="font-mono font-semibold text-emerald-300">
                      {Math.round(decisionAnswers.policy_safe.noul * 100)}%
                    </span>
                  </div>
                )}
                {decisionAnswers.strong_hook && (
                  <div className="rounded-lg border border-white/8 bg-[#161D28] p-3 flex justify-between text-xs">
                    <span className="text-slate-300">Strong 3-Second Hook</span>
                    <span className="font-mono font-semibold text-sky-300">
                      {Math.round(decisionAnswers.strong_hook.noul * 100)}%
                    </span>
                  </div>
                )}
                {decisionAnswers.best_format && (
                  <div className="rounded-lg border border-white/8 bg-[#161D28] p-3">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Best Movie Format</span>
                      <span className="font-mono font-semibold text-white">
                        {decisionAnswers.best_format.choice.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Confidence: {Math.round(decisionAnswers.best_format.confidence * 100)}%
                    </div>
                  </div>
                )}
                {decisionAnswers.viral_potential && (
                  <div className="rounded-lg border border-white/8 bg-[#161D28] p-3">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Viral Potential Score</span>
                      <span className="font-mono font-semibold text-amber-300">
                        {decisionAnswers.viral_potential.score.toFixed(2)} / 3.00
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Clustering confidence: {Math.round(decisionAnswers.viral_potential.confidence * 100)}%
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex h-[540px] flex-col rounded-xl border border-white/8 bg-[#11161F] lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Assistant persona"
                  value={chatRole}
                  onChange={(e) => setChatRole(e.target.value)}
                  className="rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-xs text-white focus:border-[#E5484D] focus:outline-none"
                >
                  {CHAT_ROLES.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
                <select
                  aria-label="Free-tier model"
                  value={chatModel}
                  onChange={(e) => setChatModel(e.target.value as 'gemini-helium' | 'gemini-3.5-flash-lite')}
                  className="rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1.5 text-xs font-mono text-white focus:border-[#E5484D] focus:outline-none"
                >
                  <option value="gemini-helium">gemini-helium</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                </select>
              </div>

              <div className="flex items-center gap-1 rounded-md bg-[#161D28] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setGroundingMode('none')}
                  className={`rounded px-2 py-1 ${groundingMode === 'none' ? 'bg-[#1C2432] text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() => setGroundingMode('search')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 ${groundingMode === 'search' ? 'bg-[#1C2432] text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  <Globe className="h-3 w-3" /> Search
                </button>
                <button
                  type="button"
                  onClick={() => setGroundingMode('maps')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 ${groundingMode === 'maps' ? 'bg-[#1C2432] text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  <MapPin className="h-3 w-3" /> Maps
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'ml-auto bg-[#E5484D] text-white'
                      : 'bg-[#161D28] text-slate-100 border border-white/8'
                  }`}
                >
                  <div>{m.text}</div>
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                      {m.sources.map((s) => {
                        const href = safeExternalUrl(s.url);
                        if (!href) return null;
                        return (
                          <a
                            key={href}
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#0D121A] px-2 py-0.5 text-[10px] text-sky-300 hover:text-sky-200"
                          >
                            <Globe className="h-2.5 w-2.5" />
                            {s.title || 'Source'}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        );
                      })}
                    </div>
                  )}
                  {m.places && m.places.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                      {m.places.map((p) => {
                        const href = safeExternalUrl(p.url);
                        if (!href) return null;
                        return (
                          <a
                            key={href}
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-200 hover:text-white"
                          >
                            <MapPin className="h-2.5 w-2.5" />
                            {p.name || 'Open in Google Maps'}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
              {chatSending && (
                <div className="inline-flex items-center gap-2 rounded-lg bg-[#161D28] px-3 py-2 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Thinking...
                </div>
              )}
            </div>

            <div className="flex gap-2 border-t border-white/8 p-3">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendChat();
                  }
                }}
                placeholder={
                  groundingMode === 'maps'
                    ? 'Ask for filming locations, studios, or creator cafes...'
                    : groundingMode === 'search'
                      ? 'Ask about live trends, news, or viral topics...'
                      : 'Ask the 3D director to improve scenes, hooks, or pacing...'
                }
                className="flex-1 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSendChat()}
                disabled={chatSending || !chatInput.trim()}
                aria-label="Send message"
                className="inline-flex items-center justify-center rounded-lg bg-[#E5484D] px-3.5 py-2 text-white hover:bg-[#d53f44] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
