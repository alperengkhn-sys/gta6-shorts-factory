import test from "node:test";
import assert from "node:assert/strict";
import { fetchHttpJson } from "../src/connectors/http-json.mjs";

test("custom API adapter maps configured JSON paths", async () => {
  const fakeFetch = async () => new Response(JSON.stringify({
    data: [{ key: "v1", headline: "Demo title", link: "https://source.example/v1", author: "Creator" }]
  }), { status: 200, headers: { "content-type": "application/json" } });
  const items = await fetchHttpJson({
    url: "https://public.example/api/items",
    items_path: "data", id_path: "key", title_path: "headline", url_path: "link", creator_path: "author"
  }, "", fakeFetch);
  assert.equal(items[0].externalId, "v1");
  assert.equal(items[0].title, "Demo title");
  assert.equal(items[0].creatorName, "Creator");
});

test("custom API adapter refuses redirects", async () => {
  const fakeFetch = async () => new Response("", { status: 302, headers: { location: "https://other.example" } });
  await assert.rejects(() => fetchHttpJson({ url: "https://public.example/api" }, "", fakeFetch), /Redirects are blocked/);
});
