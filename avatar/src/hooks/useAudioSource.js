import { useCallback, useEffect, useRef, useState } from 'react';
import { formatAudioCaptureError } from '../lib/audioCaptureCopy';
import { getDesktopApi } from '../lib/desktopMode';
import { captureAppAudio, captureDesktopSource, captureSystemLoopback } from '../lib/electronAudio';
import { resolveWindowSourceId } from '../lib/windowSource';
import { useAudioAnalyser } from './useAudioAnalyser';

/**
 * @param {'none' | 'microphone' | 'tab' | 'file' | 'system' | 'window'} sourceId
 * @param {File | null} [audioFile]
 * @param {{
 *   windowSourceId?: string | null,
 *   windowSourceName?: string | null,
 *   sensitivity?: number,
 *   onWindowSourceResolved?: (id: string) => void,
 * }} [options]
 */
export function useAudioSource(sourceId, audioFile = null, options = {}) {
  const {
    windowSourceId = null,
    windowSourceName = null,
    sensitivity = 1,
    onWindowSourceResolved,
  } = options;
  const onWindowSourceResolvedRef = useRef(onWindowSourceResolved);
  onWindowSourceResolvedRef.current = onWindowSourceResolved;
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  /** 'app' = only the picked window's app; 'system' = fell back to all PC audio. */
  const [windowCaptureScope, setWindowCaptureScope] = useState(null);
  const stopAppAudioRef = useRef(null);
  const audioContextRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const audioElementRef = useRef(null);
  const enabled = sourceId !== 'none';

  const { attach, detach, level, levelRef, speaking } = useAudioAnalyser(enabled, sensitivity);

  const cleanup = useCallback(async () => {
    detach();

    if (stopAppAudioRef.current) {
      stopAppAudioRef.current();
      stopAppAudioRef.current = null;
    }

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // already disconnected
      }
      sourceNodeRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (audioElementRef.current) {
      audioElementRef.current.pause();
      audioElementRef.current.src = '';
      audioElementRef.current = null;
    }

    if (audioContextRef.current) {
      try {
        await audioContextRef.current.close();
      } catch {
        // ignore close race
      }
      audioContextRef.current = null;
    }
  }, [detach]);

  const start = useCallback(async () => {
    await cleanup();
    setError(null);
    setWindowCaptureScope(null);

    if (sourceId === 'none') {
      setStatus('idle');
      return;
    }

    setStatus('starting');

    try {
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;

      let stream;

      if (sourceId === 'microphone') {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } else if (sourceId === 'tab') {
        stream = await navigator.mediaDevices.getDisplayMedia({
          audio: true,
          video: true,
        });
        for (const track of stream.getVideoTracks()) {
          track.stop();
        }
      } else if (sourceId === 'system') {
        stream = await captureSystemLoopback();
      } else if (sourceId === 'window') {
        // The saved id goes stale when the app restarts; find it again by title.
        let windowId = windowSourceId;
        const desktopApi = getDesktopApi();
        if (windowSourceName && desktopApi?.getDesktopSources) {
          const sources = await desktopApi.getDesktopSources(['window', 'screen']);
          windowId = resolveWindowSourceId(sources, windowSourceId, windowSourceName);
        }
        if (!windowId) {
          setStatus('awaiting-window');
          await audioContext.close();
          audioContextRef.current = null;
          return;
        }
        if (windowId !== windowSourceId) {
          // Save the new id; the next start keeps it because it is now current.
          onWindowSourceResolvedRef.current?.(windowId);
        }
        const appAudio = await captureAppAudio(windowId);
        if (appAudio.stream) {
          stream = appAudio.stream;
          stopAppAudioRef.current = appAudio.stop;
          setWindowCaptureScope('app');
        } else {
          // Could not isolate the app: this hears the whole PC, and the panel says so.
          stream = await captureDesktopSource(windowId);
          for (const track of stream.getVideoTracks()) {
            track.stop();
          }
          setWindowCaptureScope('system');
        }
      } else if (sourceId === 'file') {
        if (!audioFile) {
          setStatus('awaiting-file');
          await audioContext.close();
          audioContextRef.current = null;
          return;
        }
        const objectUrl = URL.createObjectURL(audioFile);
        const audio = new Audio(objectUrl);
        audio.crossOrigin = 'anonymous';
        audio.loop = true;
        audioElementRef.current = audio;
        await audio.play();
        const source = audioContext.createMediaElementSource(audio);
        sourceNodeRef.current = source;
        attach(source, audioContext, { monitor: true });

        if (audioContext.state === 'suspended') {
          await audioContext.resume();
        }

        setStatus('active');
        return;
      } else {
        throw new Error('Unknown audio source.');
      }

      if (!stream || stream.getAudioTracks().length === 0) {
        throw new Error('No audio track available from the selected source.');
      }

      mediaStreamRef.current = stream;
      const source = audioContext.createMediaStreamSource(stream);
      sourceNodeRef.current = source;
      attach(source, audioContext, { monitor: false });

      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }

      setStatus('active');
    } catch (cause) {
      setError(formatAudioCaptureError(cause));
      setStatus('error');
      await cleanup();
    }
  }, [attach, audioFile, cleanup, sourceId, windowSourceId, windowSourceName]);

  useEffect(() => {
    void start();
    return () => {
      void cleanup();
    };
  }, [cleanup, start]);

  return {
    level,
    levelRef,
    speaking,
    status,
    error,
    windowCaptureScope,
    restart: start,
  };
}
