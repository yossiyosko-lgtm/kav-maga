import { assignRole, resetRescue, squadWeapon } from '../core/roles.js';
import { NADES } from '../core/rules.js';
import { SPEED } from './flight.js';
const dirOf=(y,x)=>new Vector3(-Math.sin(y)*Math.cos(x),Math.sin(x),-Math.cos(y)*Math.cos(x));
import { Vector3, MathUtils } from 'three';
import { Simulation } from './simulation.js';
import { Bots } from './bots.js';
import { Pose } from './pose.js';
import { grips } from './grips.js';
import { Equipment, Packs } from './equipment.js';
import { STEP, seeded } from './clock.js';
import { HEALTH, REST, MEND, PART, KITS, MODES, HEAL } from '../core/rules.js';
import { build } from '../core/attachments.js';
import { WEAPONS } from '../core/weapons.js';
const V = (...a) => new Vector3(...a), { lerp, clamp } = MathUtils;
export class Battle extends Simulation {
  constructor(world, {seed=1, size=3, mode='tdm', difficulty='normal', humans=[], weapons=null, onEvent=()=>{}}={}) {
    super();
    this.world=world; this.random=seeded(seed); this.difficulty=difficulty;
    this.modeId=mode; this.mode=MODES[mode]; this.event=onEvent;
    this.players=[]; this.scores={a:0,b:0}; this.now=0; this.round=1;
    this.me=null; this.bots=new Bots(this);
    for (const team of ['a','b']) for(let i=0;i<size;i++) {
      const n=this.players.length+1, human=humans.find(h=>h.n===n);
      const id=human?.id ?? n, bot=!human, name=String(id), mine=true;
    const p = { n, id, name, remote: !bot && !mine, src: {}, buf: [], life: 0, down: 0, saving: null, saveProgress: 0, low: 0, slot: 0, pitch: 0, respawn: 0, guns: [], team, bot, kills: 0, deaths: 0, score: 0, vel: V(), hp: HEALTH, armor: 0, kits: 0, frag: 0, smoke: 0, heal: 0, yaw: 0, alive: false, cap: this.world.capsule(this.world.spawns[team][0]), seenUntil: 0, hurtAt: -9, shield: 0 };
      p.load=human?.load ?? [[weapons ? this.pick(weapons) : bot ? squadWeapon(this.players,team,list => this.pick(list)) : 'shaham']];
      p.pose=new Pose(this.random(),this.random()*9);
      this.players.push(p);
    }
    this.fresh();
  }
  size(id) { return WEAPONS[id].mag; }
  fresh() {
    this.supplies = [];
    this.phase='countdown'; this.countdown=3; this.pause=0; this.time=this.mode.time;
    this.flags=this.modeId==='dom'?['a','b','c'].map(id=>this.flag(id)):[];
    this.drops=new Packs(this); this.gear=new Equipment(this); this.bots.calm();
    for(const p of this.players) p.alive=false;
    for(const p of this.players) this.spawn(p);
  }
  flag(id) { return {id,pos:this.world.flags[id].clone(),owner:null,progress:0,by:null}; }
  openPoint() { if(!this.flags.length)this.flags.push(this.flag('b')); }
  paintFlag() {}
  captured(f,t) { this.awardCapture(f,t); this.event('capture',f.id,t); }
  endRound(w) { if(w)this.scores[w]++; this.pause=4.5; this.roundOver(w); }
  nextRound() { this.round++; this.fresh(); }
  finish(winner) { this.phase='ended'; this.winner=winner; this.event('end',winner); }
  spawn(p) {
    resetRescue(p);
    const list = this.world.spawns[p.team], foes = this.players.filter(q => q.alive && q.team !== p.team);
    const best = [...list].sort(() => this.random() - .5).sort((x, y) => Math.min(99, ...foes.map(f => f.cap.start.distanceTo(y))) - Math.min(99, ...foes.map(f => f.cap.start.distanceTo(x))));
    const free = best.find(s => !this.players.some(q => q !== p && q.alive && q.cap.start.distanceTo(s) < 1.2)) ?? best[0];
    const c=this.world.bounds.getCenter(V()).sub(free);
    if (!p.bot) {
    Object.assign(p, { pitch: 0, ads: 0, bloom: 0, recoil: 0, low: 0, climb: 0, burst: 0, nextShot: 0, fireBuf: 0, jumpBuf: 0, slide: 0, slideWait: 0, dip: 0, stepUp: 0, stride: 0, sprintOut: 0, streak: 0, ready: [], slot: 0, lastShot: -9, reload: 0, reloadTime: 1, rackTo: 0, swap: 0, lean: 0, cover: null, pace: 0, block: 0, tired: 0, lungs: 1, fear: 0, sx: 0, sy: 0, pushUp: 0, pushSide: 0, roll: 0, jolt: 0, joltV: 0, walk: 0, shots: 0, hint: '', heal: 0, arm: null, tossed: -9, haze: 0 });
      p.streak=0; p.mantle=p.cover=p.arm=null; p.swap=.23;
    }
    Object.assign(p,{alive:true,cap:this.world.capsule(free),life:p.life+1,yaw:Math.atan2(-c.x,-c.z),
      pitch:0,hp:HEALTH,armor:0,shield:this.now+1.2,hurtAt:-9,ground:true,kits:p.bot?1:KITS,
      heal:0,frag:1,smoke:1,slot:0,boss:null,lean:0,vel:V(),respawn:0});
    p.guns=p.load.map(([id,saved])=>{const w=build(id,saved);return {id,w,mag:w.mag,reserve:w.start,anchors:grips[id](w.picks)};});
    assignRole(p);
    if(p.bot)this.bots.reset(p);
    this.posePlayer(p);
  }
  posePlayer(p) {
    const gun=p.guns[p.slot], w=gun.w;
    if(p.bot) {
      p.engaged=!!p.foe||p.alert; p.sprint=!p.engaged&&p.vel.length()>5;
      if (!p.down) p.low=lerp(p.low,p.crouching&&Math.hypot(p.vel.x,p.vel.z)<3?.8:0,1-Math.exp(-9*STEP));
    }
    if (p.bot && this.phase !== 'live') this.measureBarrel(p);
    p.pose.pose({lie:this.lyingSpace(p),down:p.down,saving:p.saving,saveProgress:p.saveProgress,block:p.block,feet:this.feet(p),yaw:this.poseYaw(p),pitch:p.pitch,vel:p.vel,ground:p.ground,crouch:p.low,
      lean:p.lean,slide:p.slide>0,engaged:p.engaged,sprint:p.sprint,toss:clamp((this.now-(p.tossedAt??-9))/.5,0,1),
      reload:p.heal>0?Math.min(.99,1-p.heal/HEAL):p.reload>0?1-p.reload/w.reload:0,empty:!gun.mag},STEP,gun.anchors);
    p.zones=p.pose.zones;
  }
  hurt(p,dmg,by,zone,weapon='',dir=V()) {
    if(!p.alive || (by && this.now<p.shield))return;
    const soak=Math.min(p.armor,dmg*.6);
    p.armor-=soak; p.hp-=dmg-soak; p.hurtAt=this.now;
    p.pose.hit(dir,zone==='head'?.5:.28);
    if(p.bot&&by&&by!==p)this.bots.hurt(p,by);
    this.event('damage',p,by,weapon,zone==='head');
    if(p.hp<=0) {
      if (this.enterDown(p,by,weapon,zone==='head')) return;
      this.kill(p,by,weapon,zone==='head');
    }
  }
  kill(p,by,weapon,head) {
    ({by,weapon,head}=this.killCredit(p,by,weapon,head));
    this.drops.add(p);
    this.scoreKill(p,by,weapon,head);
    this.event('kill',p,by,weapon,head);
  }
  shoot(by,from,dir,w) {
    const h=this.trace(by,from,dir);
    if(h.hit)this.hurt(h.hit,this.damage(w,h.zone,h.dist),by,h.zone,w.name,dir);
    return h;
  }
  missed() {}
  eject() {}
  equip(slot) {
    const m=this.me;
    if(!m.guns[slot])return;
    m.slot=slot; m.reload=m.rackTo=m.cycleAt=m.climb=m.fireBuf=m.heal=0;
    m.arm=null; m.swap=.36; m.lastShot=-9;
  }
  fire(p,g,w,ads) {
    g.mag--; p.lastShot=this.now; p.seenUntil=Math.max(p.seenUntil,this.now+1.5); p.shield=0;
    this.bots.noise(p,w.noise);
    if(w.manual)p.cycleAt=this.now+(w.shell?.3:.55);
    for(let i=0;i<w.pellets;i++)this.shoot(p,this.eye(p),this.spreadRay(p),w);
    this.recoil(p,w,ads); p.bloom=Math.min(3,p.bloom+.6); p.recoil=1; p.shots++;
    this.event('shot',p,g.id);
  }
  step(inputs=new Map()) {
    if(this.phase==='ended')return;
    const dt=STEP; this.now+=dt;
    if(this.phase==='countdown' && (this.countdown-=dt)<=0)this.phase='live';
    const live=this.phase==='live';
    if(live)this.abilityStep(dt);
    if(live&&!this.pause)this.time=Math.max(0,this.time-dt);
    for(const p of this.players) {
      if(!p.alive) {
        if (!inputs.get(p.n)?.down('Space')) p.waitForSpaceRelease = false;
        p.respawn-=dt;
        if(!this.mode.rounds && (p.respawn<=0 || (!p.bot&&!p.waitForSpaceRelease&&p.respawn<3.4&&inputs.get(p.n)?.hit('Space'))))this.spawn(p);
        continue;
      }
      if(live && p.down) this.tickDown(p,dt,inputs.get(p.n));
      if(!p.alive) continue;
      if(p.bot) {
        if(live && p.down) this.move(p,V(),0,dt,false);
        else if(live) this.bots.update(p,dt);
      }
      else {
        this.me=p;
        this.control(p,dt,inputs.get(p.n)??idle,live,1);
        this.me=null;
      }
      if(p.alive&&!p.down&&this.now-p.hurtAt>REST)p.hp=Math.max(p.hp,Math.min(Math.ceil(p.hp/PART)*PART,p.hp+MEND*dt));
      if(p.alive)this.posePlayer(p);
    }
    if(live)this.updateFlags(dt);
    if(live&&this.mode.rounds)this.roundStep(dt);
    this.drops.update(dt); this.gear.update(dt);
    const {a,b}=this.scores;
    if(live&&!this.mode.rounds&&(!this.time||Math.max(a,b)>=this.mode.limit))this.finish(a===b?null:a>b?'a':'b');
  }

  useGear(m,input,live,dt,f) {
    const tapH = input.want('KeyH') && (m.heal > 0 || !m.swap && !m.arm), cancel = input.fire || m.fireBuf > 0 || m.mantle || (input.down('ShiftLeft') && f > 0) || m.slide > 0;
    if (m.heal > 0) { if (cancel || tapH || !live) { m.heal = 0; input.used('KeyH'); } else { const was = m.heal; m.heal -= dt; if (Math.floor(was / .55) !== Math.floor(m.heal / .55)) this.event('sound', 'step', .5); if (m.heal <= 0) { m.heal = 0; m.kits--; m.hp = HEALTH; this.event('sound', 'reload', .7);  } } }
    else if (tapH && live && m.kits > 0 && m.hp < HEALTH - 1 && !cancel) { input.used('KeyH'); m.heal = HEAL; m.reload = 0; this.event('sound', 'swap'); }
    for (const kind in NADES) { const { key } = NADES[kind]; if (!input.down(key) && !input.want(key)) { if (m.armLock === key) m.armLock = null; } else if (!m.arm && live && m[kind] > 0 && !m.swap && !m.mantle && m.armLock !== key && !input.aim) { input.used(key); m.arm = kind; m.armAt = this.now; m.heal = m.reload = 0; this.event('sound', 'swap'); } }
    if (m.arm) {
      const { key, fuse } = NADES[m.arm], dir = dirOf(m.yaw, Math.min(1.45, m.pitch + .13)), from = this.eye(m), out = this.world.ray(from, dir, .45) ? .05 : .35, at = from.addScaledVector(dir, out), v = dir.multiplyScalar(SPEED).addScaledVector(m.vel, .5);
      if (input.aim || !live) { m.arm = null; m.armLock = key;  } // the right mouse button puts it back
      else if (input.down(key) || this.now - m.armAt < .16) {}
      else {  this.gear.toss(m, m.arm, at, v); this.bots.noise(m, 8); m.threw = m.arm; m.arm = null; m.tossed = this.now; m.joltV += .6; }
    }
  }
  useStreak(id) {
    const p=this.me, i=p.ready.indexOf(id); if(i<0)return;
    p.ready.splice(i,1);
    if(id==='vest')p.armor=100;
    if(id==='scan')p.scanUntil=this.now+20;
    if(id==='strike')for(const q of this.players.filter(q=>q.alive&&q.team!==p.team&&!this.world.ray(this.eye(q),V(0,1,0))).slice(0,3))this.hurt(q,200,p,'body','הפגזה');
  }
}
const idle={dx:0,dy:0,down:()=>false,hit:()=>false,want:()=>false,used(){}};
