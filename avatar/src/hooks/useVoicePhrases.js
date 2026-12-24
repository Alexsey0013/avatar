import { useCallback, useEffect, useRef, useState } from 'react';
import { getLibraryApi } from '../lib/desktopMode';
import { findPhrases, pickPhrase } from '../lib/voicePhrases';
import { useAudioAnalyser } from './useAudioAnalyser';

/** The recordings are even and close, so the mouth needs no user setting here. */
const MOUTH_SENSITIVITY = 3;

/**
 * Says ready-made phrases. The app plays them itself, rather than some script
 * outside, because the mouth follows the level measured right here.
 *
 * A phrase asked for while another one sounds waits for its end; of several
 * waiting ones only the last is said.
 *
 * @param {Object} args
 * @param {import('../lib/voicePhrases').VoicePhrase[]} args.phrases
 * @param {boolean} args.enabled
 * @param {number} args.volume 0–1
 */
export function useVoicePhrases({ phrases, enabled, volume }) {
  const [playing, setPlaying] = useState(false);
  // Measured before the volume: a quiet phrase still opens the mouth fully.
  const { attach, level, levelRef, speaking } = useAudioAnalyser(playing, MOUTH_SENSITIVITY);

  const contextRef = useRef(null);
  const gainRef = useRef(null);
  const sourceRef = useRef(null);
  const busyRef = useRef(false);
  const nextRef = useRef(null);
  const lastRef = useRef({});
  const optionsRef = useRef({ phrases, enabled, volume });

  useEffect(() => {
    optionsRef.current = { phrases, enabled, volume };
    if (gainRef.current) gainRef.current.gain.value = volume;
  }, [phrases, enabled, volume]);

  const playOnce = useCallback(
    async (query) => {
      const { phrases: all, volume: loudness } = optionsRef.current;
      const name = pickPhrase(
        findPhrases(all.map((entry) => entry.name), query),
        lastRef.current[query],
      );
      const entry = all.find((candidate) => candidate.name === name);
      const api = getLibraryApi();
      if (!entry || !api) return;
      lastRef.current[query] = name;

      if (!contextRef.current) {
        contextRef.current = new AudioContext();
        gainRef.current = contextRef.current.createGain();
        gainRef.current.connect(contextRef.current.destination);
      }
      const context = contextRef.current;
      gainRef.current.gain.value = loudness;
      const buffer = await context.decodeAudioData(await api.readFile(entry.id));
      await context.resume();
      if (!optionsRef.current.enabled) return;

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(gainRef.current);
      attach(source, context);
      sourceRef.current = source;
      setPlaying(true);
      await new Promise((resolve) => {
        source.onended = resolve;
        source.start();
      });
      sourceRef.current = null;
      source.disconnect();
    },
    [attach],
  );

  const say = useCallback(
    async (query) => {
      if (!optionsRef.current.enabled) return;
      nextRef.current = query;
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        while (nextRef.current !== null) {
          const current = nextRef.current;
          nextRef.current = null;
          try {
            await playOnce(current);
          } catch (error) {
            // A deleted or broken recording: stay silent, keep the rest working.
            console.warn('Voice phrase failed:', error);
          }
        }
      } finally {
        busyRef.current = false;
        setPlaying(false);
        // An idle context would keep the sound device awake.
        void contextRef.current?.suspend().catch(() => {});
      }
    },
    [playOnce],
  );

  const stop = useCallback(() => {
    nextRef.current = null;
    sourceRef.current?.stop();
  }, []);

  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);

  useEffect(
    () => () => {
      stop();
      void contextRef.current?.close().catch(() => {});
      contextRef.current = null;
    },
    [stop],
  );

  return { say, stop, playing, level, levelRef, speaking };
}
