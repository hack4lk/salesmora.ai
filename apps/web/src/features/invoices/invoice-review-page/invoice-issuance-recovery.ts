"use client";

import { pendingInvoiceIssuanceSchema, type PendingInvoiceIssuance } from "@salesmora/contracts";
import type { InvoiceRecoveryIdentity } from "../invoice-draft-editor/invoice-draft-recovery";

const databaseName = "salesmora-invoice-issuance-recovery";
const storeName = "submissions";
const channelName = "salesmora-invoice-issuance-recovery";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(new Error("Invoice issuance recovery storage is blocked.")); };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

function key(identity: InvoiceRecoveryIdentity, invoiceId: string): IDBValidKey[] {
  return [identity.userId, identity.workspaceId, invoiceId];
}

function notify() {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage("changed");
    channel.close();
  } catch (error) {
    console.warn("Invoice issuance recovery notifications are unavailable; refresh on focus remains active.", error);
  }
}

export function subscribeToIssuanceRecovery(refresh: () => void): () => void {
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") channel = new BroadcastChannel(channelName);
  } catch (error) {
    console.warn("Invoice issuance recovery notifications are unavailable; refresh on focus remains active.", error);
  }
  if (channel) channel.onmessage = refresh;
  window.addEventListener("focus", refresh);
  return () => { channel?.close(); window.removeEventListener("focus", refresh); };
}

export async function readPendingIssuance(identity: InvoiceRecoveryIdentity, invoiceId: string): Promise<PendingInvoiceIssuance | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const request = tx.objectStore(storeName).get(key(identity, invoiceId));
      tx.oncomplete = () => {
        try {
          if (request.result === undefined) { resolve(null); return; }
          const record = pendingInvoiceIssuanceSchema.parse(request.result);
          if (record.userId !== identity.userId || record.input.workspaceId !== identity.workspaceId ||
              record.input.invoiceId !== invoiceId) throw new Error("Invoice issuance recovery identity mismatch.");
          resolve(record);
        } catch (error) { reject(error); }
      };
      tx.onabort = () => reject(tx.error ?? new Error("Invoice issuance recovery read failed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice issuance recovery read failed."));
    });
  } finally { db.close(); }
}

export async function listPendingIssuances(identity: InvoiceRecoveryIdentity): Promise<PendingInvoiceIssuance[]> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const range = IDBKeyRange.bound([identity.userId, identity.workspaceId, ""], [identity.userId, identity.workspaceId, "\uffff"]);
      const store = tx.objectStore(storeName);
      const records = store.getAll(range), keys = store.getAllKeys(range);
      tx.oncomplete = () => {
        try {
          resolve(records.result.map((value: unknown, index: number) => {
            const record = pendingInvoiceIssuanceSchema.parse(value);
            if (record.userId !== identity.userId || record.input.workspaceId !== identity.workspaceId ||
                JSON.stringify(keys.result[index]) !== JSON.stringify(key(identity, record.input.invoiceId))) {
              throw new Error("Invoice issuance recovery identity mismatch.");
            }
            return record;
          }));
        } catch (error) { reject(error); }
      };
      tx.onabort = () => reject(tx.error ?? new Error("Invoice issuance recovery read failed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice issuance recovery read failed."));
    });
  } finally { db.close(); }
}

export async function savePendingIssuance(record: PendingInvoiceIssuance): Promise<void> {
  const validated = pendingInvoiceIssuanceSchema.parse(record);
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).add(validated, key({ userId: validated.userId, workspaceId: validated.input.workspaceId }, validated.input.invoiceId));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Invoice issuance recovery write failed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice issuance recovery write failed."));
    });
  } finally { db.close(); }
  notify();
}

export async function removePendingIssuance(record: PendingInvoiceIssuance): Promise<void> {
  const validated = pendingInvoiceIssuanceSchema.parse(record);
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const recordKey = key({ userId: validated.userId, workspaceId: validated.input.workspaceId }, validated.input.invoiceId);
      const request = store.get(recordKey);
      request.onsuccess = () => {
        if (request.result === undefined) return;
        const existing = pendingInvoiceIssuanceSchema.safeParse(request.result);
        if (!existing.success || JSON.stringify(existing.data) !== JSON.stringify(validated)) {
          tx.abort();
          return;
        }
        store.delete(recordKey);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Invoice issuance recovery record changed."));
      tx.onerror = () => reject(tx.error ?? new Error("Invoice issuance recovery removal failed."));
    });
  } finally { db.close(); }
  notify();
}
