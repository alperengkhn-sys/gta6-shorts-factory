export function validateAutomationSettings({ connectors = [], destinations = [], settings = {} } = {}) {
  const errors=[];
  const autoRender=settings.auto_render===true;
  const autoPublish=settings.auto_publish===true;
  if(autoRender){
    const missing=connectors.filter(connector=>{
      const attestation=connector.config?.rights_attestation||{};
      return attestation.confirmed!==true||String(attestation.evidence||"").trim().length<4;
    });
    if(missing.length)errors.push({code:"source_rights_attestation_required",connectorIds:missing.map(item=>item.id)});
  }
  if(autoPublish&&!autoRender)errors.push({code:"automatic_render_required"});
  if(autoPublish&&settings.auto_publish_confirmed!==true)errors.push({code:"automatic_publish_confirmation_required"});
  if(autoPublish&&!destinations.length)errors.push({code:"automatic_publish_destination_required"});
  if(autoPublish&&destinations.some(item=>item.platform==="tiktok")&&settings.tiktok_original_content_confirmed!==true){
    errors.push({code:"tiktok_original_content_confirmation_required"});
  }
  const minimumScore=Number(settings.minimum_score??55);
  if(!Number.isFinite(minimumScore)||minimumScore<0||minimumScore>100)errors.push({code:"invalid_minimum_score"});
  const maxDuration=Number(settings.max_duration_seconds??60);
  if(!Number.isFinite(maxDuration)||maxDuration<20||maxDuration>90)errors.push({code:"invalid_max_duration"});
  return {
    ok:errors.length===0,
    errors,
    normalized:{
      auto_render:autoRender,
      auto_publish:autoPublish,
      auto_publish_confirmed:settings.auto_publish_confirmed===true,
      tiktok_original_content_confirmed:settings.tiktok_original_content_confirmed===true,
      minimum_score:Number.isFinite(minimumScore)?Math.max(0,Math.min(100,minimumScore)):55,
      max_duration_seconds:Number.isFinite(maxDuration)?Math.max(20,Math.min(90,maxDuration)):60
    }
  };
}
