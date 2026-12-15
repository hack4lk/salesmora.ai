import { loadCorpus } from '@salesmora/data/knowledge-ingestion';
import { createDatabase, createOpenAIEmbedder, createAIUsageRecorder, ingestArticle, retireMissingArticles } from '@salesmora/data';
import { publicationTarget, type KnowledgeEnvironment } from './publication-target.js';
import { publicationMode, publicationPlan } from './publication-plan.js';

export async function publishKnowledge(environment: KnowledgeEnvironment, args: readonly string[], env: NodeJS.ProcessEnv = process.env) {
  const databaseURL = publicationTarget(env, environment);
  const articles = await loadCorpus();
  const plan = publicationPlan(articles);
  const mode = publicationMode(args, plan.digest);
  if (mode === 'preview') { console.log(JSON.stringify({ event: 'knowledge.preview', ...plan })); return; }
  if (!env.OPENAI_API_KEY?.trim()) throw Error(`${environment} embedding credentials are missing.`);
  const db = createDatabase(databaseURL);
  const deadline = AbortSignal.timeout(10 * 60_000);
  const lockName = `${environment}-help-publication`;
  let connection: Awaited<ReturnType<typeof db.client.acquireConnection>> | undefined;
  let locked = false;
  try {
    connection = await db.client.acquireConnection();
    const lock = await db.raw('SELECT pg_try_advisory_lock(hashtext(?)) AS locked', [lockName]).connection(connection);
    locked = lock.rows[0]?.locked === true;
    if (!locked) throw Error('A knowledge publication is already running.');
    const embedder = createOpenAIEmbedder(env.OPENAI_API_KEY, undefined, { recorder: createAIUsageRecorder(db), phase: 'corpus_embedding' });
    const bounded = { ...embedder, embed: (texts: string[], signal?: AbortSignal) => embedder.embed(texts, signal ? AbortSignal.any([deadline, signal]) : deadline) };
    let published = 0, unchanged = 0;
    for (const article of articles) {
      deadline.throwIfAborted();
      const result = await ingestArticle(db, article, bounded);
      if (result.status === 'superseded') throw Error('Corpus changed during publication.');
      if (result.status === 'published') published++; else unchanged++;
    }
    await retireMissingArticles(db, articles.map(article => article.slug));
    console.log(JSON.stringify({ event: 'knowledge.published', ...plan, published, unchanged }));
  } finally {
    try {
      if (connection && locked) await db.raw('SELECT pg_advisory_unlock(hashtext(?))', [lockName]).connection(connection);
    } finally {
      try { if (connection) await db.client.releaseConnection(connection); }
      finally { await db.destroy(); }
    }
  }
}
