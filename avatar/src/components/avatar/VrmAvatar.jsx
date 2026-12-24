import { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { defaultAvatar } from '../../config/defaults';
import {
  animationCatalog as bundledAnimations,
  createVrmaResolver,
  findAnimation,
  getAnimationById,
} from '../../config/animations';
import { useAmplitudeLipSync, resetLipSyncExpressions } from '../../hooks/useAmplitudeLipSync';
import { useBlink } from '../../hooks/useBlink';
import { useFaceEmotion } from '../../hooks/useFaceEmotion';
import { useVrmAnimation } from '../../hooks/useVrmAnimation';
import { useWalkMotion } from '../../hooks/useWalkMotion';
import { mapEmotions } from '../../lib/faceEmotion';

const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

export function VrmAvatar({
  modelPath,
  animationId = 'rest',
  animationCatalog = bundledAnimations,
  animationRequest = 0,
  motionOverlay = null,
  onMotionOverlayEnd,
  faceEmotion = null,
  onFaceEmotionEnd,
  avatarPosition,
  avatarRotation,
  audioLevel = 0,
  lipSyncEnabled = false,
  lipSyncMouthStrength = 1,
  speaking = false,
  walkRef = null,
  onLoaded,
}) {
  const group = useRef(null);
  // Walk mode turns the avatar here, under the user's framing transform and
  // above vrm.scene (whose rotation belongs to rotateVRM0).
  const yawGroup = useRef(null);
  const [vrm, setVrm] = useState(null);
  const activeAnimationRef = useRef(animationId);
  // What the selection was when a one-shot took the stage, so the effect can
  // tell "the gesture ended" from "the selection changed" once it clears.
  const resumeRef = useRef(null);
  // The clip of a sequence now playing, for the faces that go with it.
  const sequenceStep = useRef(null);
  const overlayId = motionOverlay?.animationId ?? null;
  // Read only by the effect's dependency list: it is what re-fires the same clip.
  const overlayToken = motionOverlay?.token ?? 0;

  const { play, playSequence, cancel, returnToRest, update: updateMixer } = useVrmAnimation(vrm);
  const updateLipSync = useAmplitudeLipSync(vrm, lipSyncMouthStrength);
  const updateBlink = useBlink(vrm);
  const updateFace = useFaceEmotion(vrm, faceEmotion, onFaceEmotionEnd);
  const canSitOnTaskbar = useWalkMotion(vrm, yawGroup, walkRef, sequenceStep);

  useEffect(() => {
    let disposed = false;
    let loaded = null;

    if (!modelPath) {
      setVrm(null);
      return undefined;
    }

    // Captured once so the cleanup detaches from the same group this run
    // attached to, even if the ref has been repointed by the time it fires.
    const container = yawGroup.current;

    loader.load(
      modelPath,
      (gltf) => {
        const vrmData = gltf.userData.vrm;
        if (disposed) {
          // Unmounted mid-parse: this model was never attached, so the cleanup
          // below has already run and nothing else will ever free it.
          VRMUtils.deepDispose(vrmData.scene);
          return;
        }
        VRMUtils.combineSkeletons(vrmData.scene);
        // Owns vrm.scene.rotation outright: it flips VRM 0.0 models (which face
        // -Z) by 180° and leaves VRM 1.0 (already +Z) alone. Nothing else may
        // write vrm.scene's transform, or that per-model correction is lost and
        // one of the two spec versions ends up facing away from the camera —
        // the user's framing transform lives on the wrapper group below instead.
        VRMUtils.rotateVRM0(vrmData);

        // Culling tests the bounds of the pose a mesh was first drawn in, so with a
        // close camera the face vanished once a clip had moved the head elsewhere.
        // It is the only model on stage: there is nothing to gain from it.
        vrmData.scene.traverse((node) => {
          node.frustumCulled = false;
        });

        loaded = vrmData;
        container?.add(vrmData.scene);
        setVrm(vrmData);
        onLoaded?.({
          emotions: Object.keys(mapEmotions(Object.keys(vrmData.expressionManager?.expressionMap ?? {}))),
        });
      },
      undefined,
      () => {
        // Keep the shell usable if a library/bundled file fails to parse.
        if (!disposed) onLoaded?.();
      },
    );

    return () => {
      disposed = true;
      setVrm(null);
      if (container) {
        while (container.children.length > 0) {
          container.remove(container.children[0]);
        }
      }
      // Detaching a scene leaves its geometries, materials and textures on the
      // GPU. Nothing else holds a reference once this effect re-runs, so every
      // avatar swap used to strand a whole model's worth of VRAM.
      if (loaded) VRMUtils.deepDispose(loaded.scene);
    };
  }, [modelPath, onLoaded]);

  useEffect(() => {
    if (!vrm) return undefined;

    if (overlayId) {
      // Set before the bail-out below: the previous run's cleanup has already
      // cancelled the sequence either way, so both paths are a resume.
      resumeRef.current = { animationId, animationRequest };

      // Exact, unlike the selection below: `getAnimationById` falls back to the
      // first clip, and a gesture should end rather than become another one.
      const overlayEntry = findAnimation(animationCatalog, overlayId);
      if (overlayEntry?.source !== 'vrma' || !overlayEntry.vrmaUrl) {
        onMotionOverlayEnd?.();
        return undefined;
      }

      void play(overlayEntry.vrmaUrl, 'once', () => onMotionOverlayEnd?.());
      return undefined;
    }

    // A pick made while a gesture was running is a fresh start, not a resume.
    const resume = resumeRef.current;
    resumeRef.current = null;
    const resuming =
      resume?.animationId === animationId && resume?.animationRequest === animationRequest;

    const entry = getAnimationById(animationId, animationCatalog);
    activeAnimationRef.current = animationId;

    if (entry.source === 'sequence') {
      const stopSequence = playSequence(
        // The intro is a greeting. Playing it every time a gesture hands the
        // stage back would have the avatar say hello after each hotkey.
        resuming ? [] : (entry.intro ?? []),
        entry.sequence ?? [],
        createVrmaResolver(animationCatalog),
        {
          onStep: ({ id, seat = false }) => {
            sequenceStep.current = { clipId: id, seat, key: (sequenceStep.current?.key ?? 0) + 1 };
          },
          allowed: (needs) => needs === 'taskbar' && canSitOnTaskbar(),
        },
      );
      return () => {
        sequenceStep.current = null;
        stopSequence?.();
      };
    }

    if (entry.source === 'vrma' && entry.vrmaUrl) {
      const playback = entry.playback ?? 'loop';
      void play(entry.vrmaUrl, playback);
      return undefined;
    }

    returnToRest();
    return undefined;
  }, [
    animationCatalog,
    animationId,
    animationRequest,
    canSitOnTaskbar,
    cancel,
    onMotionOverlayEnd,
    overlayId,
    overlayToken,
    play,
    playSequence,
    returnToRest,
    vrm,
  ]);

  useFrame((_, delta) => {
    if (!vrm) return;

    // Faces of its own only where it acts by itself: walking about, or in the
    // Default sequence. A single clip somebody picked keeps a plain face.
    const walkClip = walkRef?.current?.active ? { clipId: animationId } : null;
    const ownClip = overlayId ? null : (sequenceStep.current ?? walkClip);

    updateMixer(delta);
    updateBlink(delta, updateFace(delta, lipSyncEnabled && speaking, ownClip));

    if (lipSyncEnabled) {
      updateLipSync(delta, audioLevel, speaking);
    } else {
      resetLipSyncExpressions(vrm);
    }

    vrm.update(delta);
  });

  // The user's framing transform belongs here, not on vrm.scene, so it can
  // never clobber rotateVRM0's per-spec-version facing correction. Declaring
  // it as props also means a settings change (or the async settings hydrate
  // completing after the model has already loaded) reapplies on its own.
  return (
    <group
      ref={group}
      position={avatarPosition ?? defaultAvatar.position}
      rotation={avatarRotation ?? defaultAvatar.rotation}
    >
      <group ref={yawGroup} />
    </group>
  );
}
