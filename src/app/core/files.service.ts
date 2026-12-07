import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

/** Saves files: a download in the browser, the share sheet on the phone. */
@Injectable({ providedIn: 'root' })
export class FilesService {
  readonly native = Capacitor.isNativePlatform();

  async save(name: string, data: Blob | ArrayBuffer | string, mime: string): Promise<void> {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    if (!this.native) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return;
    }
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const written = await Filesystem.writeFile({
      path: name,
      data: await this.base64(blob),
      directory: Directory.Cache,
    });
    await Share.share({ title: name, files: [written.uri], dialogTitle: `Save or send ${name}` });
  }

  /** Opens the file picker; resolves to the chosen file, or null. */
  pick(accept: string): Promise<File | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    });
  }

  private base64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
}
