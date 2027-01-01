// Owns the video stream: only one camera is ever open, and stale requests are discarded.
import type { Facing } from '../shared/media.ts';

const VIDEO = { width: { ideal: 2560 }, height: { ideal: 1920 }, frameRate: { ideal: 30 } };
/** Camera features that browsers have but TypeScript doesn't know yet. */
interface Capabilities extends MediaTrackCapabilities { zoom?: { min: number; max: number }; torch?: boolean; focusMode?: string[]; whiteBalanceMode?: string[] }
type Settings = Record<string, unknown>;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class Camera {
  #request = 0;
  #settings: Settings = {}; // zoom, light and focus asked for so far
  track: MediaStreamTrack | null = null;
  facing: Facing = 'environment';
  mainId: string | undefined;
  video: HTMLVideoElement;
  onEnded: () => void;

  constructor(video: HTMLVideoElement, onEnded: () => void) {
    this.video = video;
    this.onEnded = onEnded;
  }

  /** Opens a camera. Resolves false if a newer request or stop() replaced this one. */
  async open({ facing = this.facing, deviceId, lens = false }: { facing?: Facing; deviceId?: string; lens?: boolean } = {}) {
    this.stop();
    const request = this.#request;
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera API', 'NotSupportedError');
    const pick = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } };
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...VIDEO, ...pick } });
    const track = stream.getVideoTracks()[0];
    if (request !== this.#request) { track.stop(); return false; }

    this.track = track;
    this.#settings = {};
    track.addEventListener('ended', () => { if (this.track === track) { this.stop(); this.onEnded(); } });
    this.video.srcObject = stream;
    try {
      await this.video.play();
    } catch (error) {
      if (request !== this.#request) return false;
      throw error;
    }
    await this.#autoColor(track);
    const devices = await this.devices();
    if (request !== this.#request) return false;
    if (!lens) {
      const settings = track.getSettings();
      // A lone camera that doesn't say which way it faces is almost always a webcam.
      this.facing = settings.facingMode === 'user' || settings.facingMode === 'environment'
        ? settings.facingMode : devices.length === 1 ? 'user' : facing;
      this.mainId = settings.deviceId;
    }
    return true;
  }

  /** Cameras normally balance color themselves; this fixes one left on a manual setting. */
  async #autoColor(track: MediaStreamTrack) {
    if (!(track.getCapabilities?.() as Capabilities | undefined)?.whiteBalanceMode?.includes?.('continuous')) return;
    if ((track.getSettings() as Settings).whiteBalanceMode === 'continuous') return;
    await this.#apply({ whiteBalanceMode: 'continuous' }).catch(() => {});
  }

  /** Opens the camera facing the other way. */
  async flip() {
    const facing: Facing = this.facing === 'user' ? 'environment' : 'user';
    // Webcams don't report a direction, so facingMode alone could reopen the same one.
    const reported = this.track?.getSettings().facingMode;
    const other = reported ? null : (await this.devices()).find((d) => d.deviceId !== this.mainId);
    return this.open({ facing, deviceId: other?.deviceId });
  }

  stop() {
    this.#request++;
    this.track?.stop();
    this.track = null;
    this.video.srcObject = null;
  }

  async devices() {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    } catch { return []; }
  }

  get capabilities() { return (this.track?.getCapabilities?.() ?? {}) as Capabilities; }

  /** Constraints replace earlier ones, so everything asked for so far is sent each time. */
  async #apply(change: Settings) {
    const before = this.#settings;
    const settings = { ...before, ...change };
    for (const key of Object.keys(settings)) if (settings[key] === undefined) delete settings[key];
    this.#settings = settings;
    try {
      await this.track?.applyConstraints({ advanced: [settings as MediaTrackConstraintSet] });
    } catch (error) {
      if (this.#settings === settings) this.#settings = before;
      throw error;
    }
  }

  async torch(on: boolean) {
    try { await this.#apply({ torch: on }); } catch { /* the light just stays as it is */ }
  }

  async zoom(value: number) {
    try { await this.#apply({ zoom: value }); return true; } catch { return false; }
  }

  /**
   * Focuses on a point (0–1 across the video), or goes back to automatic without one.
   * Few browsers allow this; elsewhere it does nothing.
   */
  async focus(point: { x: number; y: number } | null) {
    const modes = this.capabilities.focusMode;
    if (!modes?.includes?.('single-shot') || !modes.includes('continuous')) return;
    if (!(navigator.mediaDevices.getSupportedConstraints() as Settings).pointsOfInterest) return;
    const focus = point ? { pointsOfInterest: [point], focusMode: 'single-shot' } : { pointsOfInterest: undefined, focusMode: 'continuous' };
    await this.#apply(focus).catch(() => {});
  }

  /** Runs `take` with the back light on, always turning it off again. */
  async withTorch<T>(take: () => Promise<T>) {
    try {
      await this.#apply({ torch: true });
      await wait(450); // let auto-exposure settle
      return await take();
    } finally {
      await this.torch(false);
    }
  }
}
