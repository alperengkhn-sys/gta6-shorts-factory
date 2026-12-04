import test from "node:test";
import assert from "node:assert/strict";
import { validateRenderedProbe } from "../src/media/quality.mjs";

const valid={
  format:{duration:"42.5"},
  streams:[
    {codec_type:"video",codec_name:"h264",width:1080,height:1920,avg_frame_rate:"30/1"},
    {codec_type:"audio",codec_name:"aac",sample_rate:"48000"}
  ]
};

test("render quality gate accepts vertical H.264/AAC 48 kHz output",()=>{
  assert.deepEqual(validateRenderedProbe(valid),{
    width:1080,height:1920,videoCodec:"h264",audioCodec:"aac",
    sampleRate:48000,frameRate:30,durationSeconds:42.5,hasAudio:true
  });
});

test("render quality gate rejects wrong dimensions, codec and duration",()=>{
  assert.throws(()=>validateRenderedProbe({...valid,streams:[{...valid.streams[0],width:1920}]}),/dimensions/);
  assert.throws(()=>validateRenderedProbe({...valid,streams:[{...valid.streams[0],codec_name:"vp9"}]}),/H.264/);
  assert.throws(()=>validateRenderedProbe({...valid,format:{duration:"120"}}),/duration/);
});
