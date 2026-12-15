import { publicationTarget } from './publication-target.js';

export function stagingTarget(env: NodeJS.ProcessEnv) {
  return publicationTarget(env, 'staging');
}
