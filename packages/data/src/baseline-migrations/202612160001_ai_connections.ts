import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.alterTable('workspaceMemberships', table => {
    table.boolean('aiConnectionsEnabled').notNullable().defaultTo(false);
  });

  // Active connections only. A disconnect removes the row and all device grants.
  await db.schema.createTable('aiConnections', table => {
    table.uuid('id').primary().defaultTo(db.fn.uuid());
    table.uuid('workspaceId').notNullable();
    table.text('userId').notNullable();
    table.text('application').notNullable();
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.foreign(['workspaceId', 'userId']).references(['workspaceId', 'userId'])
      .inTable('workspaceMemberships').onDelete('CASCADE');
    table.check("application IN ('claude', 'chatgpt', 'codex')");
    table.unique(['workspaceId', 'userId', 'application']);
    table.unique(['id', 'userId']);
  });

  // Frozen Better Auth JWT and OAuth provider 1.7.7 schema. Keep migrations independent
  // of the installed provider. All provider IDs are text except the consent reference.
  await db.schema.createTable('jwks', table => {
    table.text('id').primary();
    table.text('publicKey').notNullable();
    table.text('privateKey').notNullable();
    table.timestamp('createdAt', { useTz: true }).notNullable();
    table.timestamp('expiresAt', { useTz: true });
    table.text('alg');
    table.text('crv');
  });
  await db.schema.createTable('oauthClient', table => {
    table.text('id').primary();
    table.text('clientId').notNullable().unique();
    table.text('userId').references('id').inTable('users').onDelete('CASCADE').index();
    table.jsonb('redirectUris').notNullable();
    for (const key of ['clientSecret', 'clientDiscoveryId', 'subjectType', 'name', 'uri', 'icon', 'tos',
      'policy', 'softwareId', 'softwareVersion', 'softwareStatement', 'backchannelLogoutUri',
      'tokenEndpointAuthMethod', 'applicationType', 'jwks', 'jwksUri', 'referenceId']) table.text(key);
    for (const key of ['disabled', 'skipConsent', 'enableEndSession', 'backchannelLogoutSessionRequired',
      'requirePKCE', 'dpopBoundAccessTokens']) table.boolean(key);
    for (const key of ['scopes', 'clientCredentialsScopes', 'contacts', 'postLogoutRedirectUris',
      'grantTypes', 'responseTypes', 'metadata']) table.jsonb(key);
    table.timestamp('createdAt', { useTz: true });
    table.timestamp('updatedAt', { useTz: true });
  });
  await db.schema.createTable('oauthResource', table => {
    table.text('id').primary();
    table.text('identifier').notNullable().unique();
    table.text('name').notNullable();
    table.integer('accessTokenTtl');
    table.integer('refreshTokenTtl');
    table.integer('policyVersion');
    table.text('signingAlgorithm');
    table.text('signingKeyId');
    table.jsonb('allowedScopes');
    table.jsonb('customClaims');
    table.jsonb('metadata');
    table.boolean('dpopBoundAccessTokensRequired');
    table.boolean('disabled');
    table.timestamp('createdAt', { useTz: true });
    table.timestamp('updatedAt', { useTz: true });
  });
  await db.schema.createTable('oauthClientResource', table => {
    table.text('id').primary();
    table.text('clientId').notNullable().references('clientId').inTable('oauthClient').onDelete('CASCADE');
    table.text('resourceId').notNullable().references('identifier').inTable('oauthResource').onDelete('CASCADE').index();
    table.unique(['clientId', 'resourceId']);
    table.jsonb('metadata');
    table.timestamp('createdAt', { useTz: true });
  });
  for (const name of ['oauthConsent', 'oauthRefreshToken', 'oauthAccessToken']) {
    await db.schema.createTable(name, table => {
      table.text('id').primary();
      table.text('clientId').notNullable().references('clientId').inTable('oauthClient').onDelete('CASCADE').index();
      table.text('userId').notNullable().references('id').inTable('users').onDelete('CASCADE').index();
      // Require a real connection for this user even on renewal. No machine-only grants.
      table.uuid('referenceId').notNullable().index();
      table.foreign(['referenceId', 'userId']).references(['id', 'userId']).inTable('aiConnections').onDelete('CASCADE');
      table.jsonb('resources');
      table.jsonb('requestedUserInfoClaims');
      table.jsonb('scopes').notNullable();
      table.timestamp('createdAt', { useTz: true }).notNullable();
      if (name === 'oauthConsent') {
        table.timestamp('updatedAt', { useTz: true }).notNullable();
        return;
      }
      table.text('token').notNullable().unique();
      table.text('sessionId').references('id').inTable('sessions').onDelete('SET NULL').index();
      table.text('authorizationCodeId').index();
      table.timestamp('expiresAt', { useTz: true }).notNullable();
      table.timestamp('revoked', { useTz: true });
      table.jsonb('confirmation');
      if (name === 'oauthRefreshToken') {
        table.timestamp('rotatedAt', { useTz: true });
        table.text('rotationReplayResponse');
        table.timestamp('rotationReplayExpiresAt', { useTz: true });
        table.timestamp('authTime', { useTz: true });
      } else {
        table.text('refreshId').references('id').inTable('oauthRefreshToken').onDelete('CASCADE').index();
      }
    });
  }
  await db.schema.createTable('oauthClientAssertion', table => {
    table.text('id').primary();
    table.timestamp('expiresAt', { useTz: true }).notNullable().index();
  });

  // Override inherited default grants immediately, including on an existing installation.
  const roles = await db('pg_roles').whereIn('rolname',
    ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck('rolname');
  for (const table of ['aiConnections', 'jwks', 'oauthClient', 'oauthResource', 'oauthClientResource',
    'oauthConsent', 'oauthRefreshToken', 'oauthAccessToken', 'oauthClientAssertion']) {
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
    for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
    if (roles.includes('salesmora_web')) {
      await db.raw('GRANT SELECT, INSERT, UPDATE, DELETE ON ?? TO salesmora_web', [table]);
    }
  }
}

export async function down() {
  throw new Error('AI connection storage is a forward-only migration.');
}
