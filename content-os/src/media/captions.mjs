import { readFile, stat } from "node:fs/promises";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

function assTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const whole = Math.floor(safe % 60);
  const centiseconds = Math.floor((safe - Math.floor(safe)) * 100);
  return String(hours).padStart(1,"0") + ":" + String(minutes).padStart(2,"0") + ":" +
    String(whole).padStart(2,"0") + "." + String(centiseconds).padStart(2,"0");
}

function safeText(value) {
  return String(value || "").replace(/[{}]/g, "").replace(/\\/g, "").replace(/[\r\n]+/g," ").trim();
}

function normalizeWords(transcript) {
  if (Array.isArray(transcript.words) && transcript.words.length) {
    return transcript.words.map(item => ({
      start:Math.max(0,Number(item.start)||0),
      end:Math.max(0,Number(item.end)||0),
      text:safeText(item.word)
    })).filter(item => item.text && item.end > item.start).sort((a,b)=>a.start-b.start);
  }
  if (Array.isArray(transcript.segments) && transcript.segments.length) {
    return transcript.segments.map(item => ({
      start:Math.max(0,Number(item.start)||0),
      end:Math.max(0,Number(item.end)||0),
      text:safeText(item.text)
    })).filter(item => item.text && item.end > item.start).sort((a,b)=>a.start-b.start);
  }
  return [];
}

function groupWords(words, options = {}) {
  const maxWords = Math.max(2,Math.min(7,Number(options.maxWords)||5));
  const maxSeconds = Math.max(1.2,Math.min(4,Number(options.maxSeconds)||2.8));
  const maxChars = Math.max(18,Math.min(52,Number(options.maxChars)||34));
  const groups = [];
  let current = [];
  const flush = () => { if(current.length){groups.push(current);current=[];} };
  for(const word of words){
    const previous = current[current.length-1];
    const nextChars = current.reduce((sum,item)=>sum+item.text.length+1,0)+word.text.length;
    const shouldBreak = current.length && (
      current.length >= maxWords ||
      word.end-current[0].start > maxSeconds ||
      nextChars > maxChars ||
      /[.!?]$/.test(previous.text)
    );
    if(shouldBreak)flush();
    current.push(word);
  }
  flush();
  return groups;
}

export function buildKaraokeAss(transcript, options = {}) {
  const words = normalizeWords(transcript || {});
  if(!words.length)throw new Error("Transcription returned no timed words or segments.");
  const duration = Math.max(0,Number(options.durationSeconds)||Number(transcript.duration)||0);
  const groups = groupWords(words,options);
  const header = [
    "[Script Info]",
    "Title: VI RUSH Content OS Captions",
    "ScriptType: v4.00+",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "",
    "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    "Style: Default,Arial,62,&H00FFFFFF,&H0000D7FF,&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,2,72,72,390,1",
    "",
    "[Events]",
    "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text"
  ];
  const events = groups.map(group => {
    const start = Math.max(0,group[0].start-0.05);
    const end = Math.min(duration > 0 ? duration : group[group.length-1].end+0.25,group[group.length-1].end+0.22);
    if(end<=start)return "";
    const karaoke = group.map(item => {
      const cs = Math.max(1,Math.min(500,Math.round((item.end-item.start)*100)));
      return "{\\k"+cs+"}"+item.text;
    }).join(" ");
    return "Dialogue: 0,"+assTime(start)+","+assTime(end)+",Default,,0,0,0,,"+karaoke;
  }).filter(Boolean);
  if(!events.length)throw new Error("Caption timeline was empty after validation.");
  return header.concat(events).join("\n")+"\n";
}

export async function transcribeAudioFile(filePath, options = {}) {
  const apiKey=String(options.apiKey||"").trim();
  if(!apiKey)throw new Error("TRANSCRIPTION_API_KEY is required when captions are enabled.");
  const baseUrl=String(options.baseUrl||"https://api.openai.com/v1").replace(/\\/$/,"");
  const endpoint=baseUrl.endsWith("/audio/transcriptions")?baseUrl:baseUrl+"/audio/transcriptions";
  const stats=await stat(filePath);
  if(!stats.size||stats.size>MAX_AUDIO_BYTES)throw new Error("Caption audio must be between 1 byte and 25 MB.");
  const audio=await readFile(filePath);
  const form=new FormData();
  form.append("file",new Blob([audio],{type:"audio/mpeg"}),"clip.mp3");
  form.append("model",String(options.model||"whisper-1"));
  form.append("response_format","verbose_json");
  form.append("timestamp_granularities[]","word");
  const fetchImpl=options.fetchImpl||fetch;
  const response=await fetchImpl(endpoint,{
    method:"POST",
    headers:{Authorization:"Bearer "+apiKey},
    body:form,
    signal:AbortSignal.timeout(180000)
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error("Speech-to-text provider returned HTTP "+response.status+".");
  if(!Array.isArray(data.words)&&!Array.isArray(data.segments))throw new Error("Speech-to-text provider did not return timestamps; use a Whisper-compatible verbose_json endpoint.");
  return data;
}
