import { useCallback, useEffect, useRef } from 'react';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import {
  VRMAnimationLoaderPlugin,
  createVRMAnimationClip,
} from '@pixiv/three-vrm-animation';
import * as THREE from 'three';
import {
  configureAnimationAction,
  crossFadeAnimationActions,
} from '../lib/vrmAnimationAction';
import { polishAnimation } from '../lib/clipPolish';
import { SEATED_CLIPS, SEATED_POSE_CLIP, createHandRest } from '../lib/handRest';
import { createSequence } from '../lib/sequence';
import { bundledVrmaUrls } from '../config/vrmaAssets';

const DEFAULT_FADE = 0.65;
// The cache keys on url, and a custom animations folder mints fresh blob urls on
// every rescan — old keys can never be hit again, so the map needs a bound.
const CACHE_LIMIT = 24;
// Only the clips shipped with the app get corrections; the user's own files play as they are.
const bundledIdByUrl = new Map(Object.entries(bundledVrmaUrls).map(([id, url]) => [url, id]));

/**
 * @param {import('@pixiv/three-vrm').VRM | null} vrm
 */
export function useVrmAnimation(vrm) {
  const mixer = useRef(null);
  const currentAction = useRef(null);
  const cache = useRef(new Map());
  const requestGeneration = useRef(0);
  const fadeTimer = useRef(null);
  const handRest = useRef(null);
  const seated = useRef(false);

  useEffect(() => {
    if (!vrm) return undefined;

    const animationMixer = new THREE.AnimationMixer(vrm.scene);
    mixer.current = animationMixer;

    return () => {
      if (fadeTimer.current) clearTimeout(fadeTimer.current);
      animationMixer.stopAllAction();
      mixer.current = null;
      currentAction.current = null;
    };
  }, [vrm]);

  const loadAnimation = useCallback(async (url) => {
    const cached = cache.current.get(url);
    if (cached) return cached;

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    const animation = gltf.userData.vrmAnimations?.[0];
    if (!animation) throw new Error(`No VRM animation found in ${url}`);
    polishAnimation(bundledIdByUrl.get(url), animation);

    // Map iterates in insertion order, so the first key is the oldest.
    while (cache.current.size >= CACHE_LIMIT) {
      const oldest = cache.current.keys().next().value;
      if (oldest === undefined) break;
      cache.current.delete(oldest);
    }
    cache.current.set(url, animation);
    return animation;
  }, []);

  // Where the hands lie when this model sits: measured once, right after it loads.
  useEffect(() => {
    if (!vrm) return undefined;
    let disposed = false;
    seated.current = false;
    loadAnimation(bundledVrmaUrls[SEATED_POSE_CLIP])
      .then((animation) => {
        if (disposed) return;
        const rest = createHandRest(vrm);
        rest.measure(animation.humanoidTracks.rotation);
        handRest.current = rest;
      })
      .catch((error) => console.warn('[avatar] hands on thighs not measured', error));
    return () => {
      disposed = true;
      handRest.current = null;
    };
  }, [loadAnimation, vrm]);

  const stop = useCallback((fadeSeconds = DEFAULT_FADE, onSettled) => {
    if (fadeTimer.current) {
      clearTimeout(fadeTimer.current);
      fadeTimer.current = null;
    }

    const action = currentAction.current;
    if (!action) {
      onSettled?.();
      return;
    }

    seated.current = false;
    action.fadeOut(fadeSeconds);
    currentAction.current = null;

    if (onSettled) {
      fadeTimer.current = setTimeout(onSettled, fadeSeconds * 1000 + 20);
    }
  }, []);

  const play = useCallback(
    async (url, playback = 'loop', onComplete, sequenceGeneration) => {
      if (!vrm || !mixer.current || !url) {
        stop(undefined, onComplete);
        return;
      }

      const generation = sequenceGeneration ?? ++requestGeneration.current;

      try {
        const animation = await loadAnimation(url);
        if (generation !== requestGeneration.current || !mixer.current) return;

        const action = mixer.current.clipAction(createVRMAnimationClip(animation, vrm));
        action.reset();
        configureAnimationAction(action, playback);

        if (playback === 'once' && onComplete) {
          const handleFinished = ({ action: finishedAction }) => {
            if (finishedAction !== action) return;
            // Detach first: a superseded generation used to return early and
            // leave its closure on the mixer for the life of the VRM, which a
            // hotkey interrupting a gesture can now do on every key press.
            mixer.current?.removeEventListener('finished', handleFinished);
            if (generation !== requestGeneration.current) return;
            onComplete();
          };
          mixer.current.addEventListener('finished', handleFinished);
        }

        // The mixer must see the clip's own arms, not the corrected ones.
        handRest.current?.release();
        seated.current = SEATED_CLIPS.has(bundledIdByUrl.get(url));
        crossFadeAnimationActions(currentAction.current, action, DEFAULT_FADE);
        currentAction.current = action;
      } catch (error) {
        console.warn('[avatar] VRMA load failed', error);
        if (generation === requestGeneration.current) {
          onComplete?.();
        }
      }
    },
    [loadAnimation, stop, vrm],
  );

  const cancel = useCallback(() => {
    requestGeneration.current += 1;
    if (fadeTimer.current) {
      clearTimeout(fadeTimer.current);
      fadeTimer.current = null;
    }
    handRest.current?.release();
    seated.current = false;
    currentAction.current?.stop();
    currentAction.current = null;
  }, []);

  const playSequence = useCallback(
    /**
     * @param {import('../lib/sequence').SequenceItem[]} intro
     * @param {import('../lib/sequence').SequenceItem[]} loop
     * @param {(id: string) => string | null} resolveUrl
     * @param {{ onStep?: (step: import('../lib/sequence').SequenceStep) => void,
     *   allowed?: (needs: string) => boolean }} [options] onStep: a clip of the sequence is starting
     */
    (intro, loop, resolveUrl, { onStep, allowed } = {}) => {
      if (!vrm || !mixer.current) return cancel;

      const generation = ++requestGeneration.current;
      const nextStep = createSequence(intro, loop, { playable: (id) => Boolean(resolveUrl(id)), allowed });
      let holdTimer = null;

      const advance = () => {
        if (generation !== requestGeneration.current) return;
        const step = nextStep();
        if (!step) return;

        onStep?.(step);
        // A held clip ends by the timer, or at once if it fails to load: only one of them counts.
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(holdTimer);
          advance();
        };
        if (step.seconds) holdTimer = setTimeout(finish, step.seconds * 1000);
        void play(resolveUrl(step.id), step.seconds ? 'loop' : 'once', finish, generation);
      };

      advance();
      return () => {
        clearTimeout(holdTimer);
        cancel();
      };
    },
    [cancel, play, vrm],
  );

  const returnToRest = useCallback(() => {
    stop(DEFAULT_FADE);
  }, [stop]);

  const update = useCallback((delta) => {
    handRest.current?.release();
    mixer.current?.update(delta);
    handRest.current?.update(delta, seated.current);
  }, []);

  return {
    play,
    playSequence,
    cancel,
    stop,
    returnToRest,
    update,
    isPlaying: () => Boolean(currentAction.current),
  };
}
