import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from '../../core/api/api';

export type StudioDraft = { portrait?: string; confirmed?: boolean; job?: string; startedAt?: number };
export const studioJSON = (body: object, signal?: AbortSignal): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
});

export async function readStudioDraft(owner: number): Promise<StudioDraft> {
  const key = `rongxing.studio.${owner}`;
  const raw = Platform.OS === 'web' ? window.sessionStorage.getItem(key) : await SecureStore.getItemAsync(key);
  return raw ? JSON.parse(raw) : {};
}

export async function saveStudioDraft(owner: number, draft: StudioDraft) {
  const key = `rongxing.studio.${owner}`;
  if (Platform.OS === 'web') window.sessionStorage.setItem(key, JSON.stringify(draft));
  else await SecureStore.setItemAsync(key, JSON.stringify(draft));
}

export async function studioAsset(kind: 'portrait' | 'video', id: string, signal: AbortSignal) {
  const response = await api.authorizedResponse('/studio/asset', studioJSON({ kind, id }, signal));
  const mime = kind === 'portrait' ? 'image/png' : 'video/mp4';
  const filename = kind === 'portrait' ? '绒星-宠物形象.png' : '绒星-宠物动作.mp4';
  if (Platform.OS === 'web') {
    const blob = await response.blob();
    if (!blob.size || blob.type !== mime) throw new Error('文件不完整');
    const uri = URL.createObjectURL(blob);
    return { uri, mime, filename, dispose: () => URL.revokeObjectURL(uri) };
  }
  const file = new File(Paths.cache, `${Date.now()}-${filename}`);
  file.create();
  try {
    if (!response.body || response.headers.get('content-type') !== mime) throw new Error('无法读取工作台文件');
    await response.body.pipeTo(file.writableStream(), { signal });
    if (!file.size) throw new Error('文件不完整');
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
  return { uri: file.uri, mime, filename, dispose: () => { if (file.exists) file.delete(); } };
}
