import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { transaction } from "./database";
import { initialDB, type DB } from "./social";

const pathname = "samemove/social-v1.json";
export type Snapshot = { state: DB; version: string | null };
export type StateStore = {
  load(): Promise<Snapshot>;
  // False means a concurrent writer won; no changes were committed.
  save(state: DB, version: string | null): Promise<boolean>;
};

const blobStore: StateStore = {
  async load() {
    const result = await get(pathname, { access: "private", useCache: false });
    if (!result) return { state: initialDB(), version: null };
    if (result.statusCode !== 200) throw new Error("Could not read demo state.");
    const stored = await new Response(result.stream).json();
    // Reject corrupt snapshots instead of replacing them with empty state.
    if (!stored || Object.keys(initialDB()).some((key) => !Array.isArray(stored[key])))
      throw new Error("Invalid demo state.");
    return { state: stored as DB, version: result.blob.etag };
  },
  async save(state, version) {
    const body = JSON.stringify(state);
    if (Buffer.byteLength(body) > 5_000_000)
      throw new Error("Demo storage is full. Remove unused challenges.");
    try {
      await put(pathname, body, {
        access: "private",
        addRandomSuffix: false,
        contentType: "application/json",
        allowOverwrite: version !== null,
        ...(version !== null ? { ifMatch: version } : {}),
      });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      // Two first-time writers can race to create the same path. Only retry
      // if a fresh read proves that another writer created it.
      if (version === null && (await blobStore.load()).version !== null)
        return false;
      throw error;
    }
  },
};

/** Optimistic transaction: a failed CAS reruns business logic against fresh state. */
export async function snapshotTransaction<T>(
  store: StateStore,
  fn: (db: DB) => T,
  writeable = true,
): Promise<T> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { state, version } = await store.load();
    const value = fn(state);
    if (!writeable || await store.save(state, version)) return value;
    await new Promise((resolve) => setTimeout(resolve, 15 + Math.random() * 60));
  }
  throw new Error("SameMove is busy. Please try again.");
}

export async function socialTransaction<T>(
  fn: (db: DB) => T,
  writeable = true,
): Promise<T> {
  if (process.env.SAMEMOVE_STORAGE === "blob") {
    if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID)
      throw new Error("Private demo storage is not configured.");
    return snapshotTransaction(blobStore, fn, writeable);
  }
  // Never silently store data on an ephemeral serverless filesystem.
  if (process.env.VERCEL === "1")
    throw new Error("Set SAMEMOVE_STORAGE=blob and connect a private Blob store.");
  return transaction(fn, writeable);
}
