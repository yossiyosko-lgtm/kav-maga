import { Vector3, Box3 } from 'three';
import { Capsule } from 'three/addons/math/Capsule.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Solid } from '../game/solid.js';
import { Nav } from './nav.js';
const at = a => new Vector3(...a);
export function terrain(solid,bounds,places,nav) {
  const world = {solid,octree:solid,bounds,spots:places.spots.map(at),
    spawns:{a:places.spawns.a.map(at),b:places.spawns.b.map(at)},
    flags:Object.fromEntries(Object.entries(places.flags).map(([key,v])=>[key,at(v)])),
    ray:(o,d,max=1000)=>solid.ray(o,d,max),clear:(a,b)=>solid.clear(a,b),
    capsule:p=>new Capsule(new Vector3(p.x,p.y+.37,p.z),new Vector3(p.x,p.y+1.45,p.z),.35)};
  world.nav=nav??new Nav(world);
  world.nav.world=world;
  return world;
}
// Read only geometry and navigation from a trusted prepared map.
export async function loadTerrain(json,get) {
  await MeshoptDecoder.ready;
  const files=new Map();
  const bytes=async ([f,start,n])=>{
    if(!files.has(f))files.set(f,Promise.resolve(get(f)).then(async bytes=>{
      if (!f.startsWith('geo'))return bytes;
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }));
    const file=await files.get(f);
    return new Uint8Array(file.buffer,file.byteOffset+start,n);
  };
  const unpack=async (ref,n,size,mode)=>{
    const out=new Uint8Array(n*size);
    MeshoptDecoder.decodeGltfBuffer(out,n,size,await bytes(ref),mode);
    return out.buffer;
  };
  const q=json.solid, v=json.nav, b=json.box;
  const solid=new Solid({verts:new Float32Array(await unpack(q.verts,q.n,12,'ATTRIBUTES')),
    tris:new Uint32Array(await unpack(q.tris,q.t*3,4,'INDICES')),flags:await bytes(q.flags)});
  solid.thin=true;
  const data={};
  for(const [key,T] of Object.entries({many:Uint8Array,y:Float32Array,dx:Int8Array,dz:Int8Array,level:Uint8Array,main:Uint8Array,edge:Uint8Array}))
    data[key]=new T((await bytes(v[key])).slice().buffer);
  return terrain(solid,new Box3(at(b.slice(0,3)),at(b.slice(3))),json.places,new Nav(null,{about:v,data}));
}
