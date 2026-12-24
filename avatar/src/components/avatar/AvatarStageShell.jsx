import { useEffect, useRef, useState } from 'react';
import { Cog } from 'lucide-react';
import { STAGE } from '../../config/defaults';
import { resolveChromeTone, resolveChromeToneSync, toneFromLuma } from '../../lib/chromeTone';
import {
  getHoloFieldStyle,
  getHoloImageUrl,
  isHoloFieldHidden,
  isHoloFieldPending,
} from '../../lib/holoField';
import { getDesktopApi, isDesktopMode } from '../../lib/desktopMode';
import { CLAUDE_CALL_HINT_MS, claudeCallHint } from '../../lib/claudeCallHint';
import { splitWindowScale } from '../../config/windowScale';
import { BarCommandMenu } from '../ui/BarCommandMenu';
import { WindowScaleMenu } from '../ui/WindowScaleMenu';
import { LiveDot } from './LiveDot';

export function AvatarStageShell({
  environmentSelection,
  commandMenuOpen,
  onCommandMenuChange,
  commandMenuRef,
  scaleMenuOpen,
  onScaleMenuChange,
  scaleMenuRef,
  windowScale,
  onWindowScaleChange,
  onOpenPanel,
  openPanel,
  panelSide = 'right',
  animationId,
  animationCatalog,
  onAnimationChange,
  emotionIds,
  onEmotion,
  voiceEnabled,
  onVoiceToggle,
  overlayMode,
  onOverlayModeToggle,
  walkMode,
  onWalkModeToggle,
  onCloseWindow,
  liveDotMode,
  liveDotLevelRef,
  barShown = true,
  children,
}) {
  const { barHeight } = STAGE;
  // The canvas grows with the window above ×1; the bar keeps its height.
  const stageScale = splitWindowScale(windowScale).stage;
  const canvasOverflowTop = STAGE.canvasOverflowTop * stageScale;
  const canvasOverflowSide = STAGE.canvasOverflowSide * stageScale;
  const desktopMode = isDesktopMode();
  const [callHint, setCallHint] = useState(null);

  // Double-click on the avatar toggles a Claude voice call in the main
  // process; only a failure needs words.
  useEffect(() => {
    const desktop = getDesktopApi();
    if (!desktop?.onClaudeCallResult) return undefined;
    let timer = null;
    const unsubscribe = desktop.onClaudeCallResult((result) => {
      const hint = claudeCallHint(result);
      if (!hint) return;
      setCallHint(hint);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setCallHint(null), CLAUDE_CALL_HINT_MS);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);
  // A custom-folder environment is read from disk only once selected, so its
  // image arrives a moment after the selection does. Rather than blank the
  // stage for that moment, hold the last background that was ready — glow
  // included, so the whole field changes at once instead of in two steps.
  const holoPending = isHoloFieldPending(environmentSelection);
  const lastReadyHoloStyle = useRef(null);
  const resolvedHoloStyle = getHoloFieldStyle(environmentSelection);
  if (!holoPending) lastReadyHoloStyle.current = resolvedHoloStyle;
  const holoStyle = holoPending ? (lastReadyHoloStyle.current ?? resolvedHoloStyle) : resolvedHoloStyle;

  // Tone is sampled from the image, which resolves after the selection for the
  // same reason — so the selection alone is not enough to know when to sample.
  const holoImageUrl = getHoloImageUrl(environmentSelection);
  const [chromeTone, setChromeTone] = useState(() => resolveChromeToneSync(environmentSelection));

  useEffect(() => {
    let cancelled = false;
    const desktopApi = getDesktopApi();
    const useDesktopSample = desktopMode && overlayMode && typeof desktopApi?.sampleDesktopLuma === 'function';

    async function applyEnvironmentTone() {
      const sync = resolveChromeToneSync(environmentSelection);
      if (!cancelled) setChromeTone(sync);
      const tone = await resolveChromeTone(environmentSelection);
      if (!cancelled) setChromeTone(tone);
    }

    async function applyDesktopTone() {
      try {
        const luma = await desktopApi.sampleDesktopLuma();
        if (cancelled || typeof luma !== 'number') return;
        setChromeTone((previous) => {
          const next = toneFromLuma(luma, previous);
          return next === previous ? previous : next;
        });
      } catch {
        // keep last tone
      }
    }

    if (!useDesktopSample) {
      // Hold the current tone while the image is still being read: there is
      // nothing to sample yet, and resolving now would flip the bar to its
      // default and back a moment later.
      if (!holoPending) void applyEnvironmentTone();
      return () => {
        cancelled = true;
      };
    }

    // Overlay: sample on demand only (no continuous screen capture).
    // CSS crossfades chrome vars (~0.85s) when tone flips.
    void applyDesktopTone();

    const unsubSettled = desktopApi.onPositionSettled?.(() => {
      void applyDesktopTone();
    });

    function onFocus() {
      void applyDesktopTone();
    }
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      unsubSettled?.();
      window.removeEventListener('focus', onFocus);
    };
  }, [environmentSelection, holoImageUrl, holoPending, desktopMode, overlayMode]);

  function toggleMenu(event) {
    event.stopPropagation();
    onCommandMenuChange(!commandMenuOpen);
  }

  return (
    <div
      className="avatar-stage-shell"
      data-chrome={chromeTone}
      style={{
        '--stage-bar-height': `${barHeight}px`,
        '--stage-canvas-overflow-top': `${canvasOverflowTop}px`,
        '--stage-canvas-overflow-side': `${canvasOverflowSide}px`,
      }}
    >
      <div
        className={`avatar-holo-field ${isHoloFieldHidden(environmentSelection) ? 'avatar-holo-field--none' : ''}`}
        style={holoStyle}
        aria-hidden="true"
      >
        <div className="avatar-holo-field__fade" />
        <div className="avatar-holo-field__theme" />
      </div>

      <div className="avatar-stage-canvas">{children}</div>

      {callHint && (
        <div className="avatar-call-hint" role="status">
          {callHint}
        </div>
      )}

      <div
        className={`avatar-glass-bar-wrap ${barShown ? '' : 'avatar-glass-bar-wrap--hidden'}`}
        ref={commandMenuRef}
        aria-hidden={barShown ? undefined : true}
      >
        <div className={`avatar-glass-bar ${desktopMode ? 'avatar-glass-bar--desktop' : ''}`}>
          {/* Two equal halves around the gear keep it in the exact centre. */}
          <div className="avatar-glass-bar__half">
            <div className="avatar-glass-bar__line" aria-hidden="true" />
            <WindowScaleMenu
              open={scaleMenuOpen}
              scale={windowScale}
              onOpenChange={onScaleMenuChange}
              onSelectScale={onWindowScaleChange}
              menuRef={scaleMenuRef}
            />
          </div>
          <button
            type="button"
            className={`avatar-glass-bar__gear ${commandMenuOpen ? 'avatar-glass-bar__gear--open' : ''}`}
            aria-label="Menu"
            aria-expanded={commandMenuOpen}
            onClick={toggleMenu}
          >
            <Cog size={14} strokeWidth={2.25} />
          </button>
          <div className="avatar-glass-bar__half">
            <LiveDot mode={liveDotMode} levelRef={liveDotLevelRef} />
            <div className="avatar-glass-bar__line" aria-hidden="true" />
          </div>
        </div>

        <BarCommandMenu
          open={commandMenuOpen}
          openPanel={openPanel}
          side={panelSide}
          animationId={animationId}
          animations={animationCatalog}
          emotionIds={emotionIds}
          onEmotion={onEmotion}
          voiceEnabled={voiceEnabled}
          onVoiceToggle={onVoiceToggle}
          overlayMode={overlayMode}
          walkMode={walkMode}
          onWalkModeToggle={onWalkModeToggle}
          onOpenPanel={onOpenPanel}
          onAnimationChange={onAnimationChange}
          onOverlayModeToggle={onOverlayModeToggle}
          onCloseWindow={onCloseWindow}
          onCloseMenu={() => onCommandMenuChange(false)}
        />
      </div>
    </div>
  );
}
