// Owns the video stream: only one camera is ever open, and stale requests are discarded.

const VIDEO = { width: { ideal: 2560 }, height: { ideal: 1920 }, frameRate: { ideal: 30 } };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Camera {
  #request = 0;
  track = null;
  facing = 'environment';
  mainId = null;

  constructor(video, onEnded) {
    this.video = video;
    this.onEnded = onEnded;
  }

  /** Opens a camera. Resolves false if a newer request or stop() replaced this one. */
  async open({ facing = this.facing, deviceId, lens = false } = {}) {
    this.stop();
    const request = this.#request;
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera API', 'NotSupportedError');
    const pick = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } };
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...VIDEO, ...pick } });
    const track = stream.getVideoTracks()[0];
    if (request !== this.#request) { track.stop(); return false; }

    this.track = track;
    track.addEventListener('ended', () => { if (this.track === track) { this.stop(); this.onEnded(); } });
    this.video.srcObject = stream;
    try {
      await this.video.play();
    } catch (error) {
      if (request !== this.#request) return false;
      throw error;
    }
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

  /** Opens the camera facing the other way. */
  async flip() {
    const facing = this.facing === 'user' ? 'environment' : 'user';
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

  get capabilities() { return this.track?.getCapabilities?.() ?? {}; }

  async zoom(value) {
    try { await this.track?.applyConstraints({ advanced: [{ zoom: value }] }); return true; } catch { return false; }
  }

  /** Runs `take` with the back light on, always turning it off again. */
  async withTorch(take) {
    const track = this.track;
    try {
      await track.applyConstraints({ advanced: [{ torch: true }] });
      await wait(450); // let auto-exposure settle
      return await take();
    } finally {
      await track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
    }
  }
}
