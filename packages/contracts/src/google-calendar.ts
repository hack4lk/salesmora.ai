import { z } from 'zod';

const destination = z.string().min(1).max(1024);
export const googleCalendarSettingsCommand = z.union([
  z.object({ type: z.enum(['disable', 'disconnect']) }).strict(),
  z.object({ type: z.enum(['enable', 'save', 'test']), values: z.object({ destinationId: destination }).strict() }).strict(),
]);
export const googleCalendarVisitCommand = z.object({
  workspaceId: z.uuid(), revision: z.string().regex(/^[a-f0-9]{64}$/), connectionRevision: z.uuid(),
}).strict();
export const googleCalendarEventUrlSchema = z.string().refine(value => {
  try {
    const url = new URL(value);
    return ['https://calendar.google.com', 'https://www.google.com'].includes(url.origin) && !url.username && !url.password &&
      /^\/calendar\/(?:u\/\d+\/)?(?:r\/)?event(?:\/[^/]+)?$/.test(url.pathname);
  } catch { return false; }
});
export const googleCalendarVisitResult = z.object({ eventUrl: googleCalendarEventUrlSchema });
