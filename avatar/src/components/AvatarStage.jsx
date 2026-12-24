import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  animationCatalog as bundledAnimations,
  defaultAnimationId,
  resolveAnimationId,
} from '../config/animations';
import { getAudioSourceOptions, getDefaultAudioSourceId } from '../config/audioSources';
import {
  defaultLipSyncMouthStrength,
  defaultLipSyncSensitivity,
} from '../config/lipSyncSensitivity';
import {
  customEnvironments,
  defaultColor,
  environments,
  setLibraryCustomEnvironments,
} from '../config/environments';
import {
  avatars as bundledAvatars,
  defaultAvatarId,
  defaultSkinId,
  resolveAvatarPath,
} from '../config/avatars';
import { createDefaultAvatarVoice } from '../config/avatarVoice';
import { createDefaultAgentBus } from '../config/agentBus';
import { NEUTRAL_EXPRESSION } from '../config/expressions';
import { defaultAvatar, defaultCamera, defaultLight, STAGE } from '../config/defaults';
import { defaultWindowScale, normalizeWindowScale, splitWindowScale } from '../config/windowScale';
import {
  createDefaultDirectories,
  createDefaultDirectorySource,
  createDefaultUserSettings,
  snapshotUserSettings,
} from '../config/userSettings';
import { useAudioSource } from '../hooks/useAudioSource';
import { useVoicePhrases } from '../hooks/useVoicePhrases';
import { useAgentBus } from '../hooks/useAgentBus';
import { useAvatarRotation } from '../hooks/useAvatarRotation';
import { useStageCommands } from '../hooks/useStageCommands';
import { getDesktopApi, getLibraryApi, isDesktopMode } from '../lib/desktopMode';
import { panelSideOf } from '../lib/panelSide';
import { isPlayableOnce } from '../lib/stageCommands';
import {
  loadEnvironmentSource,
  loadLibraryAnimations,
  loadLibraryAvatars,
  loadLibraryEnvironments,
  loadLibraryVoice,
  revokeAnimationBlobUrls,
  revokeAvatarBlobUrls,
  revokeEnvironmentBlobUrls,
} from '../lib/userLibrary';
import { loadUserSettings, resetUserSettings, saveUserSettings } from '../lib/userSettingsStore';
import { revokeThumbnailUrls } from '../lib/thumbnails';
import { revokeEnvironmentThumbnailUrls } from '../lib/environmentThumbnails';
import { phraseGroup } from '../lib/voicePhrases';
import { resolveLiveDotMode } from '../lib/liveDot';
import { VrmAvatar } from './avatar/VrmAvatar';
import { AvatarStageShell } from './avatar/AvatarStageShell';
import { useWindowDrag } from '../hooks/useWindowDrag';
import { useClickThrough } from '../hooks/useClickThrough';
import { useBarAutoHide } from '../hooks/useBarAutoHide';
import { useWalkMode } from '../hooks/useWalkMode';
import { isHoloFieldHidden } from '../lib/holoField';
import { CameraController } from './ui/CameraController';
import { GlassDrawer } from './ui/GlassDrawer';
import { Divider } from './ui/PanelPrimitives';
import { PalettePanel } from './panels/PalettePanel';
import { VoicePanel } from './panels/VoicePanel';
import { CameraPanel } from './panels/CameraPanel';
import { DesktopPanel } from './panels/DesktopPanel';
import { AgentBusPanel } from './panels/AgentBusPanel';
import { DirectoriesPanel } from './panels/DirectoriesPanel';
import { VroidHubPanel } from './panels/VroidHubPanel';
// Motion Deck (#24). Held here only because it is persisted with the rest of
// the settings; everything else about it is in src/motion-deck/.
import { MotionDeckPanel } from '../motion-deck/MotionDeckPanel';
import { createEmptyDeck } from '../motion-deck/motionDeck';
import { useMotionDeck } from '../motion-deck/useMotionDeck';

const desktopMode = isDesktopMode();
const SAVE_DEBOUNCE_MS = 400;

export function AvatarStage() {
  const [settingsReady, setSettingsReady] = useState(false);
  const [animationId, setAnimationId] = useState(defaultAnimationId);
  const [animationRequest, setAnimationRequest] = useState(0);
  // A one-shot on top of the selection above. Never persisted: `animationId` is
  // what config.yaml stores, and a gesture must not overwrite it.
  const [motionOverlay, setMotionOverlay] = useState(null);
  // The last requested emotion, and whether it is still on the face. The request
  // is kept after it ends: its token is what tells the next one apart.
  const [faceEmotion, setFaceEmotion] = useState(null);
  const [endedEmotion, setEndedEmotion] = useState(0);
  // What the loaded model can show; null until the first one has loaded.
  const [avatarEmotions, setAvatarEmotions] = useState(null);
  const [camera, setCamera] = useState({ ...defaultCamera });
  const [light, setLight] = useState({ ...defaultLight });
  const [avatar, setAvatar] = useState({ ...defaultAvatar });
  const [avatarReady, setAvatarReady] = useState(false);
  const [overlayMode, setOverlayMode] = useState(true);
  const [walkMode, setWalkMode] = useState(false);
  const hoverAreaRef = useRef(null);
  // Desktop: the glass bar stays hidden until a click on the avatar calls it.
  const [barShown, setBarShown] = useState(!desktopMode);
  const menusOpenRef = useRef(false);
  /** Whether a menu or panel was open when the current press began. */
  const pressHadMenusRef = useRef(false);
  useEffect(() => {
    // Capture phase: runs before the outside-click handler closes the menu.
    function onPressStart() {
      pressHadMenusRef.current = menusOpenRef.current;
    }
    window.addEventListener('pointerdown', onPressStart, true);
    return () => window.removeEventListener('pointerdown', onPressStart, true);
  }, []);
  useWindowDrag(hoverAreaRef, {
    onSingleClick: () => {
      // A click that closed a menu or panel does nothing more.
      if (pressHadMenusRef.current || menusOpenRef.current) return;
      setBarShown((shown) => !shown);
    },
  });
  const [openAccordion, setOpenAccordion] = useState('avatars');
  const [openPanel, setOpenPanel] = useState(null);
  const [commandMenuOpen, setCommandMenuOpen] = useState(false);
  const [panelSide, setPanelSide] = useState('right');
  const [scaleMenuOpen, setScaleMenuOpen] = useState(false);
  const menusOpen = commandMenuOpen || scaleMenuOpen || Boolean(openPanel);
  menusOpenRef.current = menusOpen;
  useBarAutoHide({ enabled: desktopMode && barShown && !menusOpen, hide: () => setBarShown(false) });
  const [windowScale, setWindowScale] = useState(defaultWindowScale);
  const stageScale = splitWindowScale(windowScale).stage;
  const canvasExtraBottom = desktopMode ? STAGE.barHeight + STAGE.canvasOverflowBottom * stageScale : 0;
  const [selectedAvatarId, setSelectedAvatarId] = useState(defaultAvatarId);
  const [avatarRotation, setAvatarRotation] = useState(false);
  const [selectedSkinId, setSelectedSkinId] = useState(defaultSkinId);
  const [selectedBg, setSelectedBg] = useState({ type: 'color', value: defaultColor });
  // Empty, transparent parts of the overlay let the mouse through.
  useClickThrough({
    enabled: desktopMode && overlayMode,
    forceCapture: menusOpen,
    backgroundVisible: !isHoloFieldHidden(selectedBg),
  });
  const [audioFile, setAudioFile] = useState(null);
  const [windowSourceId, setWindowSourceId] = useState(null);
  const [windowSourceName, setWindowSourceName] = useState(null);
  const [audioSourceId, setAudioSourceId] = useState(getDefaultAudioSourceId);
  const [lipSyncSensitivity, setLipSyncSensitivity] = useState(defaultLipSyncSensitivity);
  const [lipSyncMouthStrength, setLipSyncMouthStrength] = useState(defaultLipSyncMouthStrength);
  const [avatarVoice, setAvatarVoice] = useState(createDefaultAvatarVoice);
  const [voicePhrases, setVoicePhrases] = useState([]);
  // Bumped on a folder pick: picking the same folder again finds new recordings.
  const [voiceScan, setVoiceScan] = useState(0);
  const [settingsPath, setSettingsPath] = useState(null);
  // Session-only: a VRoid Hub character is never persisted to config.yaml
  // (kept in memory only, per VRoid Hub's licensing rules for linked-app
  // usage), so neither of these belongs in userSettings.js's schema.
  const [hubAvatar, setHubAvatar] = useState(null); // { id, name, blobUrl } | null
  const [hubActive, setHubActive] = useState(false);
  const [hubSelectionState, setHubSelectionState] = useState({
    characterId: null,
    loading: false,
    error: null,
    notice: null,
  });
  const [directories, setDirectories] = useState(createDefaultDirectories);
  // Bumped on every folder pick: picking the same folder again must rescan it,
  // or the stage waits forever for a model that never reloads.
  const [avatarLibraryScan, setAvatarLibraryScan] = useState(0);
  const [agentBus, setAgentBus] = useState(createDefaultAgentBus);
  const [motionDeck, setMotionDeck] = useState(createEmptyDeck);
  const [libraryAvatars, setLibraryAvatars] = useState([]);
  const [libraryAnimations, setLibraryAnimations] = useState([]);
  const [libraryEnvironments, setLibraryEnvironments] = useState([]);
  const [directoriesNotice, setDirectoriesNotice] = useState(null);
  const libraryAvatarsRef = useRef([]);
  const libraryAnimationsRef = useRef([]);
  const libraryEnvironmentsRef = useRef([]);
  /** Id of the environment whose full-size image is currently being read. */
  const environmentSourceLoadRef = useRef(null);
  const panelRef = useRef(null);
  const drawerRef = useRef(null);
  const commandMenuRef = useRef(null);
  const scaleMenuRef = useRef(null);
  const isPanelHovered = useRef(false);
  const skipNextSave = useRef(true);

  const desktopApi = getDesktopApi();

  const {
    level: capturedLevel,
    levelRef,
    speaking: capturedSpeech,
    status: audioStatus,
    error: audioError,
    windowCaptureScope,
    restart,
  } = useAudioSource(
    audioSourceId,
    audioFile,
    {
      windowSourceId,
      windowSourceName,
      sensitivity: lipSyncSensitivity,
      onWindowSourceResolved: setWindowSourceId,
    },
  );

  const {
    say: sayPhrase,
    stop: stopVoice,
    playing: phrasePlaying,
    level: phraseLevel,
    speaking: phraseSpeech,
  } = useVoicePhrases({
    phrases: voicePhrases,
    enabled: avatarVoice.enabled,
    volume: avatarVoice.volume,
  });
  // The avatar's own words move its mouth before anything it hears.
  const level = phrasePlaying ? phraseLevel : capturedLevel;
  const speaking = phrasePlaying ? phraseSpeech : capturedSpeech;

  // "Walk" mode: the window becomes a strip along the bottom of the screen
  // and the avatar lives in it. Overlay mode only: the strip must let clicks
  // through to the taskbar and the apps above it.
  const walking = useWalkMode({
    enabled: desktopMode && walkMode && overlayMode && settingsReady,
    menusOpen,
    overlayPlaying: Boolean(motionOverlay),
    speaking,
    hoverAreaRef,
  });

  const lipSyncEnabled = phrasePlaying || (audioSourceId !== 'none' && audioStatus === 'active');
  const liveDotMode = resolveLiveDotMode({
    audioSourceId,
    audioStatus,
    audioError,
  });

  const applySettings = useCallback((settings) => {
    setSelectedAvatarId(settings.avatarId);
    setAvatarRotation(settings.avatarRotation === true);
    setSelectedSkinId(settings.skinId);
    setAnimationId(settings.animationId);
    setSelectedBg(settings.environment);
    setCamera({
      position: [...settings.camera.position],
      lookAt: [...settings.camera.lookAt],
      fov: settings.camera.fov,
    });
    setLight({
      intensity: settings.light.intensity,
      color: settings.light.color,
      position: [...settings.light.position],
    });
    setAvatar({
      position: [...settings.avatarTransform.position],
      rotation: [...settings.avatarTransform.rotation],
    });
    setAudioSourceId(settings.audioSourceId);
    setLipSyncSensitivity(settings.lipSyncSensitivity);
    setLipSyncMouthStrength(settings.lipSyncMouthStrength);
    setAvatarVoice(settings.avatarVoice ?? createDefaultAvatarVoice());
    setWindowSourceId(settings.windowSourceId);
    setWindowSourceName(settings.windowSourceName);
    setOverlayMode(settings.overlayMode);
    setWalkMode(settings.walkMode === true);
    document.documentElement.classList.toggle('vox-desktop-windowed', !settings.overlayMode);
    setWindowScale(normalizeWindowScale(settings.windowScale));
    setDirectories(settings.directories ?? createDefaultDirectories());
    setAgentBus(settings.agentBus ?? createDefaultAgentBus());
    setMotionDeck(settings.motionDeck ?? createEmptyDeck());
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const settings = await loadUserSettings();
      let hasPersisted = false;

      if (desktopApi?.getSettingsInfo) {
        try {
          const info = await desktopApi.getSettingsInfo();
          if (!cancelled && info?.path) setSettingsPath(info.path);
          hasPersisted = Boolean(info?.exists);
        } catch {
          // ignore
        }
      } else {
        try {
          hasPersisted = Boolean(window.localStorage.getItem('avatar.config.yaml'));
        } catch {
          hasPersisted = false;
        }
      }

      if (!hasPersisted && desktopApi) {
        try {
          if (desktopApi.getOverlayMode) {
            settings.overlayMode = await desktopApi.getOverlayMode();
          }
          if (desktopApi.getWindowScale) {
            settings.windowScale = normalizeWindowScale(await desktopApi.getWindowScale());
          }
        } catch {
          // keep defaults
        }
      }

      if (cancelled) return;
      applySettings(settings);

      if (hasPersisted && desktopApi) {
        if (desktopApi.setOverlayMode) {
          await desktopApi.setOverlayMode(settings.overlayMode);
        }
        if (desktopApi.setWindowScale) {
          await desktopApi.setWindowScale(settings.windowScale);
        }
      }

      skipNextSave.current = true;
      setSettingsReady(true);
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [applySettings, desktopApi]);

  useEffect(() => {
    if (!settingsReady) return undefined;

    if (skipNextSave.current) {
      skipNextSave.current = false;
      return undefined;
    }

    const timer = window.setTimeout(() => {
      const snapshot = snapshotUserSettings({
        avatarId: selectedAvatarId,
        avatarRotation,
        skinId: selectedSkinId,
        animationId,
        environment: selectedBg,
        camera,
        light,
        avatarTransform: avatar,
        audioSourceId,
        lipSyncSensitivity,
        lipSyncMouthStrength,
        avatarVoice,
        windowSourceId,
        windowSourceName,
        overlayMode,
        walkMode,
        windowScale,
        directories,
        motionDeck,
        agentBus,
      });
      void saveUserSettings(snapshot);
    }, SAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    settingsReady,
    selectedAvatarId,
    avatarRotation,
    selectedSkinId,
    animationId,
    selectedBg,
    camera,
    light,
    avatar,
    audioSourceId,
    lipSyncSensitivity,
    lipSyncMouthStrength,
    avatarVoice,
    windowSourceId,
    windowSourceName,
    overlayMode,
    walkMode,
    windowScale,
    directories,
    motionDeck,
    agentBus,
  ]);

  useEffect(() => {
    if (!commandMenuOpen && !openPanel && !scaleMenuOpen) return undefined;

    function handlePointerDown(event) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (commandMenuRef.current?.contains(target)) return;
      if (scaleMenuRef.current?.contains(target)) return;
      if (drawerRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('.avatar-glass-bar__gear')) return;
      if (target instanceof Element && target.closest('.avatar-glass-bar__scale')) return;
      // Portaled lilac selects render on document.body (outside the drawer).
      if (target instanceof Element && target.closest('.panel-select-menu__list')) return;

      if (commandMenuOpen) setCommandMenuOpen(false);
      if (scaleMenuOpen) setScaleMenuOpen(false);
      if (openPanel) setOpenPanel(null);
    }

    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', handlePointerDown);
    }, 120);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [commandMenuOpen, openPanel, scaleMenuOpen]);

  useEffect(() => {
    if (!desktopMode) return undefined;
    function handleBlur() {
      setCommandMenuOpen(false);
      setScaleMenuOpen(false);
    }
    window.addEventListener('blur', handleBlur);
    return () => window.removeEventListener('blur', handleBlur);
  }, []);

  const handleAvatarLoaded = useCallback((model) => {
    setAvatarEmotions(model?.emotions ?? []);
    setAvatarReady(true);
    void getDesktopApi()?.notifyReady?.();
  }, []);

  const customAvatarMode =
    desktopMode && directories.avatars.mode === 'custom' && Boolean(directories.avatars.path);
  const avatarCatalog = customAvatarMode ? libraryAvatars : bundledAvatars;
  const customAnimationMode =
    desktopMode && directories.animations.mode === 'custom' && Boolean(directories.animations.path);
  // Replace, not additive: in custom mode the bundled Default sequence and VRMA
  // pack are unreachable, so the folder is the whole catalog.
  const animationCatalog = customAnimationMode ? libraryAnimations : bundledAnimations;
  const appearanceCustomEnvironments =
    desktopMode && directories.environments.mode === 'custom' && Boolean(directories.environments.path)
      ? libraryEnvironments
      : customEnvironments;

  const avatarIds = useMemo(() => avatarCatalog.map((entry) => entry.id), [avatarCatalog]);
  // What the picker can offer is what a command may ask for.
  const environmentIds = useMemo(
    () => [
      ...environments.map((entry) => entry.id),
      ...appearanceCustomEnvironments.map((entry) => entry.id),
    ],
    [appearanceCustomEnvironments],
  );
  // Runtime-dependent, but the runtime cannot change while the app is open.
  const audioSourceIds = useMemo(() => getAudioSourceOptions().map((option) => option.id), []);

  const phraseNames = useMemo(() => voicePhrases.map((entry) => entry.name), [voicePhrases]);

  const commandContext = useMemo(
    () => ({
      animationCatalog,
      avatarIds,
      environmentIds,
      audioSourceIds,
      emotionIds: avatarEmotions,
      phraseNames,
      voiceEnabled: avatarVoice.enabled,
    }),
    [
      animationCatalog,
      avatarIds,
      environmentIds,
      audioSourceIds,
      avatarEmotions,
      phraseNames,
      avatarVoice.enabled,
    ],
  );

  // Single trigger surface: the panels below and, later, hotkeys and the local
  // bus all reach the stage through this (Refs #6).
  const { runCommand, applyAction } = useStageCommands({
    context: commandContext,
    current: { selectedAvatarId, hubActive },
    setters: {
      setAnimationId,
      setAnimationRequest,
      setMotionOverlay,
      setFaceEmotion,
      setAvatarReady,
      setHubActive,
      setSelectedAvatarId,
      setSelectedSkinId,
      setSelectedBg,
      setAudioSourceId,
      sayPhrase,
      stopVoice,
    },
  });

  const shownEmotion =
    faceEmotion && faceEmotion.token !== endedEmotion && faceEmotion.expression !== NEUTRAL_EXPRESSION
      ? faceEmotion.expression
      : NEUTRAL_EXPRESSION;

  // What `GET /v1/state` answers with. Labels are the point: a custom folder
  // hashes its animation ids from file paths, so nothing here is guessable
  // from outside. Avatars stay id-only, exactly as `avatar.set` accepts them.
  const busSnapshot = useMemo(
    () => ({
      context: commandContext,
      state: {
        animations: animationCatalog.map((entry) => ({
          id: entry.id,
          label: entry.label,
          playableOnce: isPlayableOnce(entry),
        })),
        avatars: avatarIds.map((id) => ({ id })),
        environments: [
          ...environments.map((entry) => ({ id: entry.id, label: entry.label })),
          ...appearanceCustomEnvironments.map((entry) => ({ id: entry.id, label: entry.label })),
        ],
        expressions: [NEUTRAL_EXPRESSION, ...(avatarEmotions ?? [])],
        phrases: [...new Set(phraseNames.map(phraseGroup))],
        audioSources: getAudioSourceOptions().map((option) => ({
          id: option.id,
          label: option.label,
        })),
        // So an agent can toggle rather than only set.
        current: {
          animationId,
          overlay: motionOverlay ? { animationId: motionOverlay.animationId } : null,
          expression: shownEmotion,
          avatarId: selectedAvatarId,
          environment: selectedBg,
          audioSourceId,
        },
      },
    }),
    [
      commandContext,
      animationCatalog,
      avatarIds,
      appearanceCustomEnvironments,
      phraseNames,
      animationId,
      motionOverlay,
      avatarEmotions,
      shownEmotion,
      selectedAvatarId,
      selectedBg,
      audioSourceId,
    ],
  );

  const { status: agentBusStatus, rotateToken: rotateAgentBusToken } = useAgentBus({
    settings: agentBus,
    snapshot: busSnapshot,
    applyAction,
    ready: settingsReady,
  });

  const handleAnimationChange = useCallback(
    (nextId) => runCommand('animation.play', { id: nextId }),
    [runCommand],
  );

  const handleMotionOverlayEnd = useCallback(() => setMotionOverlay(null), []);
  const faceToken = faceEmotion?.token ?? 0;
  const handleFaceEmotionEnd = useCallback(() => setEndedEmotion(faceToken), [faceToken]);
  const handleEmotion = useCallback((id) => runCommand('expression.set', { id }), [runCommand]);

  const handleVoiceToggle = useCallback(
    () => setAvatarVoice((prev) => ({ ...prev, enabled: !prev.enabled })),
    [],
  );
  const handleTestPhrase = useCallback(() => {
    const names = phraseNames.map(phraseGroup);
    if (names.length === 0) return;
    void sayPhrase(names[Math.floor(Math.random() * names.length)]);
  }, [phraseNames, sayPhrase]);

  const motionDeckState = useMotionDeck({
    deck: motionDeck,
    onDeckChange: setMotionDeck,
    animationCatalog,
    runCommand,
  });

  const handleAvatarChange = useCallback(
    (avatarId) => runCommand('avatar.set', { id: avatarId }),
    [runCommand],
  );

  useAvatarRotation({
    enabled: settingsReady && avatarRotation,
    avatarIds,
    currentId: hubActive ? null : selectedAvatarId,
    onChange: handleAvatarChange,
  });

  const handleEnvironmentChange = useCallback(
    (selection) => runCommand('environment.set', selection),
    [runCommand],
  );

  const handleAudioSourceChange = useCallback(
    (nextId) => runCommand('audio.source', { id: nextId }),
    [runCommand],
  );

  useEffect(() => {
    libraryAvatarsRef.current = libraryAvatars;
  }, [libraryAvatars]);

  useEffect(() => {
    libraryAnimationsRef.current = libraryAnimations;
  }, [libraryAnimations]);

  useEffect(() => {
    libraryEnvironmentsRef.current = libraryEnvironments;
  }, [libraryEnvironments]);

  useEffect(() => {
    let cancelled = false;

    async function refreshAvatarLibrary() {
      revokeAvatarBlobUrls(libraryAvatarsRef.current);
      // Thumbnails are keyed by path, so a rescan has to drop them too or a
      // replaced .vrm keeps showing its old portrait.
      revokeThumbnailUrls();
      if (!customAvatarMode || !directories.avatars.path) {
        if (!cancelled) {
          setLibraryAvatars([]);
        }
        return;
      }

      const { avatars: next, error } = await loadLibraryAvatars(directories.avatars.path);
      if (cancelled) {
        revokeAvatarBlobUrls(next);
        return;
      }
      setLibraryAvatars(next);
      if (error) {
        setDirectoriesNotice(error);
        setDirectories((prev) => ({
          ...prev,
          avatars: createDefaultDirectorySource(),
        }));
        setSelectedAvatarId(defaultAvatarId);
        setSelectedSkinId(defaultSkinId);
        // Same bundled path may not re-fire onLoaded — force the stage visible again.
        setAvatarReady(true);
        return;
      }
      setDirectoriesNotice((prev) =>
        prev && prev.toLowerCase().includes('avatar') ? null : prev,
      );
      if (next.length === 0) {
        setDirectoriesNotice(
          'No .vrm files in that folder. Keeping the default avatar list.',
        );
        setDirectories((prev) => ({
          ...prev,
          avatars: createDefaultDirectorySource(),
        }));
        setLibraryAvatars([]);
        setSelectedAvatarId(defaultAvatarId);
        setSelectedSkinId(defaultSkinId);
        setAvatarReady(true);
        return;
      }
      setSelectedAvatarId((current) =>
        next.some((entry) => entry.id === current) ? current : next[0].id,
      );
      setSelectedSkinId(defaultSkinId);
      setAvatarReady(false);
    }

    void refreshAvatarLibrary();
    return () => {
      cancelled = true;
    };
  }, [customAvatarMode, directories.avatars.path, avatarLibraryScan]);

  useEffect(() => {
    let cancelled = false;

    async function refreshAnimationLibrary() {
      // Retire the old urls only once their replacements are in state, so a load
      // still in flight resolves — same hazard the environments list hit (#39).
      const previous = libraryAnimationsRef.current;

      if (!customAnimationMode || !directories.animations.path) {
        if (!cancelled) {
          setLibraryAnimations([]);
          revokeAnimationBlobUrls(previous);
        }
        return;
      }

      const { animations: next, error, notice } = await loadLibraryAnimations(
        directories.animations.path,
      );
      if (cancelled) {
        // A newer run captured the same `previous` and owns retiring it.
        revokeAnimationBlobUrls(next);
        return;
      }
      setLibraryAnimations(next);
      revokeAnimationBlobUrls(previous);

      if (error || next.length === 0) {
        setDirectoriesNotice(
          error ?? 'No .vrma files in that folder. Keeping the default animation list.',
        );
        setDirectories((prev) => ({
          ...prev,
          animations: createDefaultDirectorySource(),
        }));
        setLibraryAnimations([]);
        revokeAnimationBlobUrls(next);
        setAnimationId(defaultAnimationId);
        return;
      }

      setDirectoriesNotice((prev) =>
        notice ?? (prev && prev.toLowerCase().includes('animation') ? null : prev),
      );
      // Ids hash the file path, so the same clip keeps its selection across a
      // rescan; only a folder swap or a file gone since last launch retires one.
      setAnimationId((current) => resolveAnimationId(next, current));
    }

    void refreshAnimationLibrary();
    return () => {
      cancelled = true;
    };
  }, [customAnimationMode, directories.animations.path]);

  useEffect(() => {
    let cancelled = false;

    async function refreshEnvLibrary() {
      // Revoking before the await left the stage and the picker pointing at
      // urls that no longer resolve for as long as the replacement took to
      // load. Already-decoded images survive revocation, so nothing changed on
      // screen — but a remount in that window loaded nothing. Hold the old list
      // and drop it only once its replacement is in state (#39).
      const previous = libraryEnvironmentsRef.current;
      // Posters are keyed by path, so a rescan has to drop them or an image
      // replaced in place keeps serving its old one: the disk cache would catch
      // the new mtime, but this session's url cache answers first.
      revokeEnvironmentThumbnailUrls();
      const useLibrary =
        desktopMode &&
        directories.environments.mode === 'custom' &&
        Boolean(directories.environments.path);

      if (!useLibrary) {
        setLibraryCustomEnvironments([]);
        if (!cancelled) {
          setLibraryEnvironments([]);
          revokeEnvironmentBlobUrls(previous);
        }
        return;
      }

      const { environments: next, error } = await loadLibraryEnvironments(
        directories.environments.path,
      );
      if (cancelled) {
        // A newer run captured the same `previous` and owns retiring it.
        revokeEnvironmentBlobUrls(next);
        return;
      }
      setLibraryEnvironments(next);
      setLibraryCustomEnvironments(next);
      revokeEnvironmentBlobUrls(previous);
      if (error) {
        setDirectoriesNotice(error);
        setDirectories((prev) => ({
          ...prev,
          environments: createDefaultDirectorySource(),
        }));
        setLibraryEnvironments([]);
        setLibraryCustomEnvironments([]);
        revokeEnvironmentBlobUrls(next);
        setSelectedBg((prev) =>
          prev.type === 'env' && String(prev.id).startsWith('lib-env-')
            ? { type: 'color', value: defaultColor }
            : prev,
        );
        return;
      }
      if (next.length === 0) {
        setDirectoriesNotice(
          'No .gif / .png / .jpg / .jpeg files in that folder. Keeping the default environment source.',
        );
        setDirectories((prev) => ({
          ...prev,
          environments: createDefaultDirectorySource(),
        }));
        setLibraryEnvironments([]);
        setLibraryCustomEnvironments([]);
        revokeEnvironmentBlobUrls(next);
        setSelectedBg((prev) =>
          prev.type === 'env' && String(prev.id).startsWith('lib-env-')
            ? { type: 'color', value: defaultColor }
            : prev,
        );
        return;
      }
      setDirectoriesNotice((prev) =>
        prev && prev.toLowerCase().includes('environment') ? null : prev,
      );
    }

    void refreshEnvLibrary();
    return () => {
      cancelled = true;
    };
  }, [directories.environments.mode, directories.environments.path]);

  const voiceFolder =
    desktopMode && directories.voice?.mode === 'custom' ? directories.voice.path : null;

  useEffect(() => {
    let cancelled = false;

    async function refreshVoiceLibrary() {
      const { phrases, error } = voiceFolder
        ? await loadLibraryVoice(voiceFolder)
        : { phrases: [], error: null };
      if (cancelled) return;
      // The folder stays chosen on an error: a drive may only be unplugged.
      setVoicePhrases(phrases);
      if (error) setDirectoriesNotice(error);
    }

    void refreshVoiceLibrary();
    return () => {
      cancelled = true;
    };
  }, [voiceFolder, voiceScan]);

  useEffect(() => {
    // Bytes are held for the environment on stage and, while one is being read,
    // for the outgoing one the stage is still showing — never for the whole
    // folder, which is what loadLibraryEnvironments used to do the moment the
    // folder was configured. The picker draws posters instead.
    const selectedId = selectedBg.type === 'env' ? selectedBg.id : null;

    // The registry backs getEnvironmentById, which the holo field and the
    // chrome tone both read during render, so it has to move with the state
    // rather than trail it by an effect.
    const publish = (next) => {
      setLibraryCustomEnvironments(next);
      setLibraryEnvironments(next);
    };

    const target = selectedId
      ? libraryEnvironments.find((entry) => entry.id === selectedId)
      : null;

    // The stage holds the previous background until the incoming one is ready,
    // so its url is still on screen and cannot be released yet.
    if (!target || target.src) {
      const stale = libraryEnvironments.filter((entry) => entry.src && entry.id !== selectedId);
      if (stale.length > 0) {
        revokeEnvironmentBlobUrls(stale);
        publish(
          libraryEnvironments.map((entry) =>
            entry.src && entry.id !== selectedId ? { ...entry, src: null } : entry,
          ),
        );
      }
      return undefined;
    }

    // Publishing below re-runs this effect, and rapid switching can re-enter it
    // for an id already being read. One marker cannot cover every interleaving,
    // so the read itself checks again before it publishes.
    if (environmentSourceLoadRef.current === target.id) return undefined;
    environmentSourceLoadRef.current = target.id;

    void (async () => {
      try {
        const url = await loadEnvironmentSource(target);
        if (!url) return;
        const current = libraryEnvironmentsRef.current;
        const entry = current.find((candidate) => candidate.id === target.id);
        // Gone in a rescan, or another read of the same file got there first.
        if (!entry || entry.src) {
          URL.revokeObjectURL(url);
          return;
        }
        // Published even if the selection has moved on: the pass above releases
        // it on the next run, which is cheaper than losing the read and having
        // to redo it if the user comes back.
        publish(current.map((item) => (item.id === target.id ? { ...item, src: url } : item)));
      } finally {
        if (environmentSourceLoadRef.current === target.id) {
          environmentSourceLoadRef.current = null;
        }
      }
    })();

    return undefined;
  }, [selectedBg, libraryEnvironments]);

  useEffect(() => {
    return () => {
      revokeAvatarBlobUrls(libraryAvatarsRef.current);
      revokeThumbnailUrls();
      revokeAnimationBlobUrls(libraryAnimationsRef.current);
      revokeEnvironmentBlobUrls(libraryEnvironmentsRef.current);
      revokeEnvironmentThumbnailUrls();
      setLibraryCustomEnvironments([]);
    };
  }, []);

  const handleBrowseDirectory = useCallback(async (kind) => {
    const api = getLibraryApi();
    if (!api) return;
    const picked = await api.pickFolder();
    if (!picked) return;

    try {
      if (kind === 'avatars') {
        const scanned = await api.scanAvatars(picked);
        if (!scanned.length) {
          setDirectoriesNotice(
            'No .vrm files in that folder. Keeping the current avatar source.',
          );
          return;
        }
      } else if (kind === 'animations') {
        const scanned = await api.scanAnimations(picked);
        if (!scanned.length) {
          setDirectoriesNotice(
            'No .vrma files in that folder. Keeping the current animation source.',
          );
          return;
        }
      } else if (kind === 'environments') {
        const scanned = await api.scanEnvironments(picked);
        if (!scanned.length) {
          setDirectoriesNotice(
            'No .gif / .png / .jpg / .jpeg files in that folder. Keeping the current environment source.',
          );
          return;
        }
      } else if (kind === 'voice') {
        const scanned = await api.scanVoice(picked);
        if (!scanned.length) {
          setDirectoriesNotice('No recordings in that folder. Keeping the current voice source.');
          return;
        }
      }
    } catch (error) {
      setDirectoriesNotice(
        error instanceof Error ? error.message : 'Could not read that folder.',
      );
      return;
    }

    setDirectoriesNotice(null);
    setDirectories((prev) => ({
      ...prev,
      [kind]: { mode: 'custom', path: picked },
    }));
    if (kind === 'avatars') {
      setAvatarLibraryScan((count) => count + 1);
      setHubActive(false);
      setAvatarReady(false);
    }
    if (kind === 'voice') setVoiceScan((count) => count + 1);
  }, []);

  const handleOpenDirectory = useCallback(
    async (kind) => {
      const api = getLibraryApi();
      const pathValue = directories[kind]?.path;
      if (!api || !pathValue) return;
      try {
        await api.openFolder(pathValue);
      } catch (error) {
        setDirectoriesNotice(error instanceof Error ? error.message : 'Could not open folder.');
      }
    },
    [directories],
  );

  const handleClearDirectory = useCallback((kind) => {
    setDirectoriesNotice(null);
    setDirectories((prev) => ({
      ...prev,
      [kind]: createDefaultDirectorySource(),
    }));
    if (kind === 'avatars') {
      setSelectedAvatarId(defaultAvatarId);
      setSelectedSkinId(defaultSkinId);
      setAvatarReady(false);
      setHubActive(false);
    }
    if (kind === 'animations') {
      setAnimationId(defaultAnimationId);
    }
    if (kind === 'environments') {
      setSelectedBg((prev) =>
        prev.type === 'env' && String(prev.id).startsWith('lib-env-')
          ? { type: 'color', value: defaultColor }
          : prev,
      );
    }
  }, []);

  const handleSelectHubCharacter = useCallback(
    (arrayBuffer, character) => {
      if (hubAvatar?.blobUrl) URL.revokeObjectURL(hubAvatar.blobUrl);
      const blobUrl = URL.createObjectURL(
        new Blob([arrayBuffer], { type: 'model/gltf-binary' }),
      );
      setAvatarReady(false);
      setHubAvatar({ id: character.id, name: character.name, blobUrl });
      setHubActive(true);
      setHubSelectionState({
        characterId: character.id,
        loading: false,
        error: null,
        notice: `Loaded ${character.name}.`,
      });
    },
    [hubAvatar],
  );

  const handleReactivateHubCharacter = useCallback(() => {
    setHubActive(true);
  }, []);

  const handleHubCleared = useCallback(() => {
    setHubActive(false);
    setHubSelectionState({
      characterId: null,
      loading: false,
      error: null,
      notice: null,
    });
    setHubAvatar((previous) => {
      if (previous?.blobUrl) URL.revokeObjectURL(previous.blobUrl);
      return null;
    });
  }, []);

  const handleHubSelectionStart = useCallback((character) => {
    setHubSelectionState({
      characterId: character.id,
      loading: true,
      error: null,
      notice: `Loading ${character.name}...`,
    });
  }, []);

  const handleHubSelectionError = useCallback((character, message) => {
    setHubSelectionState({
      characterId: character?.id ?? null,
      loading: false,
      error: message,
      notice: null,
    });
  }, []);

  useEffect(() => {
    return () => {
      if (hubAvatar?.blobUrl) URL.revokeObjectURL(hubAvatar.blobUrl);
    };
  }, [hubAvatar]);

  const modelPath =
    hubActive && hubAvatar
      ? hubAvatar.blobUrl
      : customAvatarMode
        ? libraryAvatars.find((entry) => entry.id === selectedAvatarId)?.skins?.[0]?.path ??
          libraryAvatars[0]?.skins?.[0]?.path ??
          null
        : resolveAvatarPath(selectedAvatarId, selectedSkinId);

  // Avoid a blank companion shell when there is no model to load (e.g. mid-reject).
  useEffect(() => {
    if (!modelPath && !hubActive) {
      setAvatarReady(true);
    }
  }, [modelPath, hubActive]);

  // The mixer belongs to the VRM, so a gesture cannot outlive the model it was
  // playing on — nor the catalog holding the url it was loaded from.
  useEffect(() => {
    setMotionOverlay(null);
  }, [modelPath, animationCatalog]);

  function handleWalkModeToggle() {
    setWalkMode((on) => !on);
  }

  async function handleOverlayModeToggle() {
    const next = !overlayMode;
    setOverlayMode(next);
    document.documentElement.classList.toggle('vox-desktop-windowed', !next);
    await desktopApi?.setOverlayMode?.(next);
  }

  function handleCloseWindow() {
    void desktopApi?.closeWindow?.();
  }

  function handleCommandMenuChange(open) {
    setCommandMenuOpen(open);
    if (!open) return;
    setScaleMenuOpen(false);
    // Every panel is opened from this menu, so this is the moment to look where there is room.
    setPanelSide(panelSideOf(hoverAreaRef.current));
  }

  function handleScaleMenuChange(open) {
    setScaleMenuOpen(open);
    if (open) setCommandMenuOpen(false);
  }

  async function handleWindowScaleChange(factor) {
    const nextScale = normalizeWindowScale(factor);
    if (desktopApi?.setWindowScale) {
      const applied = await desktopApi.setWindowScale(nextScale);
      setWindowScale(normalizeWindowScale(typeof applied === 'number' ? applied : nextScale));
      return;
    }
    setWindowScale(nextScale);
  }

  async function handleResetAllSettings() {
    const defaults = await resetUserSettings();
    skipNextSave.current = true;

    // Only hide the stage when the VRM actually reloads — same path never
    // re-fires onLoaded, which left the whole UI at opacity 0 (looked like a crash).
    const nextPath = resolveAvatarPath(defaults.avatarId, defaults.skinId);
    if (nextPath !== modelPath) {
      setAvatarReady(false);
    }

    applySettings(defaults);
    setDirectories(createDefaultDirectories());
    setDirectoriesNotice(null);
    setLibraryCustomEnvironments([]);
    revokeAvatarBlobUrls(libraryAvatarsRef.current);
    revokeThumbnailUrls();
    revokeAnimationBlobUrls(libraryAnimationsRef.current);
    revokeEnvironmentBlobUrls(libraryEnvironmentsRef.current);
    setLibraryAvatars([]);
    setLibraryAnimations([]);
    setLibraryEnvironments([]);
    setAudioFile(null);
    setAnimationRequest((count) => count + 1);

    try {
      if (desktopApi?.setOverlayMode) {
        await desktopApi.setOverlayMode(defaults.overlayMode);
      }
      if (desktopApi?.setWindowScale) {
        await desktopApi.setWindowScale(defaults.windowScale);
      }
    } catch {
      // Keep in-app defaults even if native window APIs fail.
    }

    skipNextSave.current = true;
    void saveUserSettings(createDefaultUserSettings());
  }

  return (
    <div className="avatar-stage">
      <div
        className={`avatar-hover-area ${avatarReady ? 'avatar-hover-area--ready' : ''}`}
        ref={hoverAreaRef}
        style={{
          // Above ×1 the window grows by layout, not page zoom (see splitWindowScale).
          width: STAGE.width * stageScale,
          height: STAGE.height * stageScale,
          '--stage-bar-height': `${STAGE.barHeight}px`,
          '--stage-canvas-extra-bottom': `${canvasExtraBottom}px`,
        }}
      >
        <AvatarStageShell
          environmentSelection={selectedBg}
          commandMenuOpen={commandMenuOpen}
          onCommandMenuChange={handleCommandMenuChange}
          commandMenuRef={commandMenuRef}
          scaleMenuOpen={scaleMenuOpen}
          onScaleMenuChange={handleScaleMenuChange}
          scaleMenuRef={scaleMenuRef}
          windowScale={windowScale}
          onWindowScaleChange={handleWindowScaleChange}
          onOpenPanel={setOpenPanel}
          openPanel={openPanel}
          panelSide={panelSide}
          animationId={animationId}
          animationCatalog={animationCatalog}
          onAnimationChange={handleAnimationChange}
          emotionIds={avatarEmotions}
          onEmotion={handleEmotion}
          voiceEnabled={avatarVoice.enabled}
          onVoiceToggle={voicePhrases.length > 0 ? handleVoiceToggle : undefined}
          overlayMode={overlayMode}
          onOverlayModeToggle={handleOverlayModeToggle}
          walkMode={walkMode}
          onWalkModeToggle={desktopMode ? handleWalkModeToggle : undefined}
          onCloseWindow={handleCloseWindow}
          liveDotMode={liveDotMode}
          liveDotLevelRef={levelRef}
          barShown={barShown || menusOpen}
        >
          <Canvas
            camera={{ position: camera.position, fov: camera.fov }}
            className="avatar-canvas"
            // preserveDrawingBuffer: useClickThrough reads the figure's pixels.
            gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
            style={{ visibility: avatarReady ? 'visible' : 'hidden' }}
          >
            <CameraController
              cameraState={camera}
              feet={avatar.position}
              walkRef={walking.walkRef}
              extraBottom={canvasExtraBottom}
            />
            <ambientLight intensity={light.intensity} />
            <directionalLight position={light.position} intensity={light.intensity} color={light.color} />
            <VrmAvatar
              modelPath={modelPath}
              animationId={walking.clipId ?? animationId}
              animationCatalog={animationCatalog}
              animationRequest={animationRequest}
              motionOverlay={motionOverlay}
              onMotionOverlayEnd={handleMotionOverlayEnd}
              faceEmotion={faceEmotion}
              onFaceEmotionEnd={handleFaceEmotionEnd}
              avatarPosition={avatar.position}
              avatarRotation={avatar.rotation}
              audioLevel={level}
              lipSyncEnabled={lipSyncEnabled}
              lipSyncMouthStrength={lipSyncMouthStrength}
              speaking={speaking}
              walkRef={walking.walkRef}
              onLoaded={handleAvatarLoaded}
            />
          </Canvas>
        </AvatarStageShell>

        <GlassDrawer
          open={Boolean(openPanel)}
          panelId={openPanel}
          side={panelSide}
          onClose={() => setOpenPanel(null)}
          drawerRef={drawerRef}
        >
          {openPanel === 'palette' && (
            <PalettePanel
              openAccordion={openAccordion}
              setOpenAccordion={setOpenAccordion}
              avatarCatalog={avatarCatalog}
              customAvatarMode={customAvatarMode}
              selectedAvatarId={selectedAvatarId}
              onAvatarChange={handleAvatarChange}
              avatarRotation={avatarRotation}
              onAvatarRotationChange={setAvatarRotation}
              selectedBg={selectedBg}
              onEnvironmentChange={handleEnvironmentChange}
              customEnvironmentList={appearanceCustomEnvironments}
              onSelectHubCharacter={handleSelectHubCharacter}
              onReactivateHubCharacter={handleReactivateHubCharacter}
              onHubCleared={handleHubCleared}
              hubAvatarId={hubAvatar?.id ?? null}
              hubAvatarActive={hubActive}
              onOpenSettingsForHub={() => setOpenPanel('settings')}
              hubSelectionState={hubSelectionState}
              onHubSelectionStart={handleHubSelectionStart}
              onHubSelectionError={handleHubSelectionError}
            />
          )}

          {openPanel === 'voice' && (
            <VoicePanel
              audioSourceId={audioSourceId}
              onAudioSourceChange={handleAudioSourceChange}
              setAudioFile={setAudioFile}
              windowSourceId={windowSourceId}
              windowCaptureScope={windowCaptureScope}
              setWindowSourceId={(id, name) => {
                setWindowSourceId(id);
                setWindowSourceName(name);
              }}
              audioStatus={audioStatus}
              audioError={audioError}
              onRestartAudio={() => void restart()}
              lipSyncSensitivity={lipSyncSensitivity}
              onLipSyncSensitivityChange={setLipSyncSensitivity}
              lipSyncMouthStrength={lipSyncMouthStrength}
              onLipSyncMouthStrengthChange={setLipSyncMouthStrength}
              avatarVoice={avatarVoice}
              onAvatarVoiceChange={setAvatarVoice}
              phraseCount={voicePhrases.length}
              onTestPhrase={handleTestPhrase}
            />
          )}

          {openPanel === 'camera' && (
            <div
              ref={panelRef}
              onMouseEnter={() => {
                isPanelHovered.current = true;
              }}
              onMouseLeave={() => {
                isPanelHovered.current = false;
              }}
            >
              <CameraPanel
                openAccordion={openAccordion}
                setOpenAccordion={setOpenAccordion}
                camera={camera}
                setCamera={setCamera}
                light={light}
                setLight={setLight}
                avatar={avatar}
                setAvatar={setAvatar}
                windowScale={windowScale}
                onWindowScaleChange={desktopMode ? handleWindowScaleChange : undefined}
              />
            </div>
          )}

          {openPanel === 'settings' && (
            <div ref={panelRef}>
              {desktopMode && (
                <DesktopPanel
                  overlayMode={overlayMode}
                  onOverlayModeToggle={handleOverlayModeToggle}
                  walkMode={walkMode}
                  onWalkModeToggle={handleWalkModeToggle}
                />
              )}
              {desktopMode && (
                <>
                  <Divider />
                  <p className="settings-section-title">Directories</p>
                  <DirectoriesPanel
                    directories={directories}
                    onBrowse={handleBrowseDirectory}
                    onOpenFolder={handleOpenDirectory}
                    onClear={handleClearDirectory}
                    notice={directoriesNotice}
                  />
                </>
              )}
              <Divider />
              <p className="settings-section-title">Animation hotkeys</p>
              <MotionDeckPanel {...motionDeckState} animationCatalog={animationCatalog} />
              {desktopMode && (
                <>
                  <Divider />
                  <p className="settings-section-title">Agents</p>
                  <AgentBusPanel
                    settings={agentBus}
                    status={agentBusStatus}
                    onChange={setAgentBus}
                    onRotateToken={rotateAgentBusToken}
                  />
                </>
              )}
              <Divider />
              <p className="settings-section-title">VRoid Hub</p>
              <VroidHubPanel
                mode="settings"
                onCharacterSelected={handleSelectHubCharacter}
                onReactivateHub={handleReactivateHubCharacter}
                onHubCleared={handleHubCleared}
                loadedCharacterId={hubAvatar?.id ?? null}
                loadedCharacterActive={hubActive}
                hubSelectionState={hubSelectionState}
                onHubSelectionStart={handleHubSelectionStart}
                onHubSelectionError={handleHubSelectionError}
              />
              <Divider />
              <p className="settings-section-title">System</p>
              <button
                type="button"
                className="panel-button panel-button--danger"
                onClick={() => void handleResetAllSettings()}
              >
                Reset all settings
              </button>
              <p className="panel-note panel-note--compact">
                Preferences are saved to {settingsPath ? 'config.yaml' : 'local storage'} and restored on
                launch.
              </p>
              {settingsPath && (
                <p className="panel-note panel-note--compact panel-note--mono">{settingsPath}</p>
              )}
            </div>
          )}
        </GlassDrawer>
      </div>
    </div>
  );
}
