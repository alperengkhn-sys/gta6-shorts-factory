import test from "node:test";
import assert from "node:assert/strict";
import { validateAutomationSettings } from "../src/pipeline/automation-policy.mjs";

const attested={id:"source-1",config:{rights_attestation:{confirmed:true,evidence:"license-ref-123"}}};

test("automatic render requires rights evidence on every selected source",()=>{
  const result=validateAutomationSettings({
    connectors:[attested,{id:"source-2",config:{}}],
    settings:{auto_render:true,minimum_score:55,max_duration_seconds:60}
  });
  assert.equal(result.ok,false);
  assert.deepEqual(result.errors[0],{code:"source_rights_attestation_required",connectorIds:["source-2"]});
});

test("automatic publishing requires render, explicit consent and selected destinations",()=>{
  const settings={auto_render:true,auto_publish:true,auto_publish_confirmed:true,minimum_score:55,max_duration_seconds:60};
  const ok=validateAutomationSettings({connectors:[attested],destinations:[{id:"youtube-1",platform:"youtube"}],settings});
  assert.equal(ok.ok,true);
  assert.equal(ok.normalized.auto_publish,true);
  assert.equal(validateAutomationSettings({connectors:[attested],settings}).ok,false);
  assert.equal(validateAutomationSettings({connectors:[attested],destinations:[{platform:"youtube"}],settings:{...settings,auto_render:false}}).ok,false);
});

test("TikTok automatic publishing requires its separate creator-rights confirmation",()=>{
  const result=validateAutomationSettings({
    connectors:[attested],
    destinations:[{id:"tiktok-1",platform:"tiktok"}],
    settings:{auto_render:true,auto_publish:true,auto_publish_confirmed:true}
  });
  assert.equal(result.ok,false);
  assert.ok(result.errors.some(error=>error.code==="tiktok_original_content_confirmation_required"));
});

test("pipeline quality and duration settings are bounded",()=>{
  assert.equal(validateAutomationSettings({settings:{minimum_score:101}}).ok,false);
  assert.equal(validateAutomationSettings({settings:{max_duration_seconds:5}}).ok,false);
  const result=validateAutomationSettings({settings:{minimum_score:40,max_duration_seconds:85}});
  assert.equal(result.ok,true);
  assert.equal(result.normalized.minimum_score,40);
  assert.equal(result.normalized.max_duration_seconds,85);
});
