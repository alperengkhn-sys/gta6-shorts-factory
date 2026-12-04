function numeric(value) {
  const parsed=Number(value);
  return Number.isFinite(parsed)?parsed:null;
}

function rational(value) {
  const [numerator,denominator]=String(value||"").split("/").map(Number);
  if(!Number.isFinite(numerator)||!Number.isFinite(denominator)||denominator===0)return null;
  return numerator/denominator;
}

export function validateRenderedProbe(probe, options = {}) {
  const streams=Array.isArray(probe?.streams)?probe.streams:[];
  const video=streams.find(stream=>stream.codec_type==="video");
  const audio=streams.find(stream=>stream.codec_type==="audio")||null;
  if(!video)throw new Error("Rendered file has no video stream.");
  const width=Number(video.width||0),height=Number(video.height||0);
  if(width!==Number(options.width||1080)||height!==Number(options.height||1920)) {
    throw new Error("Rendered video dimensions are invalid; expected 1080x1920.");
  }
  if(String(video.codec_name||"").toLowerCase()!=="h264")throw new Error("Rendered video must use H.264 encoding.");
  const frameRate=rational(video.avg_frame_rate)||rational(video.r_frame_rate);
  if(frameRate===null||frameRate<23||frameRate>60)throw new Error("Rendered frame rate is outside the supported 23–60 fps range.");
  const duration=numeric(probe?.format?.duration);
  if(duration===null||duration<1||duration>90)throw new Error("Rendered duration must be between 1 and 90 seconds.");
  if(audio){
    if(String(audio.codec_name||"").toLowerCase()!=="aac")throw new Error("Rendered audio must use AAC encoding.");
    if(Number(audio.sample_rate||0)!==48000)throw new Error("Rendered audio must use a 48 kHz sample rate.");
  }
  return {
    width,height,videoCodec:"h264",audioCodec:audio?"aac":null,
    sampleRate:audio?48000:null,frameRate:Number(frameRate.toFixed(3)),
    durationSeconds:Number(duration.toFixed(3)),hasAudio:Boolean(audio)
  };
}
