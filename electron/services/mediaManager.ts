import { app, net, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const MEDIA_SCHEME = 'console-media';

const SUPPORTED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp']);

class MediaManager {
  private mediaDir = '';

  init(): void {
    this.mediaDir = path.join(app.getPath('userData'), 'media');
    fs.mkdirSync(this.mediaDir, { recursive: true });
  }

  getMediaDir(): string {
    if (!this.mediaDir) this.init();
    return this.mediaDir;
  }

  registerProtocol(): void {
    protocol.handle(MEDIA_SCHEME, async (request) => {
      try {
        const parsed = new URL(request.url);
        const rawName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
        const safeName = path.basename(rawName);
        const fullPath = path.join(this.getMediaDir(), safeName);

        if (!fs.existsSync(fullPath)) {
          return new Response('Media not found', { status: 404 });
        }

        return net.fetch(pathToFileURL(fullPath).toString());
      } catch (err) {
        console.error('[MediaManager] Protocol error:', err);
        return new Response('Invalid media request', { status: 400 });
      }
    });
  }

  /**
   * Saves a raw image Buffer (e.g., downloaded from the internet) into the persistent
   * media cache using a SHA-256 content hash and returns its console-media:// URL.
   */
  importImageBuffer(
    buffer: Buffer,
    ext: string = '.jpg',
    prefix: 'cover' | 'hero' | 'auto' = 'auto'
  ): { url: string; fileName: string } | null {
    try {
      if (!buffer || buffer.length < 512) return null;
      const cleanExt = SUPPORTED_EXTS.has(ext.toLowerCase()) ? ext.toLowerCase() : '.jpg';
      const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
      const fileName = `${prefix}_${hash}${cleanExt}`;
      const destPath = path.join(this.getMediaDir(), fileName);

      if (!fs.existsSync(destPath)) {
        fs.writeFileSync(destPath, buffer);
      }

      return {
        fileName,
        url: `${MEDIA_SCHEME}://local/${encodeURIComponent(fileName)}`,
      };
    } catch (err) {
      console.error('[MediaManager] Failed saving image buffer:', err);
      return null;
    }
  }

  /**
   * Copies a local image file into the app's persistent media cache directory
   * using a SHA-256 content hash so duplicate imports don't waste disk space.
   */
  importImage(sourcePath: string, prefix: 'cover' | 'hero' | 'auto' = 'auto'): {
    url: string;
    fileName: string;
  } | null {
    try {
      if (!sourcePath || !fs.existsSync(sourcePath)) return null;
      const ext = path.extname(sourcePath).toLowerCase() || '.jpg';
      if (!SUPPORTED_EXTS.has(ext)) return null;

      const buffer = fs.readFileSync(sourcePath);
      return this.importImageBuffer(buffer, ext, prefix);
    } catch (err) {
      console.error(`[MediaManager] Failed to import image ${sourcePath}:`, err);
      return null;
    }
  }
}

export const mediaManager = new MediaManager();
