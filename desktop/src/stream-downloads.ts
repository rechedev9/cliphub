import * as fs from 'node:fs';

const STREAM_VIDEO_PATH = /^\/api\/streams\/[0-9a-f-]{36}\/renders\/[a-zA-Z0-9_-]+\/videos\/[a-zA-Z0-9._-]+$/;

/** Only completed downloads initiated by Studio may be revealed. Renderer input is never a path. */
export class StreamDownloads {
  private readonly paths = new Map<string, string>();
  key(value: unknown, origin: string | null): string | null {
    if (typeof value !== 'string' || value.length > 4096 || !origin) return null;
    try {
      const url = new URL(value);
      if (url.origin !== origin || url.username || url.password || url.hash) return null;
      if (!STREAM_VIDEO_PATH.test(url.pathname)) return null;
      return url.href;
    } catch {
      return null;
    }
  }
  completed(url: string, path: string): void {
    this.paths.delete(url);
    this.paths.set(url, path);
    if (this.paths.size > 100) this.paths.delete(this.paths.keys().next().value!);
  }
  savedPath(url: string): string | undefined {
    return this.paths.get(url);
  }
  handle(request: { value: unknown; webOrigin: string | null; reveal: (file: string) => void }): boolean {
    const { value } = request;
    if (typeof value !== 'object' || value === null || !('action' in value) || !('url' in value)) return false;
    if (value.action !== 'status' && value.action !== 'reveal') return false;
    const key = this.key(value.url, request.webOrigin);
    const savedPath = key ? this.savedPath(key) : undefined;
    if (!savedPath || !fs.existsSync(savedPath)) return false;
    if (value.action === 'reveal') request.reveal(savedPath);
    return true;
  }
}
