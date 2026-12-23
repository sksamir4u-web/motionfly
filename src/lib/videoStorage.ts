const DB_NAME = 'motionfly_videos_v1';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;
const MAX_STORED_VIDEOS = 10;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024; // 150 MB local browser cache cap
const MAX_MEMORY_ENTRIES = 3;

export interface StoredVideoEntry {
  id: string;
  blob: Blob;
  title: string;
  format: 'mp4' | 'webm';
  durationMs: number;
  sizeBytes: number;
  savedAt: number;
}

// Session memory fallback so My Videos Download/Play still works immediately
// even if IndexedDB is blocked (private/incognito browsing or low storage quota).
const memoryCache = new Map<string, StoredVideoEntry>();

function putMemoryEntry(entry: StoredVideoEntry) {
  memoryCache.delete(entry.id);
  memoryCache.set(entry.id, entry);
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
    else break;
  }
}

function notifyVideoSaved(id: string) {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mf:video-saved', { detail: { id } }));
  }
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openVideoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

async function pruneOldEntries(db: IDBDatabase): Promise<void> {
  const all = await new Promise<Array<Pick<StoredVideoEntry, 'id' | 'sizeBytes' | 'savedAt'>>>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = ((req.result || []) as StoredVideoEntry[]).map((r) => ({
        id: r.id,
        sizeBytes: r.sizeBytes || r.blob?.size || 0,
        savedAt: r.savedAt || 0,
      }));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });

  all.sort((a, b) => b.savedAt - a.savedAt);
  let totalBytes = 0;
  const idsToDelete: string[] = [];
  all.forEach((item, idx) => {
    totalBytes += item.sizeBytes;
    if (idx >= MAX_STORED_VIDEOS || totalBytes > MAX_TOTAL_BYTES) {
      idsToDelete.push(item.id);
    }
  });

  if (idsToDelete.length === 0) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    idsToDelete.forEach((id) => store.delete(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/**
 * Stores a rendered video Blob locally (in-memory + IndexedDB) so users can re-download
 * or replay it from My Videos on this device without using cloud storage quota.
 */
export async function saveVideoBlob(
  id: string,
  blob: Blob,
  meta: { title: string; format: 'mp4' | 'webm'; durationMs: number }
): Promise<boolean> {
  if (!id || !blob || blob.size < 1024) return false;
  const entry: StoredVideoEntry = {
    id,
    blob,
    title: meta.title.slice(0, 100) || 'MotionFly AI Video',
    format: meta.format,
    durationMs: Math.max(0, Math.round(meta.durationMs || 0)),
    sizeBytes: blob.size,
    savedAt: Date.now(),
  };

  putMemoryEntry(entry);

  if (!isIndexedDbAvailable()) {
    notifyVideoSaved(id);
    return true;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await pruneOldEntries(db);
    notifyVideoSaved(id);
    return true;
  } catch {
    notifyVideoSaved(id);
    return true;
  } finally {
    db?.close();
  }
}

export async function getVideoBlob(id: string): Promise<StoredVideoEntry | null> {
  if (!id) return null;
  const cached = memoryCache.get(id);
  if (cached) return cached;
  if (!isIndexedDbAvailable()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDb();
    const found = await new Promise<StoredVideoEntry | null>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredVideoEntry) || null);
      req.onerror = () => resolve(null);
    });
    if (found) putMemoryEntry(found);
    return found;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function listStoredVideoIds(): Promise<Set<string>> {
  const result = new Set<string>(memoryCache.keys());
  if (!isIndexedDbAvailable()) return result;
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDb();
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    keys.forEach((k) => result.add(String(k)));
    return result;
  } catch {
    return result;
  } finally {
    db?.close();
  }
}

export async function deleteVideoBlob(id: string): Promise<void> {
  if (!id) return;
  memoryCache.delete(id);
  if (!isIndexedDbAvailable()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDb();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage cleanup errors
  } finally {
    db?.close();
  }
}
