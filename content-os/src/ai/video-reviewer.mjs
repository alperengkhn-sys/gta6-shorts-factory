export function buildFrameTimestamps(durationSeconds, requestedCount = 12) {
  const duration=Number(durationSeconds);
  if(!Number.isFinite(duration)||duration<=0)throw new Error("Source duration must be positive for frame sampling.");
  const count=Math.max(3,Math.min(16,Math.floor(Number(requestedCount)||12)));
  if(duration<=1)return [0];
  return Array.from({length:count},(_,index)=>{
    const time=index===count-1?Math.max(0,duration-0.25):duration*index/(count-1);
    return Number(time.toFixed(2));
  });
}

function parseJsonContent(raw) {
  const cleaned=String(raw||"").replace(/^\s*\x60\x60\x60(?:json)?/i,"").replace(/\x60\x60\x60\s*$/,"").trim();
  try { return JSON.parse(cleaned); }
  catch { throw new Error("Video vision review returned invalid JSON."); }
}

export function normalizeVideoReview(payload,durationSeconds) {
  const total=Number(durationSeconds);
  if(!Number.isFinite(total)||total<1)throw new Error("Video duration is invalid for vision review.");
  const start=Number(payload?.startSeconds);
  const length=Number(payload?.durationSeconds);
  const score=Number(payload?.score);
  if(!Number.isFinite(start)||!Number.isFinite(length)||!Number.isFinite(score)) {
    throw new Error("Video vision review omitted start, duration or score.");
  }
  const safeStart=Math.max(0,Math.min(Math.max(0,total-1),start));
  const safeLength=Math.max(1,Math.min(60,Math.max(20,length),total-safeStart));
  if(safeLength<1)throw new Error("Video vision review did not produce a usable time range.");
  return {
    startSeconds:Number(safeStart.toFixed(2)),
    durationSeconds:Number(safeLength.toFixed(2)),
    score:Math.max(0,Math.min(100,Math.round(score))),
    reason:String(payload.reason||"").slice(0,1000),
    hook:String(payload.hook||"").slice(0,180),
    needsHumanReview:payload.needsHumanReview!==false,
    analysisMode:"sampled_frame_vision"
  };
}

export async function reviewVideoFrames(frames,options={}) {
  const apiKey=String(options.apiKey||"").trim();
  const baseUrl=String(options.baseUrl||"").replace(/\/+$/,"");
  const model=String(options.model||"").trim();
  const duration=Number(options.durationSeconds);
  if(!apiKey||!baseUrl||!model)return null;
  if(!Array.isArray(frames)||frames.length<3||frames.length>16) {
    throw new Error("Video vision review requires between 3 and 16 sampled frames.");
  }
  const content=[{
    type:"text",
    text:JSON.stringify({
      task:"Choose one genuinely interesting, self-contained short-form segment using only the sampled video frames and their timestamps. Do not invent sounds, quotes, speech, actions between frames or events that are not visible. Prefer clear action, surprising visual change, emotional reaction or a visually understandable moment. Return JSON only.",
      output:{
        startSeconds:"number within the source duration",
        durationSeconds:"number from 20 to 60 seconds (or the remaining source duration if shorter)",
        score:"integer 0-100 based on visual clarity, action and short-form interest",
        reason:"brief evidence-based reason referencing the visible samples",
        hook:"short truthful opening hook or empty string",
        needsHumanReview:"boolean"
      },
      sourceDurationSeconds:duration,
      samples:frames.map((frame,index)=>({index,timestampSeconds:Number(frame.timestampSeconds)||0}))
    })
  }];
  for(const frame of frames){
    const data=String(frame.base64||"");
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw new Error("A sampled video frame was not valid base64 data.");
    content.push({
      type:"image_url",
      image_url:{url:"data:image/jpeg;base64,"+data,detail:"low"}
    });
  }
  const endpoint=baseUrl.endsWith("/chat/completions")?baseUrl:baseUrl+"/chat/completions";
  const fetchImpl=options.fetchImpl||fetch;
  const response=await fetchImpl(endpoint,{
    method:"POST",
    headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json"},
    body:JSON.stringify({
      model,
      temperature:0.1,
      response_format:{type:"json_object"},
      messages:[{role:"system",content:"You are a conservative short-form video visual editor. Only use what can be inferred from supplied sampled frames. Never claim to have heard audio or read speech."},{role:"user",content}]
    }),
    signal:AbortSignal.timeout(90000)
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error("Video vision provider returned HTTP "+response.status+".");
  const raw=data.choices?.[0]?.message?.content;
  if(!raw)throw new Error("Video vision provider returned no review.");
  return normalizeVideoReview(parseJsonContent(raw),duration);
}
