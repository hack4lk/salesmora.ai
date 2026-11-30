import { z } from "zod";

export const publicLinkTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
