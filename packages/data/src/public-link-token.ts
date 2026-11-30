import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { publicLinkTokenSchema } from "@salesmora/contracts";
import {
  decryptFile,
  deserializeDekEnvelope,
  deserializeFileCiphertext,
  encryptFile,
  serializeDekEnvelope,
  serializeFileCiphertext,
} from "./files/encryption";

export function publicLinkTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function newPublicLinkToken() {
  const token = randomBytes(32).toString("base64url");
  const envelope = encryptFile(Buffer.from(token, "utf8"));
  return {
    token,
    tokenHash: publicLinkTokenHash(token),
    encryptedToken: Buffer.concat([
      serializeDekEnvelope(envelope),
      serializeFileCiphertext(envelope),
    ]).toString("base64"),
  };
}

/** Recover plaintext only at an authorized copy or delivery boundary. */
export function recoverPublicLinkToken(encrypted: string, expectedHash: string) {
  const bytes = Buffer.from(encrypted, "base64");
  if (bytes.length < 96 || !/^[0-9a-f]{64}$/.test(expectedHash)) {
    throw new Error("The customer link cannot be recovered.");
  }
  const { plaintext } = decryptFile({
    ...deserializeDekEnvelope(bytes.subarray(0, 64)),
    ...deserializeFileCiphertext(bytes.subarray(64)),
  });
  const token = publicLinkTokenSchema.parse(plaintext.toString("utf8"));
  if (!timingSafeEqual(
    Buffer.from(publicLinkTokenHash(token), "hex"),
    Buffer.from(expectedHash, "hex"),
  )) {
    throw new Error("The customer link cannot be verified.");
  }
  return token;
}
