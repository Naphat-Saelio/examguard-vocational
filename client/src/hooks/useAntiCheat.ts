import { useCallback, useEffect, useRef, useState } from 'react';
import type { ViolationEventType } from '../../../shared/types.ts';

interface UseAntiCheatOptions {
  enabled: boolean;
  onViolation: (eventType: ViolationEventType, detail: string) => void;
}

export function detectMobileSplitScreen(): boolean {
  if (typeof window === 'undefined') return false;
  const isMobileLike =
    window.matchMedia('(pointer: coarse)').matches ||
    Math.min(window.screen.width, window.screen.height) <= 640;
  if (!isMobileLike) return false;

  const availW = Math.max(1, window.screen.availWidth || window.screen.width);
  const availH = Math.max(1, window.screen.availHeight || window.screen.height);
  const wRatio = window.innerWidth / availW;
  const hRatio = window.innerHeight / availH;

  // On mobile phones, browser takes full width (~1.0) and >65% height unless in Split-Screen or Floating AI window
  return wRatio < 0.85 || hRatio < 0.60;
}

export function useAntiCheat({ enabled, onViolation }: UseAntiCheatOptions) {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isMasked, setIsMasked] = useState<boolean>(false);
  const [lastWarning, setLastWarning] = useState<string | null>(null);
  const [fullscreenSupported, setFullscreenSupported] = useState<boolean>(true);

  const lastTriggerRef = useRef<number>(0);
  const graceUntilRef = useRef<number>(0);
  const baselineSizeRef = useRef<{ w: number; h: number } | null>(null);

  const triggerViolation = useCallback(
    (type: ViolationEventType, detail: string, maskScreen = true) => {
      const now = Date.now();
      if (now < graceUntilRef.current) return;
      // Cooldown prevents 1 user action (e.g. Alt+Tab or app switch firing both blur and visibilitychange) from counting twice
      if (now - lastTriggerRef.current < 1500 && type !== 'fullscreen_exit') return;
      lastTriggerRef.current = now;
      if (maskScreen) setIsMasked(true);
      setLastWarning(detail);
      onViolation(type, detail);
    },
    [onViolation]
  );

  const enterFullscreen = useCallback(async () => {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitFullscreenEnabled?: boolean;
    };
    const fsEnabled = document.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
    const fn = el.requestFullscreen?.bind(el) ?? el.webkitRequestFullscreen?.bind(el);

    baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    setIsMasked(false);

    if (!fsEnabled || !fn) {
      setFullscreenSupported(false);
      setIsFullscreen(true);
      return;
    }

    graceUntilRef.current = Date.now() + 1400;
    try {
      await Promise.race([
        Promise.resolve(fn()),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 700);
        }),
      ]);
      const entered = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setFullscreenSupported(entered);
      setIsFullscreen(true);
      baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    } catch {
      // Mobile browsers (e.g. iOS Safari) or embedded webviews disallow programmatic fullscreen
      setFullscreenSupported(false);
      setIsFullscreen(true);
      baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
    }
  }, []);

  const resumeExamView = useCallback(async () => {
    await enterFullscreen();
    setIsMasked(false);
  }, [enterFullscreen]);

  // Keep screen awake on mobile while exam is active
  useEffect(() => {
    if (!enabled) return;
    let wakeLockSentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock?.request) {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockSentinel = sentinel;
        })
        .catch(() => {});
    }
    return () => {
      wakeLockSentinel?.release().catch(() => {});
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    baselineSizeRef.current = { w: window.innerWidth, h: window.innerHeight };

    const handleFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(active);
      if (!active && fullscreenSupported) {
        triggerViolation('fullscreen_exit', 'ออกจากโหมดเต็มจอระหว่างทำข้อสอบ', true);
      } else if (active) {
        setIsMasked(false);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        triggerViolation('tab_switch', 'สลับแท็บหรือพับหน้าต่างเบราว์เซอร์/แอปพลิเคชัน', true);
      }
    };

    const handleBlur = () => {
      triggerViolation('window_blur', 'หน้าต่างสอบสูญเสียโฟกัส (อาจสลับไปหน้าต่างอื่นหรือเปิดเว็บ/แอป AI)', true);
    };

    const handlePageHide = () => {
      triggerViolation('tab_switch', 'สลับออกจากหน้าเว็บสอบ', true);
    };

    const handleResize = () => {
      if (detectMobileSplitScreen()) {
        triggerViolation(
          'split_screen_resize',
          'ตรวจพบการแบ่งครึ่งหน้าจอมือถือหรือหน้าต่างลอย (Split-Screen / Floating AI Window)',
          true
        );
        return;
      }
      const base = baselineSizeRef.current;
      if (!base) return;
      const wRatio = window.innerWidth / Math.max(1, base.w);
      const hRatio = window.innerHeight / Math.max(1, base.h);
      if (wRatio < 0.78 || hRatio < 0.72) {
        triggerViolation(
          'split_screen_resize',
          'ตรวจพบการย่อขนาดหน้าจอหรือแบ่งครึ่งหน้าจอ (Split-Screen / Floating Window)',
          true
        );
      }
    };

    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) {
        sel.removeAllRanges();
        triggerViolation('copy_attempt', 'พยายามลากคลุมหรือกดค้างเลือกข้อความเพื่อคัดลอก/ค้นหา AI', false);
      }
    };

    const blockClipboard = (e: Event) => {
      e.preventDefault();
      triggerViolation('copy_attempt', 'พยายามคัดลอก ตัด หรือวางข้อความในหน้าข้อสอบ', false);
    };

    const blockContext = (e: Event) => {
      e.preventDefault();
      triggerViolation('context_menu', 'พยายามเปิดเมนูคลิกขวา/กดค้างเพื่อคัดลอกหรือเรียกผู้ช่วย AI', false);
    };

    const blockPassive = (e: Event) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      const isDevTools =
        key === 'f12' ||
        (mod && e.shiftKey && ['i', 'j', 'c', 'k', 's', '.'].includes(key)) ||
        (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(key));

      const isForbiddenShortcut =
        isDevTools ||
        key === 'printscreen' ||
        (mod && ['c', 'v', 'x', 'a', 's', 'p', 'u', 'f'].includes(key)) ||
        (e.altKey && ['arrowleft', 'arrowright', ' '].includes(key));

      if (isForbiddenShortcut) {
        e.preventDefault();
        e.stopPropagation();
        triggerViolation(
          isDevTools ? 'devtools_suspected' : 'shortcut_blocked',
          `กดคีย์ลัดต้องห้าม (${e.key})`,
          isDevTools
        );
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('selectionchange', handleSelectionChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);

    document.addEventListener('copy', blockClipboard);
    document.addEventListener('cut', blockClipboard);
    document.addEventListener('paste', blockClipboard);
    document.addEventListener('contextmenu', blockContext);
    document.addEventListener('selectstart', blockPassive);
    document.addEventListener('dragstart', blockPassive);
    window.addEventListener('beforeprint', blockPassive);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('selectionchange', handleSelectionChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);

      document.removeEventListener('copy', blockClipboard);
      document.removeEventListener('cut', blockClipboard);
      document.removeEventListener('paste', blockClipboard);
      document.removeEventListener('contextmenu', blockContext);
      document.removeEventListener('selectstart', blockPassive);
      document.removeEventListener('dragstart', blockPassive);
      window.removeEventListener('beforeprint', blockPassive);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [enabled, fullscreenSupported, triggerViolation]);

  return {
    isFullscreen,
    fullscreenSupported,
    isMasked,
    lastWarning,
    setLastWarning,
    enterFullscreen,
    resumeExamView,
  };
}
