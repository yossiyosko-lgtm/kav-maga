import { settings } from './settings.js';
const clips='shaham tzira raam ofek ziz quiet explosion swap magOut magIn bolt empty pin bounce ammo pump reload step slide smoke bandage whiz hurt hit headshot kill ready heartbeat revive'.split(' ');
const aliases={m16:'shaham',uzi:'tzira',m1014:'raam',svd:'ofek',m9:'ziz',shot:'shaham',heavy:'explosion'};
let ctx, bus, ready;
const buffers=new Map();
export const context=()=>ctx;
export function unlock(){
  if(!ctx){
    ctx=new AudioContext();
    bus=ctx.createDynamicsCompressor();
    bus.threshold.value=-14;bus.ratio.value=5;bus.connect(ctx.destination);
    ready=Promise.all(clips.map(async name=>{
      try {
        const r=await fetch(new URL('../../assets/audio/'+name+'.wav',import.meta.url));
        if(!r.ok)throw Error(r.status);
        buffers.set(name,await ctx.decodeAudioData(await r.arrayBuffer()));
      }catch(err){console.warn('Audio',name,err);}
    }));
  }
  if(ctx.state!=='running'&&ctx.state!=='closed')ctx.resume().catch(()=>{}); // 'interrupted' after a phone call on an iPhone
  return ready;
}
// Pan and attenuate in listener space. Echo taps share the decoded sample.
export function play(name,gain=1,opts={}){
  if(!ctx || !(settings.volume>0) || !(gain>0))return;
  const key=aliases[name]??name;
  const buffer=buffers.get(key);
  if(!buffer){
    if(!clips.includes(key))return;
    const at=performance.now();
    ready.then(()=>{if(buffers.has(key)&&performance.now()-at<180)play(key,gain,opts);});
    return;
  }
  const {source,listener,indoor,gun}=opts;
  let volume=settings.volume*Math.min(gain,2)*(gun?.62:.34);
  let pan=0;
  if(source&&listener){
    const d=source.clone().sub(listener.position),distance=d.length();
    if(distance>.01)pan=d.applyQuaternion(listener.quaternion.clone().invert()).x/distance;
    volume*=Math.min(1,7/Math.max(1,distance));
  }
  if(volume<.002)return;
  const stereo=ctx.createStereoPanner();
  stereo.pan.value=Math.max(-1,Math.min(1,pan)); stereo.connect(bus);
  let count=0;
  function tap(delay,level,rate){
    const node=ctx.createBufferSource(),g=ctx.createGain();
    node.buffer=buffer;node.playbackRate.value=rate;g.gain.value=volume*level;
    node.connect(g).connect(stereo);count++;
    node.onended=()=>{node.disconnect();g.disconnect();if(!--count)stereo.disconnect();};
    node.start(ctx.currentTime+delay);
  }
  const rate=key==='step'? .94+Math.random()*.12:1;
  tap(0,1,rate);
  if(gun&&key!=='quiet'){
    if(indoor){tap(.037,.28,.94);tap(.081,.14,.87);}
    else tap(.165,.09,.86);
  }
}
