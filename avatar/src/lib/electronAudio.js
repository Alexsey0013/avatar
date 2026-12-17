import { getDesktopApi } from './desktopMode';

const APP_AUDIO_SAMPLE_RATE = 48000;
const APP_AUDIO_CHANNELS = 2;
const APP_AUDIO_BYTES_PER_FRAME = 2 * APP_AUDIO_CHANNELS;

/**
 * Audio of only the picked window's app (Windows process loopback, see
 * electron/process-audio.cjs). The main process sends 16-bit stereo PCM; it is
 * written into a generated track, so lip sync gets an ordinary MediaStream.
 *
 * @param {string} sourceId desktopCapturer id, e.g. `window:132538:0`
 * @returns {Promise<{ stream: MediaStream, stop: () => void } | { fallbackReason: string }>}
 */
export async function captureAppAudio(sourceId) {
  const desktop = getDesktopApi();
  if (!desktop?.startProcessAudio || typeof MediaStreamTrackGenerator !== 'function') {
    return { fallbackReason: 'unsupported-runtime' };
  }

  const generator = new MediaStreamTrackGenerator({ kind: 'audio' });
  const writer = generator.writable.getWriter();
  let nextTimestamp = 0;

  const unsubscribe = desktop.onProcessAudioChunk((chunk) => {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    const frames = Math.floor(bytes.byteLength / APP_AUDIO_BYTES_PER_FRAME);
    if (frames === 0) return;
    // Silent stretches send nothing, so keep timestamps on the wall clock.
    const timestamp = Math.max(nextTimestamp, performance.now() * 1000);
    nextTimestamp = timestamp + (frames * 1_000_000) / APP_AUDIO_SAMPLE_RATE;
    const audioData = new AudioData({
      format: 's16',
      sampleRate: APP_AUDIO_SAMPLE_RATE,
      numberOfChannels: APP_AUDIO_CHANNELS,
      numberOfFrames: frames,
      timestamp,
      data: bytes.slice(0, frames * APP_AUDIO_BYTES_PER_FRAME),
    });
    writer.write(audioData).catch(() => audioData.close());
  });

  const stop = () => {
    unsubscribe();
    void desktop.stopProcessAudio();
    writer.close().catch(() => {});
    generator.stop();
  };

  const result = await desktop.startProcessAudio(sourceId);
  if (!result?.ok) {
    stop();
    return { fallbackReason: result?.reason ?? 'unknown' };
  }

  return { stream: new MediaStream([generator]), stop };
}

/**
 * Capture audio from a specific desktop/window source (Electron).
 * On Windows Chromium returns whole-system loopback audio here, not the
 * window's own audio; prefer captureAppAudio and use this as the fallback.
 * @param {string} sourceId
 */
export async function captureDesktopSource(sourceId) {
  if (!sourceId) {
    throw new Error('No window or screen selected.');
  }

  return navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: sourceId,
      },
    },
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: sourceId,
      },
    },
  });
}

/** System loopback via Chromium display capture (Electron handler supplies loopback audio). */
export async function captureSystemLoopback() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: true,
    video: true,
  });

  for (const track of stream.getVideoTracks()) {
    track.stop();
  }

  if (stream.getAudioTracks().length === 0) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    throw new Error('No system audio track available. Try picking a specific window instead.');
  }

  return stream;
}

/** @param {MediaStream} stream */
export function stopMediaStream(stream) {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}
