// Tests of the fire spread model of the page (fuego-modelo.js). Data: tools/fuego_prueba.py
//   node tools/fuego_prueba.mjs DIR ["GR2/TL6/60"]    (with a combination: also each 12 h window of the real fires)
// 1. each formula against Pyretechnics (DIR/ref.json)  2. growth on the grid against the exact ellipse
// 3. 12 h windows of the real fires of Natagaima 2024 and Tolima 2026. The page starts with GR2/TL6/60 and shows its result (PRUEBA in fuego-simula.js).
// The real fires were fought and the model has no firefighting; the fuels of the start were chosen looking at these same fires.
import fs from "node:fs";
import path from "node:path";
import "../fuego-modelo.js";
const F = globalThis.FuegoModelo, DIR = process.argv[2];
if (!DIR) { console.error("node tools/fuego_prueba.mjs DIR"); process.exit(1); }

function referencia(){
const ref=JSON.parse(fs.readFileSync(path.join(DIR,"ref.json"))); const mx={};
const rel=(a,b)=>Math.abs(a-b)/Math.max(Math.abs(b),1e-3);
for(const r of ref){const c=F.rothermel(r.c,r.m1,r.m1+.015,r.m1+.03,r.mh,r.mw);c.Umax=1e9;const o={};const q=mx[r.c]||={R0:0,Rw:0,Iw:0,e:0,Rs:0};
q.R0=Math.max(q.R0,rel(c.R0,r.R0));F.cabeza(c,r.U/.3048,0,1,0,0,0,o);q.Rw=Math.max(q.Rw,rel(o.R,r.Rw));q.Iw=Math.max(q.Iw,rel(c.Ha*o.R,r.Iw));q.e=Math.max(q.e,Math.abs(o.e-r.e));F.cabeza(c,0,0,1,r.sl,0,1,o);q.Rs=Math.max(q.Rs,rel(o.R,r.Rs));}
console.table(mx);
}

function elipse(){
for (const [vel,ang] of [[0,0],[3,0],[3,11],[3,30],[6,20],[8,37]]) { const n=401,N=n*n,a=ang*Math.PI/180,u=Float32Array.from([1,1,1,1],()=>vel*Math.sin(a)),v=Float32Array.from([1,1,1,1],()=>vel*Math.cos(a));
 const H=Array.from({length:4},(_,i)=>({ms:Date.UTC(2026,7,10,3+i),temp:30,hr:45,nubes:100,lluvia:0,u,v}));
 const p={nx:n,ny:n,dx:30,dy:30,lat:4,lon:-75,z:new Float32Array(N),comb:new Uint8Array(N).fill(1),modelos:[null,{cod:"GR2"}],horas:H,w:{nx:2,ny:2},verdor:[60,90],ini:[200*n+200],hasta:vel>5?60:120};
 const t0=Date.now(),r=F.simular(p),ms=Date.now()-t0; const m=1.03*F.equilibrio(30,45),c=F.rothermel("GR2",Math.round(m*2)/200,.1,.11,.6,.9),o={};
 // compare in every reached cell time vs exact ellipse
 const mm=(1+Math.round((m-1)*2)/2)/100, cc=F.rothermel("GR2",mm,mm+.015,mm+.03,.6,.9);F.cabeza(cc,vel*196.85*F.ajusteViento("GR2"),Math.sin(a),Math.cos(a),0,0,0,o);
 let mx=0,s=0,q=0,exA=0; for(let k=0;k<N;k++){const i=k%n-200,j=200-(k/n|0),d=Math.hypot(i,j)*30;if(!d)continue;const cs=(i*o.x+j*o.y)*30/d,te=d/(o.R*(1-o.e)/(1-o.e*cs));if(te<=p.hasta)exA++;if(d>300&&isFinite(r.t[k])){const e=r.t[k]/te-1;mx=Math.max(mx,e);s+=e;q++;}}
 console.log(vel,ang,"R",o.R.toFixed(1),"m/min e",o.e.toFixed(3),"tarde máx",(mx*100).toFixed(1)+"%","media",(s/q*100).toFixed(1)+"%","área sim/exacta",(r.celdas/exA).toFixed(3),ms+"ms",r.celdas); }
}

function incendios(){
const DUR=+(process.env.DUR||12), files=fs.readdirSync(DIR).filter(f=>/^(nata|san).*\.json$/.test(f)).map(f=>path.join(DIR, f.slice(0,-5)));
const LEE=files.map(b=>{const j=JSON.parse(fs.readFileSync(b+".json")),q=(e,T)=>{const x=fs.readFileSync(b+e);return new T(x.buffer.slice(x.byteOffset,x.byteOffset+x.length));};return{b,j,z:q(".z",Float32Array),wc:q(".wc",Uint8Array),ar:q(".ar",Int32Array),uv:q(".uv",Float32Array)};});
const ARB={h:12,c:.5};
const CFG={
 "GR2/TL6/60":{30:"GR2",10:"TL6",v:[60,90]}, "GR2/TL6/30":{30:"GR2",10:"TL6",v:[30,60]},
 "GR2/TU1/30":{30:"GR2",10:"TU1",v:[30,60]}, "GR1/TL6/30":{30:"GR1",10:"TL6",v:[30,60]},
 "GR4/TL6/30":{30:"GR4",10:"TL6",v:[30,60]}, "GR4/TL6/60":{30:"GR4",10:"TL6",v:[60,90]},"GR4/TU1/60":{30:"GR4",10:"TU1",v:[60,90]},
 "GR2/TL2/30":{30:"GR2",10:"TL2",v:[30,60]}, "GR2/GR2/30 abierto":{30:"GR2",10:"GR2",v:[30,60]}, "GR2/TL9/30":{30:"GR2",10:"TL9",v:[30,60]}};
const med=a=>{a=[...a].sort((x,y)=>x-y);return a.length?a[a.length>>1]:NaN;};
const only=process.argv[3]; const out={};
for(const [n,c] of Object.entries(CFG)){ if(only&&n!==only)continue; const rs=[],sd=[],per=[];const bias=[];
 for(const {b,j,z,wc,ar,uv} of LEE){const N=j.w*j.h, d=40*j.k, ha=d*d/1e4, mods=[null,{cod:c[30]},{cod:c[10],arb:/GR/.test(c[10])?null:ARB},{cod:"GS2"},{cod:"GR1"}], M={30:1,10:2,20:3,40:4};
  const T0=Date.parse(j.t0+":00Z")+5*36e5; let max=0;for(const a of ar)if(a>max)max=a;
  for(let s=360;s+DUR*60<=Math.min(max+1,j.nt*j.cada-60);s+=720){ let obs=0;const ini=[];const comb=new Uint8Array(N);
   for(let k=0;k<N;k++){comb[k]=M[wc[k]]||0;const a=ar[k];if(a&&a<=s){if(a>s-720)ini.push(k);else comb[k]=0;}else if(a&&a<=s+DUR*60)obs++;}
   if(obs*ha<50||!ini.length)continue; for(const k of ini)if(!comb[k])comb[k]=1;
   const h0=Math.floor(s/60),H=[];for(let h=Math.max(0,h0-3);h<=h0+DUR;h++){const q=j.H[Math.min(h,j.H.length-1)],f=h*60/j.cada,i0=Math.min(j.nt-1,Math.floor(f)),i1=Math.min(j.nt-1,i0+1),fr=f-i0,A=(i,k)=>uv.subarray((i*2+k)*900,(i*2+k+1)*900),mix=k=>A(i0,k).map((v,x)=>v*(1-fr)+A(i1,k)[x]*fr);
    H.push({ms:T0+h*36e5,temp:q[0],hr:q[1],nubes:30,lluvia:q[6],u:mix(0),v:mix(1)});}
   const r=F.simular({nx:j.w,ny:j.h,dx:d,dy:d,lat:j.lat,lon:j.lon,z,comb,modelos:mods,horas:H,w:{nx:30,ny:30},desde:h0-Math.max(0,h0-3),hasta:DUR*60,ini,verdor:c.v});
   const nuevo=new Set(ini);let sim=0,hit=0;for(let k=0;k<N;k++)if(isFinite(r.t[k])&&!nuevo.has(k)){sim++;if(ar[k]>s&&ar[k]<=s+DUR*60)hit++;}
   rs.push(sim/obs);sd.push(2*hit/(sim+obs));bias.push([sim*ha,obs*ha]);per.push([j.id,h0,Math.round(sim*ha),Math.round(obs*ha),(2*hit/(sim+obs)).toFixed(2)]);}}
 const S=bias.reduce((a,q)=>[a[0]+q[0],a[1]+q[1]],[0,0]);
 out[n]={ventanas:rs.length,"mediana sim/obs":+med(rs).toFixed(2),"total sim/obs":+(S[0]/S[1]).toFixed(2),"dentro ×2":(rs.filter(r=>r>.5&&r<2).length/rs.length*100).toFixed(0)+"%","dentro ×3":(rs.filter(r=>r>1/3&&r<3).length/rs.length*100).toFixed(0)+"%",Sorensen:+med(sd).toFixed(2)}; if(only)console.log(per.map(x=>x.join("\t")).join("\n"));}
console.table(out);
}

if (fs.existsSync(path.join(DIR, "ref.json"))) { console.log("1. Pyretechnics: largest relative difference"); referencia(); }
console.log("2. Exact ellipse"); elipse();
console.log("3. Real fires"); incendios();
