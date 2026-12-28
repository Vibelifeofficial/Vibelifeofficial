export type RecordingSessionType = 'conference' | 'live' | 'call';

export interface SavedSessionRecording {
  id: string;
  title: string;
  roomId: string;
  sessionType: RecordingSessionType;
  durationSec: number;
  sizeBytes: number;
  mimeType: string;
  participantsCount: number;
  createdAtMs: number;
  blob: Blob;
}

export interface NewSessionRecording {
  id?: string;
  title: string;
  roomId: string;
  sessionType: RecordingSessionType;
  durationSec: number;
  mimeType: string;
  participantsCount: number;
  createdAtMs?: number;
  blob: Blob;
}

const DB_NAME = 'vibelife_recordings_db';
const DB_VERSION = 1;
const STORE_NAME = 'recordings';
const QUOTA_HEADROOM_BYTES = 5 * 1024 * 1024;

export async function checkRecordingStorageQuota(requiredBytes: number): Promise<{
  ok: boolean;
  availableBytes: number | null;
}> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== 'function'
  ) {
    return { ok: true, availableBytes: null };
  }
  try {
    const est = await navigator.storage.estimate();
    if (typeof est.quota === 'number' && typeof est.usage === 'number') {
      const availableBytes = Math.max(0, est.quota - est.usage);
      return {
        ok: requiredBytes + QUOTA_HEADROOM_BYTES <= availableBytes,
        availableBytes,
      };
    }
  } catch {
    // Allow write attempt if browser declines storage estimate
  }
  return { ok: true, availableBytes: null };
}

function openRecordingsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('Local IndexedDB storage is not supported in this browser.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAtMs', 'createdAtMs', { unique: false });
      }
    };

    request.onblocked = () => {
      reject(
        new Error(
          'Local recordings vault is temporarily locked by another open tab. Close other VibeLife tabs and try again.'
        )
      );
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // Ignore close errors during schema upgrade
        }
      };
      resolve(db);
    };
    request.onerror = () =>
      reject(request.error || new Error('Failed to open local recordings vault.'));
  });
}

function makeDbCloser(db: IDBDatabase): () => void {
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    try {
      db.close();
    } catch {
      // Ignore already-closed database errors
    }
  };
}

export async function saveRecordingToVault(
  input: NewSessionRecording
): Promise<SavedSessionRecording> {
  const quota = await checkRecordingStorageQuota(input.blob.size);
  if (!quota.ok) {
    const availLabel =
      quota.availableBytes !== null ? formatRecordingBytes(quota.availableBytes) : 'low space';
    throw new Error(
      `Not enough browser storage to save this recording (${availLabel} available). Delete older recordings or free device space.`
    );
  }

  const db = await openRecordingsDb();
  const closeDb = makeDbCloser(db);
  const record: SavedSessionRecording = {
    id: input.id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: input.title.trim() || 'Vibelife Session Recording',
    roomId: input.roomId,
    sessionType: input.sessionType,
    durationSec: Math.max(1, Math.round(input.durationSec)),
    sizeBytes: input.blob.size,
    mimeType: input.mimeType || input.blob.type || 'video/webm',
    participantsCount: Math.max(1, input.participantsCount),
    createdAtMs: input.createdAtMs ?? Date.now(),
    blob: input.blob,
  };

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishErr = (err: unknown, fallback: string) => {
      closeDb();
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(fallback));
      }
    };

    let tx: IDBTransaction;
    try {
      tx = db.transaction(STORE_NAME, 'readwrite');
    } catch (err) {
      finishErr(err, 'Failed to start recordings vault transaction.');
      return;
    }
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onerror = () => finishErr(req.error, 'Failed to save recording.');
    tx.oncomplete = () => {
      closeDb();
      if (!settled) {
        settled = true;
        resolve(record);
      }
    };
    tx.onerror = () => finishErr(tx.error, 'Failed to commit recording transaction.');
    tx.onabort = () =>
      finishErr(
        tx.error,
        'Recording save was aborted (storage quota may be full or interrupted).'
      );
  });
}

export async function listRecordingsFromVault(): Promise<SavedSessionRecording[]> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return [];
  }
  try {
    const db = await openRecordingsDb();
    const closeDb = makeDbCloser(db);
    return await new Promise<SavedSessionRecording[]>((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown, fallback: string) => {
        closeDb();
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error(fallback));
        }
      };

      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result)
          ? (req.result as SavedSessionRecording[])
          : [];
        rows.sort((a, b) => b.createdAtMs - a.createdAtMs);
        if (!settled) {
          settled = true;
          resolve(rows);
        }
      };
      req.onerror = () => fail(req.error, 'Failed to read recordings.');
      tx.oncomplete = closeDb;
      tx.onerror = () => fail(tx.error, 'Failed to read recordings.');
      tx.onabort = () => fail(tx.error, 'Reading recordings was aborted.');
    });
  } catch {
    return [];
  }
}

export async function deleteRecordingFromVault(id: string): Promise<void> {
  const db = await openRecordingsDb();
  const closeDb = makeDbCloser(db);
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown, fallback: string) => {
      closeDb();
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(fallback));
      }
    };

    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onerror = () => fail(req.error, 'Failed to delete recording.');
    tx.oncomplete = () => {
      closeDb();
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    tx.onerror = () => fail(tx.error, 'Failed to delete recording.');
    tx.onabort = () => fail(tx.error, 'Delete recording transaction was aborted.');
  });
}

export async function clearRecordingsFromVault(): Promise<void> {
  const db = await openRecordingsDb();
  const closeDb = makeDbCloser(db);
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown, fallback: string) => {
      closeDb();
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(fallback));
      }
    };

    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();
    req.onerror = () => fail(req.error, 'Failed to clear recordings.');
    tx.oncomplete = () => {
      closeDb();
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    tx.onerror = () => fail(tx.error, 'Failed to clear recordings.');
    tx.onabort = () => fail(tx.error, 'Clear recordings transaction was aborted.');
  });
}

export function getRecordingExtension(
  mimeType: string
): 'mp4' | 'mov' | 'mkv' | 'ogg' | 'mp3' | 'wav' | 'webm' {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'mp4';
  if (lower.includes('quicktime')) return 'mov';
  if (lower.includes('matroska') || lower.includes('mkv')) return 'mkv';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

export function buildRecordingFileName(
  title: string,
  mimeType: string,
  createdAtMs = Date.now()
): string {
  const ext = getRecordingExtension(mimeType);
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const stamp = new Date(createdAtMs).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  return `${slug || 'vibe-session'}-${stamp}.${ext}`;
}

export function formatRecordingBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
