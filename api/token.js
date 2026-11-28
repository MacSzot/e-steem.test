const {timingSafeEqual}=require('node:crypto');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 const code=process.env.MEROAR_DEV_CODE,key=process.env.OPENAI_API_KEY;
 if(!code||!key)return res.status(503).json({error:'Server configuration missing.'});
 const a=Buffer.from(String(req.headers['x-dev-code']||'')),b=Buffer.from(code);
 if(a.length!==b.length||!timingSafeEqual(a,b))return res.status(401).json({error:'Incorrect access code.'});
 try{const r=await fetch('https://api.openai.com/v1/realtime/client_secrets',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({expires_after:{anchor:'created_at',seconds:60},session:{type:'transcription',audio:{input:{format:{type:'audio/pcm',rate:24000},transcription:{model:'gpt-live-transcribe',languages:['en'],delay:'low'},turn_detection:null}}}}),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok){console.error('OpenAI token status',r.status,j.error?.code);return res.status(502).json({error:`OpenAI connection failed (${r.status}).`})}if(!j.value)return res.status(502).json({error:'Missing temporary token.'});return res.status(200).json({value:j.value});}catch{return res.status(502).json({error:'Unable to connect to OpenAI.'})}
};
