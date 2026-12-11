// Phone app (Android and iPhone): saving and sharing go through the phone, not a browser download.
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Media } from '@capacitor-community/media';

export const isNative = () => Capacitor.isNativePlatform();

const toBase64 = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** Write the file into the app's own cache; returns its file:// address. */
async function toCache(b: Blob, name: string): Promise<string> {
  const { uri } = await Filesystem.writeFile({ path: name, data: await toBase64(b), directory: Directory.Cache });
  return uri;
}

/** Videos go to the phone's gallery, in a "Nour" album. Anything else opens the share menu so it can be saved to Files. */
export async function nativeSave(b: Blob, name: string): Promise<void> {
  const uri = await toCache(b, name);
  if (!b.type.startsWith('video')) {
    await Share.share({ title: name, files: [uri] });
    return;
  }
  // iPhone: add straight to Photos (asks only to add, never to see the library)
  if (Capacitor.getPlatform() === 'ios') {
    await Media.saveVideo({ path: uri });
    return;
  }
  let album = (await Media.getAlbums()).albums.find((a) => a.name === 'Nour');
  if (!album) {
    await Media.createAlbum({ name: 'Nour' });
    album = (await Media.getAlbums()).albums.find((a) => a.name === 'Nour');
  }
  await Media.saveVideo({ path: uri, albumIdentifier: album?.identifier });
}

/** The phone's share menu (WhatsApp, Instagram, Files…). */
export async function nativeShare(b: Blob, name: string, text?: string): Promise<void> {
  await Share.share({ title: name, text, files: [await toCache(b, name)] });
}
