/**
 * 书镜 · 本地书库
 * 用 IndexedDB 保存上传过的教材文件与阅读进度，全部只存在当前浏览器里。
 * - books  : 元数据 + 阅读位置
 * - files  : 教材原始字节
 * IndexedDB 不可用（隐私模式、老浏览器）时静默降级，不影响正常阅读。
 */

const DB_NAME = "textbook-lens";
const DB_VERSION = 1;
const BOOKS = "books";
const FILES = "files";

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BOOKS)) {
        db.createObjectStore(BOOKS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(FILES)) {
        db.createObjectStore(FILES, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function requestDone(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("transaction aborted"));
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDb();
  if (!db) throw new Error("IndexedDB 不可用");
  const tx = db.transaction(storeName, mode);
  const store = tx.objectStore(storeName);
  const result = fn(store);
  await txDone(tx);
  return result;
}

export function bookIdForFile(file) {
  const key = `${file.name}::${file.size}::${file.lastModified || 0}`;
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
  }
  return `upload-${hash.toString(36)}`;
}

export async function listBooks() {
  try {
    const books = await withStore(BOOKS, "readonly", (store) =>
      requestDone(store.getAll())
    );
    return (books || []).sort(
      (a, b) => (b.lastOpenedAt || b.addedAt || 0) - (a.lastOpenedAt || a.addedAt || 0)
    );
  } catch {
    return [];
  }
}

export async function getBook(id) {
  try {
    return await withStore(BOOKS, "readonly", (store) => requestDone(store.get(id)));
  } catch {
    return null;
  }
}

export async function getBookBuffer(id) {
  try {
    const row = await withStore(FILES, "readonly", (store) =>
      requestDone(store.get(id))
    );
    return row?.buffer || null;
  } catch {
    return null;
  }
}

export async function saveBookFile(id, buffer, meta) {
  const db = await openDb();
  if (!db) throw new Error("IndexedDB 不可用");
  const tx = db.transaction([BOOKS, FILES], "readwrite");
  tx.objectStore(FILES).put({ id, buffer });
  tx.objectStore(BOOKS).put({ ...meta, id });
  await txDone(tx);
}

export async function patchBook(id, patch) {
  const db = await openDb();
  if (!db) throw new Error("IndexedDB 不可用");
  const tx = db.transaction(BOOKS, "readwrite");
  const store = tx.objectStore(BOOKS);
  const getRequest = store.get(id);
  getRequest.onsuccess = () => {
    const existing = getRequest.result;
    if (existing) store.put({ ...existing, ...patch, id });
  };
  await txDone(tx);
}

export async function deleteBook(id) {
  const db = await openDb();
  if (!db) throw new Error("IndexedDB 不可用");
  const tx = db.transaction([BOOKS, FILES], "readwrite");
  tx.objectStore(BOOKS).delete(id);
  tx.objectStore(FILES).delete(id);
  await txDone(tx);
}
