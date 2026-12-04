import test from "node:test";
import assert from "node:assert/strict";
import { fetchTikTokPostStatus, publishTikTok } from "../src/publishing/tiktok.mjs";

test("TikTok status client reports published and failed outcomes", async () => {
  const fakeFetch=async()=>new Response(JSON.stringify({
    data:{status:"PUBLISH_COMPLETE",publicaly_available_post_id:["123456789"]},
    error:{code:"ok",message:""}
  }),{status:200,headers:{"content-type":"application/json"}});
  const result=await fetchTikTokPostStatus({access_token:"test-token"},"publish-123",fakeFetch);
  assert.equal(result.status,"PUBLISH_COMPLETE");
  assert.deepEqual(result.postIds,["123456789"]);
});

test("TikTok Direct Post refuses posting without explicit user consent", async () => {
  await assert.rejects(()=>publishTikTok({
    videoUrl:"https://media.example.com/video.mp4",
    title:"Test",
    privacyLevel:"SELF_ONLY",
    userConsent:false,
    credentials:{access_token:"test-token",verified_url_prefix:"https://media.example.com/"}
  }),/explicit user consent/i);
});

test("unaudited TikTok app cannot post publicly", async () => {
  let initCalled=false;
  const fakeFetch=async (url)=>{
    if(String(url).includes("creator_info"))return new Response(JSON.stringify({data:{privacy_level_options:["SELF_ONLY","PUBLIC_TO_EVERYONE"]},error:{code:"ok"}}),{status:200});
    initCalled=true;
    return new Response(JSON.stringify({data:{publish_id:"test"} ,error:{code:"ok"}}),{status:200});
  };
  await assert.rejects(()=>publishTikTok({
    videoUrl:"https://media.example.com/video.mp4",
    title:"Test",
    privacyLevel:"PUBLIC_TO_EVERYONE",
    userConsent:true,
    tiktokOriginalContentConfirmed:true,
    appAudited:false,
    fetchImpl:fakeFetch,
    credentials:{access_token:"test-token",verified_url_prefix:"https://media.example.com/"}
  }),/not audited/i);
  assert.equal(initCalled,false);
});

test("TikTok Direct Post refuses content without creator ownership or explicit licensing confirmation", async () => {
  let apiCalled=false;
  const fakeFetch=async()=>{apiCalled=true;return new Response(JSON.stringify({data:{privacy_level_options:["SELF_ONLY"]},error:{code:"ok"}}),{status:200});};
  await assert.rejects(()=>publishTikTok({
    videoUrl:"https://media.example.com/video.mp4",
    title:"Test",
    privacyLevel:"SELF_ONLY",
    userConsent:true,
    tiktokOriginalContentConfirmed:false,
    credentials:{access_token:"test-token",verified_url_prefix:"https://media.example.com/"},
    fetchImpl:fakeFetch
  }),/original content you created or content you are explicitly licensed/i);
  assert.equal(apiCalled,false);
});
