import { NextResponse } from 'next/server';
import { googleCalendarVisitCommand } from '@salesmora/contracts';
import { GoogleCalendarProviderError } from '@salesmora/data/integrations/google-calendar';
import { calendarHeaders, calendarRequest } from '../../../../../server/calendar/http';
import { exportVisitToGoogleCalendar } from '../../../../../server/integrations/google-calendar';

export async function POST(request: Request, route: { params: Promise<{ visitId: string }> }) {
  const { visitId } = await route.params;
  return calendarRequest(request, async (identity, body) => {
    const { revision, connectionRevision } = googleCalendarVisitCommand.parse(body);
    let eventUrl: string | null;
    try { eventUrl = await exportVisitToGoogleCalendar(identity, visitId, revision, connectionRevision); }
    catch (error) {
      if (error instanceof GoogleCalendarProviderError && [401, 403, 404].includes(error.status ?? 0)) {
        return NextResponse.json({ code: 'google-calendar-access', error: 'Google Calendar access needs attention.' }, { status: 422, headers: calendarHeaders });
      }
      throw error;
    }
    if (!eventUrl) return NextResponse.json({ error: 'The visit or Google Calendar setup changed. Refresh and try again.' }, { status: 409, headers: calendarHeaders });
    return NextResponse.json({ eventUrl }, { headers: calendarHeaders });
  }, true);
}
