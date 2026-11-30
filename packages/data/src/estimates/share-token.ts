import {
  newPublicLinkToken,
  publicLinkTokenHash,
  recoverPublicLinkToken,
} from "../public-link-token";

export const estimateTokenHash = publicLinkTokenHash;
export function newEstimateShareToken() {
  const generated = newPublicLinkToken();
  return { tokenHash: generated.tokenHash, encryptedToken: generated.encryptedToken };
}
export const recoverEstimateShareToken = recoverPublicLinkToken;
