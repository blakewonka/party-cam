// Records the preview canvas, so videos have the same zoom, brightness and mirroring as the screen.

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

export type Recording = ReturnType<typeof record>;

export const canRecord = () => !!globalThis.MediaRecorder && !!HTMLCanvasElement.prototype.captureStream;

/**
 * Starts at once; `mic` is an audio stream, or null to record without sound.
 * `onInterrupted` runs if the browser ends the recording by itself; stop() still returns what there is.
 */
export function record(canvas: HTMLCanvasElement, mic: MediaStream | null, onInterrupted: () => void) {
  const picture = canvas.captureStream(30);
  const stream = new MediaStream([...picture.getVideoTracks(), ...(mic?.getAudioTracks() ?? [])]);
  const recorder = new MediaRecorder(stream, {
    mimeType: TYPES.find((type) => MediaRecorder.isTypeSupported(type)), videoBitsPerSecond: 8_000_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  let stopping = false, endedAt: number | undefined;
  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      endedAt ??= Date.now();
      resolve();
      if (!stopping) onInterrupted();
    };
  });
  recorder.start(1000);
  const startedAt = Date.now();
  // Keep the phone from locking itself; browsers without this just carry on.
  const awake = navigator.wakeLock?.request('screen').catch(() => null);

  return {
    startedAt,
    async stop() {
      stopping = true;
      endedAt ??= Date.now();
      if (recorder.state !== 'inactive') recorder.stop();
      await done;
      for (const track of [...stream.getTracks(), ...picture.getTracks()]) track.stop();
      awake?.then((lock) => lock?.release()).catch(() => {});
      return { duration: endedAt - startedAt, blob: new Blob(chunks, { type: recorder.mimeType.split(';')[0] }) };
    },
  };
}
