import test from "node:test";
import assert from "node:assert/strict";
import { LicenseClient } from "../src/licensing/client.mjs";

test("license client sends the seller's existing activation contract and maps purchased plan", async () => {
  let request;
  const client=new LicenseClient({
    baseUrl:"https://licenses.example/",
    fetchImpl:async (url,options)=>{
      request={url:String(url),body:JSON.parse(options.body)};
      return new Response(JSON.stringify({
        ok:true,license_id:"license-1",customer_label:"Customer A",plan:"studio",
        expires_at:null,max_activations:1,active_activations:1
      }),{status:200,headers:{"content-type":"application/json"}});
    }
  });
  const result=await client.verify("VI-RUSH-"+ "A".repeat(48),"b".repeat(64),true);
  assert.equal(request.url,"https://licenses.example/api/licenses/verify");
  assert.equal(request.body.license_key,"VI-RUSH-"+ "A".repeat(48));
  assert.equal(request.body.installation_id,"b".repeat(64));
  assert.equal(request.body.product_code,"VI-RUSH-FACTORY");
  assert.equal(request.body.product_version,"1.0.0");
  assert.equal(result.ok,true);
  assert.equal(result.plan,"studio");
  assert.equal(result.customer,"Customer A");
});

test("license client rejects seller revocation and does not infer an entitlement", async () => {
  const client=new LicenseClient({
    baseUrl:"https://licenses.example",
    fetchImpl:async()=>new Response(JSON.stringify({ok:false,reason:"license_revoked"}),{status:403})
  });
  const result=await client.verify("VI-RUSH-"+ "B".repeat(48),"c".repeat(64),true);
  assert.deepEqual(result,{ok:false,reason:"license_revoked"});
});
