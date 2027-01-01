// What the camera, the dashboard and the server all agree on.

export const MAX_PHOTO_BYTES = 25e6;
export const MAX_VIDEO_BYTES = 500e6; // about 8 minutes
export const MAX_THUMB_BYTES = 500e3;
export const MAX_NAME_LENGTH = 40;

export type Facing = 'user' | 'environment';
export type MediaType = 'image/jpeg' | 'video/mp4' | 'video/webm';
export const EXTENSIONS: Record<MediaType, string> = { 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'video/webm': 'webm' };

/** Sent as JSON ahead of the thumbnail and the file. */
export interface UploadInfo {
  createdAt: number; facing: Facing; type: MediaType; width: number; height: number;
  duration: number | null; guest: string; thumbSize: number; size: number;
}

/** One photo or video as the dashboard sees it. */
export interface HostItem {
  id: string; guest: string; createdAt: number; type: MediaType;
  width: number; height: number; duration: number | null; size: number;
}

export const isVideoType = (type: string) => type.startsWith('video/');
export const maxBytes = (type: string) => (isVideoType(type) ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES);

export function mediaName({ createdAt, id, type }: { createdAt: number; id: string; type: string }) {
  const d = new Date(createdAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const extension = EXTENSIONS[type as MediaType] ?? 'jpg';
  return `party-cam-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${id.slice(0, 4)}.${extension}`;
}

export function formatDuration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1e6) return `${Math.ceil(bytes / 1000)} KB`;
  return bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}
