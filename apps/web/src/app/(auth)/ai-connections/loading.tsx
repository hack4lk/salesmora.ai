import { AIConnectionsPage } from '../../../features/ai-connections/ai-connections-page/ai-connections-page';
export default function Loading() {
  return (
    <main className="p-6">
      <AIConnectionsPage state="loading" />
    </main>
  );
}
