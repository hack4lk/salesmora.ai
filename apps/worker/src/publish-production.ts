import { publishKnowledge } from './publish-knowledge.js';

void publishKnowledge('production', process.argv.slice(2)).catch(() => {
  console.error(JSON.stringify({ event: 'knowledge.publication_failed' }));
  process.exitCode = 1;
});
