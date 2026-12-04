import test from "node:test";
import assert from "node:assert/strict";
import { reviewMetadata } from "../src/ai/reviewer.mjs";

test("AI review is explicitly disabled when credentials are absent", async () => {
  assert.equal(await reviewMetadata({ title:"Test" }, {}), null);
});

test("AI review validates and normalizes structured output", async () => {
  const fakeFetch = async () => new Response(JSON.stringify({
    choices:[{message:{content:JSON.stringify({score:150,reason:"Clear source title",hook:"A clear moment",title:"A factual title",description:"A factual summary",tags:["GTA"],needsHumanReview:true})}}]
  }), {status:200,headers:{"content-type":"application/json"}});
  const result = await reviewMetadata({title:"Game moment"}, {apiKey:"x",baseUrl:"https://ai.example/v1",model:"test",fetchImpl:fakeFetch});
  assert.equal(result.score, 100);
  assert.equal(result.analysisMode, "metadata_only");
  assert.equal(result.needsHumanReview, true);
});
