import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  ImagePlus,
  Mail,
  MonitorUp,
  Music,
  Pause,
  Play,
  Plus,
  Presentation,
  StopCircle,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  WAITING_MUSIC_PRESETS,
  type WaitingMusicPreset,
} from '../hooks/useLiveMediaRoom';

interface HostMusicControlBarProps {
  isPlayingMusic: boolean;
  musicTrackTitle: string | null;
  musicPresetId: WaitingMusicPreset['id'];
  musicVolume: number;
  autoPauseMusicOnJoin: boolean;
  onSelectPresetAndPlay: (presetId: WaitingMusicPreset['id']) => void;
  onStartCustomFile: (file: File) => void;
  onStopMusic: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleAutoPause: (enabled: boolean) => void;
}

export const HostMusicControlBar: React.FC<HostMusicControlBarProps> = ({
  isPlayingMusic,
  musicTrackTitle,
  musicPresetId,
  musicVolume,
  autoPauseMusicOnJoin,
  onSelectPresetAndPlay,
  onStartCustomFile,
  onStopMusic,
  onChangeVolume,
  onToggleAutoPause,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              isPlayingMusic
                ? 'bg-[#00d2ff]/20 text-[#00d2ff]'
                : 'bg-[#161c2c] text-[#f5c542]'
            }`}
          >
            <Music className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#f4f6fb] truncate">
              Host Waiting-Room Music
            </div>
            <div className="text-[11px] text-[#93a0ba] truncate">
              {isPlayingMusic && musicTrackTitle
                ? `Playing live to all participants · ${musicTrackTitle}`
                : 'Play ambient waiting music while guests join'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              isPlayingMusic ? onStopMusic() : onSelectPresetAndPlay(musicPresetId)
            }
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              isPlayingMusic
                ? 'bg-red-500/20 border border-red-500/50 text-red-200 hover:bg-red-500/30'
                : 'bg-[#00d2ff] text-[#050811] hover:opacity-90'
            }`}
          >
            {isPlayingMusic ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Stop Music</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Play Waiting Music</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[36px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload MP3 / Audio</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onStartCustomFile(file);
              e.target.value = '';
            }}
            className="hidden"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#21293e]">
        <div className="flex flex-wrap items-center gap-1.5">
          {WAITING_MUSIC_PRESETS.map((preset) => {
            const active = isPlayingMusic && musicTrackTitle === preset.title;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPresetAndPlay(preset.id)}
                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#00d2ff]/15 border-[#00d2ff] text-[#00d2ff]'
                    : musicPresetId === preset.id
                      ? 'bg-[#161c2c] border-[#f5c542]/50 text-[#f4f6fb]'
                      : 'bg-[#161c2c] border-[#21293e] text-[#93a0ba] hover:text-white'
                }`}
              >
                {preset.title}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#c7d0e2]">
          <label className="inline-flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-[#00d2ff]" />
            <input
              type="range"
              min={5}
              max={85}
              value={Math.round(musicVolume * 100)}
              onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
              aria-label="Waiting room music volume"
              className="w-20 accent-[#00d2ff] cursor-pointer"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoPauseMusicOnJoin}
              onChange={(e) => onToggleAutoPause(e.target.checked)}
              className="accent-emerald-400 w-3.5 h-3.5 cursor-pointer"
            />
            <span>Pause when guest joins</span>
          </label>
        </div>
      </div>
    </div>
  );
};

interface PresentationSlide {
  id: string;
  title: string;
  sourceLabel: string;
  bullets: string[];
  imageUrl?: string;
}

const DEFAULT_PRESENTATION_SLIDES: PresentationSlide[] = [
  {
    id: 'slide_welcome',
    title: 'Welcome & Training Agenda',
    sourceLabel: 'PowerPoint Deck',
    bullets: [
      'Session overview & goals for today',
      'Live demonstration & Outlook review',
      'Open Q&A with room participants',
    ],
  },
  {
    id: 'slide_outlook',
    title: 'Outlook Schedule & Action Items',
    sourceLabel: 'Outlook Brief',
    bullets: [
      'Confirm meeting deliverables & follow-ups',
      'Assign action owners before closing',
      'Share recording link after the session',
    ],
  },
];

export interface SlideStreamStatus {
  active: boolean;
  title: string;
  sourceLabel: string;
  index: number;
  total: number;
}

interface PresentationStudioModalProps {
  isOpen: boolean;
  isScreenSharing: boolean;
  onClose: () => void;
  onStartNativeScreenShare: () => Promise<void>;
  onStartCanvasPresentation: (canvas: HTMLCanvasElement) => Promise<boolean>;
  onStopPresentation: () => Promise<void>;
  onNotify: (msg: string) => void;
  deckControlRef?: React.MutableRefObject<{ prev: () => void; next: () => void } | null>;
  onSlideStreamStateChange?: (status: SlideStreamStatus | null) => void;
}

export const PresentationStudioModal: React.FC<PresentationStudioModalProps> = ({
  isOpen,
  isScreenSharing,
  onClose,
  onStartNativeScreenShare,
  onStartCanvasPresentation,
  onStopPresentation,
  onNotify,
  deckControlRef,
  onSlideStreamStateChange,
}) => {
  const nativeSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);

  const [mode, setMode] = useState<'window' | 'slides'>(
    nativeSupported ? 'window' : 'slides'
  );
  const [slides, setSlides] = useState<PresentationSlide[]>(DEFAULT_PRESENTATION_SLIDES);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [newTitle, setNewTitle] = useState('');
  const [newSource, setNewSource] = useState<'PowerPoint Deck' | 'Outlook Brief'>(
    'PowerPoint Deck'
  );
  const [newBullets, setNewBullets] = useState('');
  const [outlookPasteText, setOutlookPasteText] = useState('');
  const [isStreamingSlides, setIsStreamingSlides] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const slideImageInputRef = useRef<HTMLInputElement | null>(null);
  const loadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const createdObjectUrlsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      for (const url of createdObjectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      createdObjectUrlsRef.current.clear();
      loadedImagesRef.current.clear();
    };
  }, []);

  const safeIdx = Math.min(activeSlideIdx, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIdx] || null;

  useEffect(() => {
    if (!isScreenSharing) {
      setIsStreamingSlides(false);
    }
  }, [isScreenSharing]);

  useEffect(() => {
    if (!deckControlRef) return;
    deckControlRef.current = {
      prev: () => setActiveSlideIdx((i) => Math.max(0, i - 1)),
      next: () => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1)),
    };
    return () => {
      deckControlRef.current = null;
    };
  }, [deckControlRef, slides.length]);

  useEffect(() => {
    if (!onSlideStreamStateChange) return;
    if (isStreamingSlides && isScreenSharing && currentSlide) {
      onSlideStreamStateChange({
        active: true,
        title: currentSlide.title,
        sourceLabel: currentSlide.sourceLabel,
        index: safeIdx,
        total: slides.length,
      });
    } else {
      onSlideStreamStateChange(null);
    }
  }, [
    onSlideStreamStateChange,
    isStreamingSlides,
    isScreenSharing,
    currentSlide,
    safeIdx,
    slides.length,
  ]);

  const paintSlideToCanvas = (canvas: HTMLCanvasElement, slide: PresentationSlide, idx: number, total: number) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#091122');
    grad.addColorStop(1, '#050811');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (slide.imageUrl) {
      const cached = loadedImagesRef.current.get(slide.imageUrl);
      if (cached && cached.complete && cached.naturalWidth > 0) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        const scale = Math.min(w / cached.naturalWidth, h / cached.naturalHeight);
        const dw = cached.naturalWidth * scale;
        const dh = cached.naturalHeight * scale;
        ctx.drawImage(cached, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
    } else {
      ctx.fillStyle = slide.sourceLabel === 'Outlook Brief' ? '#00d2ff' : '#f5c542';
      ctx.fillRect(56, 54, 160, 6);

      ctx.fillStyle = slide.sourceLabel === 'Outlook Brief' ? '#00d2ff' : '#f5c542';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(slide.sourceLabel.toUpperCase(), 56, 76);

      ctx.fillStyle = '#f4f6fb';
      ctx.font = '800 50px system-ui, sans-serif';
      ctx.fillText(slide.title.slice(0, 46), 56, 122);

      ctx.strokeStyle = '#21293e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(56, 200);
      ctx.lineTo(w - 56, 200);
      ctx.stroke();

      let y = 248;
      ctx.font = '500 32px system-ui, sans-serif';
      for (const bullet of slide.bullets.slice(0, 6)) {
        ctx.fillStyle = slide.sourceLabel === 'Outlook Brief' ? '#00d2ff' : '#f5c542';
        ctx.fillText('•', 58, y);
        ctx.fillStyle = '#e6ebf5';
        ctx.fillText(bullet.slice(0, 64), 92, y);
        y += 72;
      }
    }

    ctx.fillStyle = 'rgba(5, 8, 17, 0.78)';
    ctx.fillRect(0, h - 52, w, 52);
    ctx.fillStyle = '#93a0ba';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `Vibelife Presentation · ${slide.title.slice(0, 44)}`,
      32,
      h - 26
    );
    ctx.textAlign = 'right';
    ctx.fillText(`Slide ${idx + 1} of ${total}`, w - 32, h - 26);
  };

  // Draw active slide onto persistent capture canvas & modal preview canvas
  useEffect(() => {
    if (!currentSlide) return;

    const renderBoth = () => {
      if (canvasRef.current) {
        paintSlideToCanvas(canvasRef.current, currentSlide, safeIdx, slides.length);
      }
      if (isOpen && mode === 'slides' && previewCanvasRef.current) {
        paintSlideToCanvas(previewCanvasRef.current, currentSlide, safeIdx, slides.length);
      }
    };

    if (currentSlide.imageUrl && !loadedImagesRef.current.has(currentSlide.imageUrl)) {
      const targetUrl = currentSlide.imageUrl;
      const img = new Image();
      img.onload = () => {
        if (!isMountedRef.current) return;
        loadedImagesRef.current.set(targetUrl, img);
        renderBoth();
      };
      img.src = targetUrl;
    }

    renderBoth();

    if (!isStreamingSlides || !isScreenSharing) return;
    const heartbeat = window.setInterval(renderBoth, 1000);
    return () => window.clearInterval(heartbeat);
  }, [currentSlide, safeIdx, slides.length, isOpen, mode, isStreamingSlides, isScreenSharing]);

  const handleUploadSlideImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const newSlides: PresentationSlide[] = files.slice(0, 25).map((file, idx) => {
      const objectUrl = URL.createObjectURL(file);
      createdObjectUrlsRef.current.add(objectUrl);
      return {
        id: `img_slide_${Date.now()}_${idx}`,
        title: file.name.replace(/\.[^/.]+$/, '').slice(0, 50) || `Slide ${slides.length + idx + 1}`,
        sourceLabel: 'PowerPoint Slide',
        bullets: [],
        imageUrl: objectUrl,
      };
    });
    const nextIdx = slides.length;
    setSlides((prev) => [...prev, ...newSlides]);
    setActiveSlideIdx(nextIdx);
    onNotify(`Added ${newSlides.length} slide image(s) to deck.`);
    e.target.value = '';
  };

  const handleImportOutlookPaste = () => {
    const raw = outlookPasteText.trim();
    if (!raw) return;
    const lines = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const subjectLine = lines.find((l) => /^subject\s*:/i.test(l));
    const title = subjectLine
      ? subjectLine.replace(/^subject\s*:\s*/i, '').trim().slice(0, 60)
      : lines[0].slice(0, 60);
    const bodyLines = lines
      .filter((l) => l !== subjectLine && (lines.length === 1 || l !== lines[0] || Boolean(subjectLine)))
      .filter((l) => !/^(from|to|cc|sent|date)\s*:/i.test(l))
      .slice(0, 6);

    const created: PresentationSlide = {
      id: `outlook_slide_${Date.now()}`,
      title: title || 'Outlook Meeting Brief',
      sourceLabel: 'Outlook Brief',
      bullets: bodyLines.length > 0 ? bodyLines : ['Shared live from Microsoft Outlook'],
    };
    const nextIdx = slides.length;
    setSlides((prev) => [...prev, created]);
    setActiveSlideIdx(nextIdx);
    setOutlookPasteText('');
    onNotify('Outlook email / invite converted into a presentation slide.');
  };

  const handleAddTextSlide = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const bullets = newBullets
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 6);
    const created: PresentationSlide = {
      id: `txt_slide_${Date.now()}`,
      title: newTitle.trim(),
      sourceLabel: newSource,
      bullets: bullets.length > 0 ? bullets : ['Key point ready for discussion'],
    };
    const nextIdx = slides.length;
    setSlides((prev) => [...prev, created]);
    setActiveSlideIdx(nextIdx);
    setNewTitle('');
    setNewBullets('');
    onNotify('Slide added to your live deck.');
  };

  return (
    <>
      {/* Persistent off-screen capture canvas so canvas.captureStream(10) keeps running when modal closes */}
      <canvas
        ref={canvasRef}
        width={1280}
        height={720}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
      />

      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={onClose}
        >
          <div
            className="w-full max-w-3xl bg-[#101420] border border-[#21293e] rounded-2xl p-5 sm:p-6 my-auto space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#21293e] pb-3.5">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5">
                  <Presentation className="w-4 h-4" />
                  <span>Participant Screen Share &amp; Presentation Studio</span>
                </div>
                <h2 className="font-display font-bold text-lg text-[#f4f6fb]">
                  Present PowerPoint, Outlook, or Slides Live
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Presentation Studio"
                className="min-w-[38px] min-h-[38px] rounded-xl bg-[#161c2c] border border-[#21293e] text-[#93a0ba] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="inline-flex bg-[#161c2c] border border-[#21293e] rounded-xl p-1 gap-1">
              <button
                type="button"
                onClick={() => setMode('window')}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  mode === 'window'
                    ? 'bg-[#00d2ff] text-[#050811]'
                    : 'text-[#93a0ba] hover:text-white'
                }`}
              >
                <MonitorUp className="w-3.5 h-3.5" />
                <span>PowerPoint / Outlook Window</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('slides')}
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  mode === 'slides'
                    ? 'bg-[#f5c542] text-[#050811]'
                    : 'text-[#93a0ba] hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>In-App Slide &amp; Email Presenter</span>
              </button>
            </div>

            {mode === 'window' ? (
              <div className="space-y-4">
                <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-4 space-y-2.5 text-xs text-[#c7d0e2] leading-relaxed">
                  <p className="font-semibold text-[#f4f6fb]">
                    Share Microsoft PowerPoint or Microsoft Outlook from your screen:
                  </p>
                  <ol className="list-decimal list-inside space-y-1">
                    <li>Open your PowerPoint presentation or Outlook inbox/calendar on your device.</li>
                    <li>Click <strong>Share PowerPoint / Outlook Window</strong> below and select the <strong>Window</strong> or <strong>Entire Screen</strong>.</li>
                    <li>Text detail sharpening &amp; tab audio automatically relay to every participant in the room.</li>
                  </ol>
                  {!nativeSupported && (
                    <p className="text-amber-300 pt-1">
                      This mobile browser blocks OS screen capture. Switch to the <strong>In-App Slide &amp; Email Presenter</strong> tab above to upload PowerPoint slide images or paste Outlook emails directly!
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {nativeSupported && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (isScreenSharing) {
                          await onStopPresentation();
                        } else {
                          await onStartNativeScreenShare();
                          onClose();
                        }
                      }}
                      className={`min-h-[44px] px-5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                        isScreenSharing
                          ? 'bg-red-500 text-white'
                          : 'bg-[#00d2ff] text-[#050811] hover:opacity-90'
                      }`}
                    >
                      <MonitorUp className="w-4 h-4" />
                      <span>
                        {isScreenSharing
                          ? 'Stop Screen Share'
                          : 'Share PowerPoint / Outlook Window'}
                      </span>
                    </button>
                  )}

                  <a
                    href="https://www.office.com/launch/powerpoint"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5"
                  >
                    <Presentation className="w-4 h-4" />
                    <span>Open PowerPoint Web</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <a
                    href="https://outlook.office.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5"
                  >
                    <Mail className="w-4 h-4" />
                    <span>Open Outlook Web</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-[#050811] border border-[#21293e] rounded-xl overflow-hidden">
                  <canvas
                    ref={previewCanvasRef}
                    width={1280}
                    height={720}
                    className="w-full aspect-video block bg-black"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeIdx <= 0}
                      onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                      className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-semibold text-[#f4f6fb] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Prev</span>
                    </button>
                    <span className="text-xs font-mono-tabular text-[#c7d0e2] px-1">
                      {slides.length > 0 ? `${safeIdx + 1} / ${slides.length}` : '0 / 0'}
                    </span>
                    <button
                      type="button"
                      disabled={safeIdx >= slides.length - 1}
                      onClick={() =>
                        setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-xs font-semibold text-[#f4f6fb] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    {slides.length > 1 && currentSlide && (
                      <button
                        type="button"
                        onClick={() => {
                          if (currentSlide.imageUrl && createdObjectUrlsRef.current.has(currentSlide.imageUrl)) {
                            URL.revokeObjectURL(currentSlide.imageUrl);
                            createdObjectUrlsRef.current.delete(currentSlide.imageUrl);
                            loadedImagesRef.current.delete(currentSlide.imageUrl);
                          }
                          setSlides((prev) => prev.filter((s) => s.id !== currentSlide.id));
                          setActiveSlideIdx((i) => Math.max(0, i - 1));
                        }}
                        aria-label="Delete current slide"
                        className="min-h-[38px] px-2.5 rounded-xl bg-[#161c2c] border border-[#21293e] text-red-300 hover:bg-red-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => slideImageInputRef.current?.click()}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Upload PowerPoint Slide Images</span>
                    </button>
                    <input
                      ref={slideImageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleUploadSlideImages}
                      className="hidden"
                    />

                    <button
                      type="button"
                      onClick={async () => {
                        if (isScreenSharing && isStreamingSlides) {
                          await onStopPresentation();
                          setIsStreamingSlides(false);
                        } else if (canvasRef.current) {
                          const ok = await onStartCanvasPresentation(canvasRef.current);
                          if (ok) {
                            setIsStreamingSlides(true);
                            onNotify('Presenting live slide deck to the room. You can close this dialog and flip slides inline.');
                          }
                        }
                      }}
                      className={`min-h-[38px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                        isScreenSharing && isStreamingSlides
                          ? 'bg-red-500 text-white'
                          : 'bg-[#f5c542] text-[#050811] hover:opacity-90'
                      }`}
                    >
                      {isScreenSharing && isStreamingSlides ? (
                        <>
                          <StopCircle className="w-4 h-4" />
                          <span>Stop Presenting</span>
                        </>
                      ) : (
                        <>
                          <Presentation className="w-4 h-4" />
                          <span>Broadcast Slides Live</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Quick Outlook Email / Calendar Invite Paste */}
                <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5" />
                      <span>Quick Import from Outlook Email or Calendar Invite</span>
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={outlookPasteText}
                    onChange={(e) => setOutlookPasteText(e.target.value)}
                    maxLength={800}
                    placeholder="Paste copied Outlook email or meeting invite (Subject: ... + agenda lines) to create an instant brief slide..."
                    className="w-full bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl p-2.5 text-xs text-[#f4f6fb] resize-none outline-none"
                  />
                  <button
                    type="button"
                    disabled={!outlookPasteText.trim()}
                    onClick={handleImportOutlookPaste}
                    className="min-h-[34px] px-3.5 rounded-xl bg-[#00d2ff]/15 border border-[#00d2ff]/45 text-[#00d2ff] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Convert Outlook Paste to Slide</span>
                  </button>
                </div>

                {/* Add Custom PowerPoint / Outlook Slide Card */}
                <form
                  onSubmit={handleAddTextSlide}
                  className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f4f6fb]">
                      Add Custom Slide or Outlook Note
                    </span>
                    <select
                      value={newSource}
                      onChange={(e) =>
                        setNewSource(
                          e.target.value === 'Outlook Brief'
                            ? 'Outlook Brief'
                            : 'PowerPoint Deck'
                        )
                      }
                      className="min-h-[32px] bg-[#101420] border border-[#21293e] rounded-lg px-2.5 text-xs text-[#f4f6fb] outline-none"
                    >
                      <option value="PowerPoint Deck">PowerPoint Deck</option>
                      <option value="Outlook Brief">Outlook Brief</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    maxLength={60}
                    placeholder="Slide title or Outlook email subject..."
                    className="w-full min-h-[38px] bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] outline-none"
                  />
                  <textarea
                    rows={2}
                    value={newBullets}
                    onChange={(e) => setNewBullets(e.target.value)}
                    maxLength={400}
                    placeholder="Enter key bullet points or Outlook message lines (one per line)..."
                    className="w-full bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl p-2.5 text-xs text-[#f4f6fb] resize-none outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!newTitle.trim()}
                    className="min-h-[36px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Slide to Deck</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
