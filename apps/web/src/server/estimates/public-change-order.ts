import "server-only";
import { readPublicEstimateChangeOrder } from "@salesmora/data";
import { database } from "../workspaces/store";
import { configuredEstimateSharingAvailable } from "./sharing-availability";

export async function loadPublicChangeOrder(token: string) {
  if (!configuredEstimateSharingAvailable()) return { state: "unavailable" as const };
  try {
    return await readPublicEstimateChangeOrder(database(), token, "change-order-public-local");
  } catch {
    console.error("Public change order read failed.");
    return { state: "unavailable" as const };
  }
}
