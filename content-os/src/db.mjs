import pg from "pg";
const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_SIZE || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: process.env.PGSSLMODE === "require" ? { rejectUnauthorized: true } : undefined
});

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS workspaces (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS brands (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      handle TEXT,
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS connectors (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      credentials_cipher TEXT,
      status TEXT NOT NULL DEFAULT 'needs_test',
      last_sync_at TIMESTAMPTZ,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS destinations (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      credentials_cipher TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'needs_test',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS pipelines (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      connector_ids UUID[] NOT NULL DEFAULT '{}',
      destination_ids UUID[] NOT NULL DEFAULT '{}',
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      last_scheduled_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS content_items (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      connector_id UUID REFERENCES connectors(id) ON DELETE SET NULL,
      external_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL,
      media_url TEXT NOT NULL DEFAULT '',
      creator_name TEXT NOT NULL DEFAULT '',
      published_at TIMESTAMPTZ,
      duration_seconds NUMERIC,
      rights_status TEXT NOT NULL DEFAULT 'pending',
      rights_evidence TEXT,
      rights_confirmed_by TEXT,
      rights_confirmed_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'discovered',
      score INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT content_items_workspace_provider_external_id_key UNIQUE (workspace_id, provider, external_id)
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      pipeline_id UUID REFERENCES pipelines(id) ON DELETE SET NULL,
      content_item_id UUID REFERENCES content_items(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      stage TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      output JSONB NOT NULL DEFAULT '{}'::jsonb,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS media_assets (
      id UUID PRIMARY KEY,
      content_item_id UUID REFERENCES content_items(id) ON DELETE CASCADE,
      asset_type TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      public_url TEXT,
      mime_type TEXT,
      size_bytes BIGINT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS publish_results (
      id UUID PRIMARY KEY,
      content_item_id UUID REFERENCES content_items(id) ON DELETE CASCADE,
      destination_id UUID REFERENCES destinations(id) ON DELETE SET NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      external_id TEXT,
      public_url TEXT,
      error TEXT,
      last_job_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(content_item_id, destination_id)
    );
    CREATE TABLE IF NOT EXISTS performance_feedback (
      id UUID PRIMARY KEY,
      workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
      content_item_id UUID REFERENCES content_items(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      views BIGINT NOT NULL DEFAULT 0,
      likes BIGINT NOT NULL DEFAULT 0,
      comments BIGINT NOT NULL DEFAULT 0,
      shares BIGINT NOT NULL DEFAULT 0,
      average_watch_seconds NUMERIC,
      retention_percent NUMERIC,
      notes TEXT NOT NULL DEFAULT '',
      collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_performance_workspace ON performance_feedback(workspace_id, collected_at DESC);
    CREATE INDEX IF NOT EXISTS idx_performance_item ON performance_feedback(content_item_id, platform, collected_at DESC);
    CREATE INDEX IF NOT EXISTS idx_content_workspace_created ON content_items(workspace_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_jobs_workspace_created ON jobs(workspace_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_publish_results_item ON publish_results(content_item_id);
  `);
  const migrationClient = await pool.connect();
  try {
    await migrationClient.query("BEGIN");
    await migrationClient.query("SELECT pg_advisory_xact_lock($1)", [812742061]);
    await migrationClient.query("ALTER TABLE pipelines ADD COLUMN IF NOT EXISTS last_scheduled_at TIMESTAMPTZ");
    await migrationClient.query("ALTER TABLE publish_results ADD COLUMN IF NOT EXISTS last_job_id UUID");
    await migrationClient.query("ALTER TABLE content_items DROP CONSTRAINT IF EXISTS content_items_provider_external_id_key");
    const tenantConstraint = await migrationClient.query(
      "SELECT 1 FROM pg_constraint WHERE conname=$1 AND conrelid='content_items'::regclass",
      ["content_items_workspace_provider_external_id_key"]
    );
    if (!tenantConstraint.rowCount) {
      await migrationClient.query("ALTER TABLE content_items ADD CONSTRAINT content_items_workspace_provider_external_id_key UNIQUE (workspace_id,provider,external_id)");
    }
    await migrationClient.query("COMMIT");
  } catch (error) {
    await migrationClient.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    migrationClient.release();
  }
  await pool.query(
    "INSERT INTO workspaces(id,name,slug) VALUES($1,$2,$3) ON CONFLICT(slug) DO NOTHING",
    ["00000000-0000-4000-8000-000000000001", "Default Workspace", "default"]
  );
}

export async function getDefaultWorkspaceId() {
  const result = await pool.query("SELECT id FROM workspaces WHERE slug='default' LIMIT 1");
  return result.rows[0].id;
}

export async function getSetting(key) {
  const result = await pool.query("SELECT value FROM app_settings WHERE key=$1", [key]);
  return result.rows[0]?.value ?? null;
}

export async function setSetting(key, value) {
  await pool.query(
    "INSERT INTO app_settings(key,value,updated_at) VALUES($1,$2,NOW()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()",
    [key, String(value)]
  );
}
