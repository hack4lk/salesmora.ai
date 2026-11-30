"use client";

import { pendingInvoiceRecoverySchema, type PendingInvoiceRecovery } from "@salesmora/contracts";

export type InvoiceRecoveryIdentity = { userId: string; workspaceId: string };
export type PendingInvoiceSubmission = PendingInvoiceRecovery;

const databaseName = "salesmora-invoice-recovery";
const storeName = "submissions";
const channelName = "salesmora-invoice-recovery";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(new Error("Invoice recovery storage is blocked.")); };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

function key(record: PendingInvoiceSubmission): IDBValidKey[] {
  return [record.userId, record.input.workspaceId, record.input.submissionId];
}

function notify() {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage("changed");
    channel.close();
  } catch (error) {
    console.warn("Invoice recovery notifications are unavailable; refresh on focus remains active.", error);
  }
}

export function subscribeToInvoiceRecovery(refresh: () => void): () => void {
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") channel = new BroadcastChannel(channelName);
  } catch (error) {
    console.warn("Invoice recovery notifications are unavailable; refresh on focus remains active.", error);
  }
  if (channel) channel.onmessage = refresh;
  window.addEventListener("focus", refresh);
  return () => { channel?.close(); window.removeEventListener("focus", refresh); };
}

export async function listPendingInvoices(identity: InvoiceRecoveryIdentity): Promise<PendingInvoiceSubmission[]> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const range = IDBKeyRange.bound([identity.userId, identity.workspaceId, ""], [identity.userId, identity.workspaceId, "\uffff"]);
      const store = tx.objectStore(storeName);
      const request = store.getAll(range);
      const keys = store.getAllKeys(range);
      tx.oncomplete = () => {
        try {
          resolve(request.result.map((value: unknown, index: number) => {
            const record = pendingInvoiceRecoverySchema.parse(value);
            if (record.userId !== identity.userId || record.input.workspaceId !== identity.workspaceId ||
                JSON.stringify(keys.result[index]) !== JSON.stringify(key(record))) {
              throw new Error("Invoice recovery identity mismatch.");
            }
            return record;
          }));
        } catch (error) { reject(error); }
      };
      tx.onabort = () => reject(tx.error ?? new Error("Invoice recovery read failed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice recovery read failed."));
    });
  } finally { db.close(); }
}

export async function savePendingInvoice(record: PendingInvoiceSubmission): Promise<void> {
  const validated = pendingInvoiceRecoverySchema.parse(record);
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).add(validated, key(validated));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Invoice recovery write failed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice recovery write failed."));
    });
  } finally { db.close(); }
  notify();
}

export async function removePendingInvoice(record: PendingInvoiceSubmission): Promise<void> {
  const validated = pendingInvoiceRecoverySchema.parse(record);
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const request = store.get(key(validated));
      request.onsuccess = () => {
        if (request.result === undefined) return;
        const existing = pendingInvoiceRecoverySchema.safeParse(request.result);
        if (!existing.success || JSON.stringify(existing.data) !== JSON.stringify(validated)) {
          tx.abort();
          return;
        }
        store.delete(key(validated));
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Invoice recovery record changed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice recovery removal failed."));
    });
  } finally { db.close(); }
  notify();
}
