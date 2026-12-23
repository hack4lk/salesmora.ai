'use client';
import { AIConnectionsPage } from '../../../features/ai-connections/ai-connections-page/ai-connections-page';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="p-6">
      <AIConnectionsPage state="error" retry={reset} />
    </main>
  );
}
