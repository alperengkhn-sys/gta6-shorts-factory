import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, initDb, getDefaultWorkspaceId } from "../src/db.mjs";

test("PostgreSQL migrations initialize idempotently and isolate source deduplication by workspace", { skip: !process.env.DATABASE_URL }, async () => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL must point to the CI PostgreSQL service");
  const workspaceA = randomUUID();
  const workspaceB = randomUUID();
  const slugA = "integration-a-" + workspaceA.slice(0,8);
  const slugB = "integration-b-" + workspaceB.slice(0,8);
  const itemA = randomUUID();
  const itemB = randomUUID();
  try {
    await initDb();
    await initDb();
    const defaultWorkspace = await getDefaultWorkspaceId();
    assert.ok(defaultWorkspace);
    await pool.query("INSERT INTO workspaces(id,name,slug) VALUES($1,$2,$3),($4,$5,$6)", [
      workspaceA,"Integration A",slugA,workspaceB,"Integration B",slugB
    ]);
    const insert = (id, workspace) => pool.query(
      "INSERT INTO content_items(id,workspace_id,external_id,provider,title,source_url) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(workspace_id,provider,external_id) DO NOTHING RETURNING id",
      [id,workspace,"same-provider-id","integration","Test source","https://example.com/video"]
    );
    assert.equal((await insert(itemA,workspaceA)).rowCount,1);
    assert.equal((await insert(itemB,workspaceB)).rowCount,1);
    assert.equal((await insert(randomUUID(),workspaceA)).rowCount,0);
    const total = await pool.query("SELECT COUNT(*)::int AS n FROM content_items WHERE external_id=$1 AND provider=$2",["same-provider-id","integration"]);
    assert.equal(total.rows[0].n,2);
  } finally {
    await pool.query("DELETE FROM workspaces WHERE id=ANY($1::uuid[])",[[workspaceA,workspaceB]]).catch(()=>{});
    await pool.end();
  }
});
