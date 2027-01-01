// @ts-nocheck — rendering engine ported unchanged from the tested design preview (preview/parts/7d-design.html).
// It builds layered designs from original layout templates for any size, renders them to SVG (editor and
// thumbnails) and to <canvas> (PNG/JPG export, animation preview, WebM video). Typed wrappers live in types.ts.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const IC={home:'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',studio:'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',cal:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2',media:'M4 5h16v14H4zM8 14l3-3 5 6M15 9.5h.01',camp:'M4 21V4m0 0h12l-2 4 2 4H4',plug:'M9 2v6m6-6v6M6 8h12v4a6 6 0 0 1-12 0zm6 10v4',globe:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',link:'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1m2 5a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',chat:'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12',inbox:'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z',chart:'M4 20V10m6 10V4m6 16v-7m5 7H3',star:'M12 3l2.8 6 6.2.6-4.7 4.2 1.4 6.2L12 16.8 6.3 20l1.4-6.2L3 9.6 9.2 9z',report:'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',bolt:'M13 2 3 14h8l-1 8 10-12h-8z',palette:'M12 3a9 9 0 0 0 0 18c1 0 2-1 2-2s-1-2 0-3h3a4 4 0 0 0 4-4c0-5-4-9-9-9',team:'M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m13 9v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',gear:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 10a2 2 0 1 1 0 4z',target:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10m0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2',users:'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12m10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6',click:'M9 9l12 4-5 2-2 5zM7.2 2.2 8 5.1M5.1 8l-2.9-.8M14 4.1 12 6M6 12l-2 2',heart:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8',rocket:'M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.8-.9.7-2.2-.1-3s-2.1-.9-2.9 0M12 15l-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0m1 7v5s3-.6 4-2c1.1-1.6 0-5 0-5',lead:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m10-3v6m3-3h-6',shield:'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10',spark:'M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8',video:'M3 6h12v12H3zM15 10l6-3v10l-6-3',layers:'M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5',doc:'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M9 13h6M9 17h6M9 9h1',text:'M4 7V4h16v3M9 20h6M12 4v16',image:'M4 5h16v14H4zM8 14l3-3 5 6M15 9.5h.01',short:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m3 7 5 3-5 3z',blog:'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5',send:'M22 2 11 13M22 2l-7 20-4-9-9-4z',clock:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 3',check:'m5 12 5 5L20 7',plus:'M12 5v14M5 12h14',x:'M6 6l12 12M18 6 6 18',up:'M5 12l7-7 7 7M12 5v14',copy:'M9 9h11v11H9zM5 15H4V4h11v1',trash:'M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14',grip:'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',wand:'M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5'};
/* ── Library data ── */
export const SIZES=[
['Instagram',[['ig-sq','Post (square)',1080,1080],['ig-po','Post (portrait 4:5)',1080,1350],['ig-34','Post (3:4 grid)',1080,1440],['ig-st','Story / Reel',1080,1920],['ig-pp','Profile picture',320,320]]],
['Facebook',[['fb-post','Post (landscape)',1200,630],['fb-sq','Post (square)',1080,1080],['fb-st','Story',1080,1920],['fb-cov','Page cover',851,315],['fb-ev','Event cover',1920,1005],['fb-pp','Profile picture',720,720]]],
['LinkedIn',[['li-post','Post',1200,627],['li-sq','Post (square)',1080,1080],['li-car','Carousel / document page',1080,1350],['li-cov','Company page cover',1128,191],['li-pb','Personal profile banner',1584,396],['li-logo','Company logo',400,400]]],
['X (Twitter)',[['x-post','Post image',1600,900],['x-hdr','Header',1500,500],['x-pp','Profile picture',400,400]]],
['YouTube',[['yt-th','Thumbnail',1280,720],['yt-ban','Channel banner',2560,1440],['yt-sh','Shorts cover',1080,1920],['yt-pp','Channel icon',800,800]]],
['Pinterest',[['pin','Standard pin',1000,1500],['pin-sq','Square pin',1000,1000]]],
['WhatsApp & Telegram',[['wa-st','WhatsApp status',1080,1920],['wa-img','WhatsApp image message',1080,1080],['wa-pp','WhatsApp Business profile',640,640],['tg-post','Telegram post',1280,720]]],
['Threads, TikTok, Snapchat',[['th-post','Threads post',1080,1350],['tt','TikTok cover',1080,1920],['snap','Snapchat ad',1080,1920]]],
['Website & display ads',[['d-mr','Medium rectangle',300,250],['d-lr','Large rectangle',336,280],['d-lb','Leaderboard',728,90],['d-bb','Billboard',970,250],['d-hp','Half page',300,600],['d-sky','Wide skyscraper',160,600],['d-mb','Mobile banner',320,50],['d-lmb','Large mobile banner',320,100],['d-nat','Native ad',1200,628],['d-pop','Popup ad',600,500],['d-hero','Website hero banner',1920,600]]],
['Video',[['v-land','Video 16:9',1920,1080],['v-vert','Video 9:16',1080,1920],['v-sq','Video 1:1',1080,1080]]],
['Logos & email',[['lg-sq','Logo (square)',1000,1000],['lg-wide','Logo (horizontal)',1200,400],['lg-fav','Favicon / app icon',512,512],['em-hdr','Email header',600,200],['em-sig','Email signature banner',600,150]]],
['Print & documents',[['p-a4','A4 flyer / document',2480,3508],['p-a5','A5 flyer',1748,2480],['p-a3','A3 poster',3508,4961],['p-card','Business card',1050,600],['p-pres','Presentation 16:9',1920,1080],['p-cert','Certificate (A4 landscape)',3508,2480]]]];
export const SZ={};SIZES.forEach(g=>g[1].forEach(s=>SZ[s[0]]={id:s[0],n:g[0]+' · '+s[1],short:s[1],g:g[0],w:s[2],h:s[3]}));
export const PAL=[
{id:'royal',n:'Royal',bg1:'#1e1b4b',bg2:'#2563eb',ink:'#ffffff',acc:'#facc15',acc2:'#38bdf8',soft:'#eef2ff',dark:'#0f172a'},
{id:'sunset',n:'Sunset',bg1:'#7c2d12',bg2:'#f97316',ink:'#fff7ed',acc:'#fde047',acc2:'#fb7185',soft:'#fff7ed',dark:'#431407'},
{id:'mint',n:'Mint',bg1:'#064e3b',bg2:'#10b981',ink:'#ecfdf5',acc:'#fde68a',acc2:'#6ee7b7',soft:'#ecfdf5',dark:'#022c22'},
{id:'noir',n:'Noir & gold',bg1:'#0a0a0a',bg2:'#292524',ink:'#fafaf9',acc:'#d4a64a',acc2:'#a8a29e',soft:'#f5f5f4',dark:'#0c0a09'},
{id:'coral',n:'Coral',bg1:'#9f1239',bg2:'#fb7185',ink:'#fff1f2',acc:'#fef08a',acc2:'#fda4af',soft:'#fff1f2',dark:'#4c0519'},
{id:'ocean',n:'Ocean',bg1:'#0c4a6e',bg2:'#06b6d4',ink:'#f0f9ff',acc:'#fcd34d',acc2:'#67e8f9',soft:'#ecfeff',dark:'#082f49'},
{id:'grape',n:'Grape',bg1:'#3b0764',bg2:'#a855f7',ink:'#faf5ff',acc:'#f0abfc',acc2:'#c4b5fd',soft:'#faf5ff',dark:'#2e1065'},
{id:'paper',n:'Paper',bg1:'#f5efe4',bg2:'#ebe2d2',ink:'#1c1917',acc:'#c2410c',acc2:'#1d4ed8',soft:'#fffdf8',dark:'#1c1917',light:1},
{id:'b-fr',n:'Frequent Research',brand:'Frequent Research',bg1:'#0b1f5c',bg2:'#1d4ed8',ink:'#ffffff',acc:'#38bdf8',acc2:'#93c5fd',soft:'#eff6ff',dark:'#0b1f5c'},
{id:'b-t2o',n:'Turn2Opinion',brand:'Turn2Opinion',bg1:'#083344',bg2:'#0891b2',ink:'#ffffff',acc:'#fde047',acc2:'#67e8f9',soft:'#ecfeff',dark:'#083344'},
{id:'b-mho',n:'MyHealthOpinions',brand:'MyHealthOpinions',bg1:'#064e3b',bg2:'#059669',ink:'#ffffff',acc:'#a7f3d0',acc2:'#5eead4',soft:'#f0fdf4',dark:'#064e3b'},
{id:'b-mfr',n:'MyFrequentRewards',brand:'MyFrequentRewards',bg1:'#2e1065',bg2:'#7c3aed',ink:'#ffffff',acc:'#fbbf24',acc2:'#c4b5fd',soft:'#f5f3ff',dark:'#2e1065'}];
export const FP=[{id:'jak',n:'Modern',h:'Plus Jakarta Sans',hw:800,b:'Inter',bw:500},{id:'play',n:'Elegant',h:'Playfair Display',hw:800,b:'Inter',bw:500},{id:'bebas',n:'Impact',h:'Bebas Neue',hw:400,b:'Inter',bw:600,up:1},{id:'mont',n:'Bold',h:'Montserrat',hw:900,b:'Montserrat',bw:600},{id:'dm',n:'Editorial',h:'DM Serif Display',hw:400,b:'Inter',bw:500},{id:'space',n:'Tech',h:'Space Grotesk',hw:700,b:'Space Grotesk',bw:500},{id:'pop',n:'Friendly',h:'Poppins',hw:800,b:'Poppins',bw:500}];
export const FONTS=['Plus Jakarta Sans','Inter','Playfair Display','Bebas Neue','Montserrat','DM Serif Display','Space Grotesk','Poppins','Caveat'];
export const C0={brand:'Turn2Opinion',headline:'Your opinion is worth more than you think',sub:'Short surveys. Real rewards. Paid out every week.',cta:'Join free',badge:'NEW',tag:'PAID SURVEYS',stat:'72%',statl:'of new members earn a reward in their first week',src:'Source: Turn2Opinion member survey, 2026 (sample)',quote:'Simple surveys, real rewards. I cashed out in three days.',name:'Priya S. · Pune',date:'15',month:'JAN',time:'4:00 PM IST',speaker:'Live with Kunal Sharma',l1:'Complete your profile',l2:'Answer honestly, no rush',l3:'Cash out from ₹250',offer:'40% OFF',terms:'Valid till 26 January · T&C apply',price:'₹499',roles:'Research Analyst, Sales Lead, UI Designer',greet:'Happy New Year',logo:'Turn2Opinion',slogan:'Opinions that pay'};
/* ── Measure & wrap ── */
export const MC=document.createElement('canvas').getContext('2d');
export const gen=f=>/Playfair|Serif/.test(f||'')?'serif':/Caveat/.test(f||'')?'cursive':'sans-serif';const ffam=f=>`"${f||'Inter'}", ${gen(f)}`;
export const fstr=(l,s)=>`${l.it?'italic ':''}${l.weight||400} ${s}px ${ffam(l.font)}`;
export const txt=l=>l.up?String(l.text).toUpperCase():String(l.text);
export const mw=(s,l,sz)=>{MC.font=fstr(l,sz);return MC.measureText(s).width+(l.ls||0)*sz*s.length};
export function wrap(l,sz){const out=[];txt(l).split('\n').forEach(p=>{let line='';p.split(' ').forEach(w=>{const t=line?line+' '+w:w;if(!line||mw(t,l,sz)<=l.w)line=t;else{out.push(line);line=w}});out.push(line)});return out}
export const fit=(text,l,max,lines,min=8)=>{let s=max;const t={...l,text};while(s>min&&(wrap(t,s).length>lines||Math.max(...wrap(t,s).map(x=>mw(x,t,s)))>l.w*1.02))s*=.94;return Math.max(min,Math.round(s))};
export const th=l=>wrap(l,l.size).length*l.size*(l.lh||1.15);
/* ── Layer primitives ── */
export const T=(rid,text,x,y,w,size,o={})=>({t:'text',rid,text,x,y,w,size,font:o.font,weight:o.weight||400,color:o.color||'#000',align:o.align||'left',lh:o.lh||1.12,ls:o.ls||0,up:o.up||0,it:o.it||0,op:o.op??1,stroke:o.stroke,sw:o.sw,shadow:o.shadow,rot:o.rot||0});
export const R=(rid,x,y,w,h,fill,o={})=>({t:'rect',rid,x,y,w,h,fill,r:o.r||0,op:o.op??1,rot:o.rot||0,blur:o.blur||0,stroke:o.stroke,sw:o.sw});
export const E=(rid,x,y,w,h,fill,o={})=>({...R(rid,x,y,w,h,fill,o),t:'ell'});
export const I=(rid,x,y,w,h,o={})=>({t:'img',rid,x,y,w,h,shape:o.shape||'rect',r:o.r||0,src:null,op:1,rot:o.rot||0,flt:'none'});
export const PA=(rid,d,x,y,s,o={})=>({t:'path',rid,d,x,y,w:s,h:s,vb:o.vb||24,stroke:o.stroke||'none',fill:o.fill||'none',sw:o.sw||2,op:o.op??1,rot:o.rot||0});
export const shift=(L,dx,dy)=>L.map(l=>({...l,x:l.x+dx,y:l.y+dy}));
export const mode=(W,H)=>{const a=W/H;return a>=2.6?'wide':a>1.25?'la':a>=.8?'sq':a>=.45?'po':'tall'};
export function textBlock(k,x,y,w,o){const{C,F,u}=k;const L=[];let cy=y;const al=o.align||'left';
 const hl={font:o.hfont||F.h,weight:o.hw||F.hw,w,up:o.up??F.up,ls:o.hls||0,it:o.hit};const hs=fit(C[o.hk||'headline'],hl,o.hs,o.hmax||3);
 const H1=T(o.hk||'headline',C[o.hk||'headline'],x,cy,w,hs,{...hl,color:o.hc,align:al,lh:o.hlh||1.04});L.push(H1);cy+=th(H1)+u*(o.gap??2.6);
 if(o.sub!==false){const S=T(o.sk||'sub',C[o.sk||'sub'],x,cy,w,o.ss,{font:F.b,weight:F.bw,color:o.sc,align:al,lh:1.35,op:o.sop??.88});L.push(S);cy+=th(S)+u*3.4}
 if(o.cta!==false){const cs=o.cs||o.ss*.95,tw=mw(C.cta,{font:F.b,weight:700},cs)+cs*2.6,ch=cs*2.5,cx=al==='center'?x+(w-tw)/2:al==='right'?x+w-tw:x;L.push(R('ctabg',cx,cy,tw,ch,o.cf,{r:o.cr??ch/2}),T('cta',C.cta,cx,cy+(ch-cs)/2-cs*.02,tw,cs,{font:F.b,weight:700,color:o.cc,align:'center',lh:1}));cy+=ch}
 return{L,h:cy-y}}
const vcenter=(k,x,w,o,top,bot)=>{const d=textBlock(k,x,0,w,o);const y=top+Math.max(0,(bot-top-d.h)/2);return shift(d.L,0,y)};
const pill=(k,rid,text,x,y,s,fill,col,o={})=>{const tw=mw(text,{font:k.F.b,weight:800,ls:.12},s)+s*2.2,h=s*2.2;return[R(rid+'bg',x-(o.center?tw/2:o.right?tw:0),y,tw,h,fill,{r:h/2,op:o.op??1}),T(rid,text,x-(o.center?tw/2:o.right?tw:0),y+(h-s)/2,tw,s,{font:k.F.b,weight:800,color:col,align:'center',ls:.12,lh:1})]};
const brandT=(k,x,y,w,col,al='left',s)=>T('brand',k.C.brand,x,y,w,s||k.u*3.2,{font:k.F.h,weight:800,color:col,align:al,op:.92});
export const grad=(a,b,ang=135)=>({g:[a,b],a:ang});
/* generic strip for very wide / very tall sizes */
export function strip(k,bg,o={}){const{W,H,u,P,C,F,m}=k;const dark=!(P.light&&!o.darkbg);const ink=o.ink||(dark?P.ink:P.dark);const L=[];
 if(m==='wide'){const pad=H*.16;L.push(E('blob1',W*.72,-H*.6,H*2.2,H*2.2,P.acc2,{op:.35,blur:H*.25}),R('accent',0,0,Math.max(6,H*.07),H,P.acc));
  const ctaS=Math.min(H*.2,u*14);const cw=mw(C.cta,{font:F.b,weight:700},ctaS)+ctaS*2.6,ch=ctaS*2.4;const showSub=H>=140&&W/H<5;
  const tw=W-pad*3-cw-H*.1;const hs=fit(C[o.hk||'headline'],{font:F.h,weight:F.hw,w:tw,up:F.up},H*(showSub?.3:.42),showSub?1:2);
  const Hh=T(o.hk||'headline',C[o.hk||'headline'],pad+H*.1,0,tw,hs,{font:F.h,weight:F.hw,color:ink,lh:1.02,up:F.up});const hh=th(Hh);let sh=0,S=null;
  if(showSub){S=T('sub',C.sub,pad+H*.1,0,tw,Math.max(10,H*.11),{font:F.b,weight:F.bw,color:ink,op:.85,lh:1.3});sh=th(S)+H*.05}
  const y0=(H-hh-sh)/2;Hh.y=y0;L.push(Hh);if(S){S.y=y0+hh+H*.05;L.push(S)}
  L.push(R('ctabg',W-pad-cw,(H-ch)/2,cw,ch,o.cf||P.acc,{r:ch/2}),T('cta',C.cta,W-pad-cw,(H-ctaS)/2,cw,ctaS,{font:F.b,weight:700,color:o.cc||P.dark,align:'center',lh:1}))}
 else{const pad=W*.1;L.push(E('blob1',-W*.5,H*.55,W*2,W*2,P.acc2,{op:.3,blur:W*.3}));L.push(brandT(k,pad,pad,W-pad*2,ink,'center',W*.09));
  const hs=fit(C[o.hk||'headline'],{font:F.h,weight:F.hw,w:W-pad*2,up:F.up},W*.2,5);const Hh=T(o.hk||'headline',C[o.hk||'headline'],pad,H*.18,W-pad*2,hs,{font:F.h,weight:F.hw,color:ink,align:'center',lh:1.05,up:F.up});L.push(Hh);
  L.push(T('sub',C.sub,pad,H*.18+th(Hh)+W*.06,W-pad*2,W*.075,{font:F.b,weight:F.bw,color:ink,align:'center',op:.85,lh:1.35}));
  const cs=W*.085,cw=W-pad*2,ch=cs*2.6;L.push(R('ctabg',pad,H-pad-ch,cw,ch,o.cf||P.acc,{r:ch/2}),T('cta',C.cta,pad,H-pad-ch+(ch-cs)/2,cw,cs,{font:F.b,weight:700,color:o.cc||P.dark,align:'center',lh:1}))}
 return{bg,L}}
/* ── Templates (original layouts) ── */
export const TPL=[
{id:'hero',n:'Gradient hero',cat:['post','story','ad','print'],fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.bg1,P.bg2,135);if(m==='wide'||m==='tall')return strip(k,bg);const ink=P.light?P.dark:P.ink;
 const L=[E('blob1',W*.55,-H*.18,Math.max(W,H)*.7,Math.max(W,H)*.7,P.acc2,{op:.5,blur:u*9}),E('blob2',-W*.2,H*.62,Math.max(W,H)*.55,Math.max(W,H)*.55,P.acc,{op:.32,blur:u*9}),R('grain',pad*.6,pad*.6,W-pad*1.2,H-pad*1.2,'none',{stroke:ink,sw:Math.max(1,u*.25),r:u*3,op:.18})];
 L.push(...pill(k,'badge',C.badge,pad,pad*1.1,u*2.6,P.acc,P.dark));
 if(m==='la'){L.push(I('photo',W*.6,H*.14,W*.32,H*.72,{r:u*5}),R('photoring',W*.58,H*.11,W*.36,H*.78,'none',{stroke:P.acc,sw:u*.5,r:u*6,op:.8}));L.push(...vcenter(k,pad,W*.48,{hs:u*12,hmax:3,ss:u*3.6,hc:ink,sc:ink,cf:P.acc,cc:P.dark},pad*2.2,H-pad*1.6))}
 else L.push(...vcenter(k,pad,W-pad*2,{hs:u*(m==='po'?13:12),hmax:m==='po'?5:4,ss:u*4,hc:ink,sc:ink,cf:P.acc,cc:P.dark},pad*2.4,H-pad*2.2));
 L.push(brandT(k,pad,H-pad*1.15-u*3,W*.6,ink));return{bg,L}}},
{id:'split',n:'Bold split',cat:['post','ad','story','pres'],fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=P.soft;if(m==='wide'||m==='tall')return strip(k,grad(P.bg1,P.bg2,90));const L=[];let tx,tw,top,bot;
 if(m==='po'){L.push(I('photo',0,0,W,H*.5),R('band',0,H*.5-u*1.2,W,u*2.4,P.acc));tx=pad;tw=W-pad*2;top=H*.5+pad*.6;bot=H-pad*1.4}
 else{const sx=m==='la'?W*.48:W*.46;L.push(I('photo',0,0,sx,H),R('band',sx-u*1.1,0,u*2.2,H,P.acc));tx=sx+pad*.9;tw=W-sx-pad*1.8;top=pad*1.6;bot=H-pad*1.2}
 L.push(...pill(k,'tag',C.tag,pad*.8,pad*.8,u*2.3,P.dark,'#fff'));
 L.push(...vcenter(k,tx,tw,{hs:u*(m==='po'?10:9),hmax:4,ss:u*3.3,hc:P.dark,sc:'#475569',sop:1,cf:P.bg2,cc:'#fff'},top,bot));L.push(brandT(k,tx,H-pad*.9-u*2.6,tw,P.bg2,'left',u*2.6));return{bg,L}}},
{id:'stat',n:'Big number',cat:['post','story','pres','ad'],def:{headline:'Members trust us',cta:'See the study'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.dark,P.bg1,160);if(m==='wide'||m==='tall')return strip(k,bg,{hk:'stat'});const L=[];
 for(let i=1;i<6;i++)L.push(R('gl'+i,0,H*i/6,W,Math.max(1,u*.15),'#ffffff',{op:.06}));L.push(E('glow',W*.3,H*.15,W*.8,W*.8,P.bg2,{op:.45,blur:u*12}));
 L.push(T('tag',C.tag,pad,pad,W-pad*2,u*2.6,{font:F.b,weight:800,color:P.acc,ls:.2}));
 const sw=m==='la'?W*.5:W-pad*2;const ss=fit(C.stat,{font:F.h,weight:F.hw,w:sw},u*(m==='la'?34:40),1);
 const S=T('stat',C.stat,pad,m==='la'?H*.2:H*.22,sw,ss,{font:F.h,weight:F.hw,color:P.acc,lh:.95});L.push(S);
 const lx=m==='la'?W*.56:pad,lw=m==='la'?W*.38:W-pad*2,ly=m==='la'?H*.3:S.y+th(S)+u*3;
 L.push(R('rule',lx,ly,u*12,u*.8,P.acc),T('statl',C.statl,lx,ly+u*3.5,lw,u*(m==='po'?5.4:4.6),{font:F.h,weight:700,color:'#fff',lh:1.18}));
 L.push(T('src',C.src,pad,H-pad-u*5.4,W-pad*2,u*2.2,{font:F.b,weight:500,color:'#fff',op:.6}),brandT(k,pad,H-pad-u*2.6,W-pad*2,'#fff','left',u*2.8));return{bg,L}}},
{id:'quote',n:'Testimonial',cat:['post','story','ad'],fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=P.soft;if(m==='wide'||m==='tall')return strip(k,grad(P.bg1,P.bg2,120),{hk:'quote'});const L=[];const qc=P.light?P.acc:P.bg2;
 L.push(R('card',pad*.6,pad*.6,W-pad*1.2,H-pad*1.2,'#ffffff',{r:u*4}),T('qm','“',pad*1.4,pad*.2,u*30,u*36,{font:'Playfair Display',weight:800,color:qc,op:.9,lh:1}));
 const qw=W-pad*2.8;const qs=fit(C.quote,{font:'Playfair Display',weight:600,it:1,w:qw},u*(m==='po'?8:7),6);
 const Q=T('quote',C.quote,pad*1.4,m==='la'?H*.3:H*.3,qw,qs,{font:'Playfair Display',weight:600,it:1,color:P.dark,lh:1.25});L.push(Q);
 const ay=Math.min(H-pad*1.4-u*12,Q.y+th(Q)+u*5);L.push(T('stars','★★★★★',pad*1.4,ay-u*5,u*30,u*3.6,{font:'Inter',weight:700,color:'#f59e0b',ls:.1}));
 L.push(I('avatar',pad*1.4,ay,u*11,u*11,{shape:'circle'}),T('name',C.name,pad*1.4+u*14,ay+u*2,W*.5,u*3.4,{font:F.b,weight:700,color:P.dark}),T('brand',C.brand,pad*1.4+u*14,ay+u*6.5,W*.5,u*2.8,{font:F.b,weight:600,color:qc}));return{bg,L}}},
{id:'event',n:'Webinar & event',cat:['post','story','ad','print'],def:{headline:'How India shops in 2027',tag:'LIVE WEBINAR',cta:'Register free'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.bg1,P.bg2,150);if(m==='wide'||m==='tall')return strip(k,bg);const L=[E('blob1',W*.6,H*.5,W*.9,W*.9,P.acc2,{op:.3,blur:u*10})];const ink=P.light?P.dark:P.ink;
 const ds=u*(m==='la'?22:20);const dx=pad,dy=m==='la'?(H-ds*1.25)/2:pad*1.1;L.push(R('datebg',dx,dy,ds,ds*1.25,'#ffffff',{r:u*3}),R('datetop',dx,dy,ds,ds*.32,P.acc,{r:u*3}),R('datetop2',dx,dy+ds*.18,ds,ds*.14,P.acc),T('month',C.month,dx,dy+ds*.07,ds,ds*.17,{font:F.b,weight:800,color:P.dark,align:'center',ls:.15,lh:1}),T('date',C.date,dx,dy+ds*.42,ds,ds*.6,{font:F.h,weight:F.hw,color:P.dark,align:'center',lh:1}));
 const tx=m==='la'?dx+ds+pad:pad,tw=m==='la'?W-tx-pad:W-pad*2,top=m==='la'?pad:dy+ds*1.25+u*5;
 const blk=textBlock(k,tx,0,tw,{hs:u*(m==='la'?9:10),hmax:3,ss:u*3.6,sk:'speaker',hc:ink,sc:ink,cf:P.acc,cc:P.dark});const h=blk.h+u*8;const y0=m==='la'?(H-h)/2:top;
 L.push(T('tag',C.tag,tx,y0,tw,u*2.6,{font:F.b,weight:800,color:P.acc,ls:.2}),...shift(blk.L,0,y0+u*6));L.push(T('time',C.time,tx,Math.min(H-pad-u*3,y0+h+u*3),tw,u*3,{font:F.b,weight:600,color:ink,op:.8}));if(m!=='la')L.push(brandT(k,pad,H-pad-u*3,W-pad*2,ink,'right'));return{bg,L}}},
{id:'sale',n:'Sale & offer',cat:['post','story','ad','print'],def:{headline:'Year-end mega sale',cta:'Shop now'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.bg2,P.bg1,200);if(m==='wide'||m==='tall')return strip(k,bg,{hk:'offer'});const L=[];
 L.push(E('ring1',W*.7,-H*.15,W*.6,W*.6,'none',{stroke:P.acc,sw:u*1.2,op:.5}),E('ring2',-W*.2,H*.75,W*.5,W*.5,'none',{stroke:P.acc2,sw:u*1.2,op:.4}));
 const by=m==='la'?H*.4:H*.42,bh=u*(m==='po'?26:24);L.push(R('band',-W*.2,by,W*1.4,bh,P.acc,{rot:-6}));
 const os=fit(C.offer,{font:F.h,weight:F.hw,w:W*.86,up:1},bh*.78,1);L.push(T('offer',C.offer,W*.07,by+(bh-os)/2-u,W*.86,os,{font:F.h,weight:F.hw,color:P.dark,align:'center',up:1,rot:-6,lh:1}));
 const hs=fit(C.headline,{font:F.h,weight:F.hw,w:W-pad*2,up:F.up},u*8,2);L.push(T('headline',C.headline,pad,by-u*6-hs*2.1,W-pad*2,hs,{font:F.h,weight:F.hw,color:'#fff',align:'center',up:F.up,lh:1.05}));
 const cs=u*3.6,cw=mw(C.cta,{font:F.b,weight:700},cs)+cs*2.6,ch=cs*2.5,cy=by+bh+u*(m==='po'?14:9);L.push(R('ctabg',(W-cw)/2,cy,cw,ch,'#fff',{r:ch/2}),T('cta',C.cta,(W-cw)/2,cy+(ch-cs)/2,cw,cs,{font:F.b,weight:700,color:P.dark,align:'center',lh:1}));
 L.push(T('terms',C.terms,pad,H-pad-u*3,W-pad*2,u*2.4,{font:F.b,weight:500,color:'#fff',align:'center',op:.8}),brandT(k,pad,pad,W-pad*2,'#fff','center',u*3));return{bg,L}}},
{id:'survey',n:'Survey invite',cat:['post','story','ad'],def:{headline:'Earn ₹50 for 10 minutes of your time',sub:'New surveys matched to your profile, every day.',cta:'Start earning'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.bg1,P.bg2,160);if(m==='wide'||m==='tall')return strip(k,bg);const ink=P.light?P.dark:P.ink;const L=[];
 const coin=(i,x,y,s)=>[E('coin'+i,x,y,s,s,grad('#fef3c7','#f59e0b',135),{stroke:'#b45309',sw:s*.04}),E('coinin'+i,x+s*.13,y+s*.13,s*.74,s*.74,'none',{stroke:'#fff7',sw:s*.03}),T('coint'+i,'₹',x,y+s*.2,s,s*.55,{font:'Poppins',weight:800,color:'#92400e',align:'center',lh:1})];
 if(m==='la')L.push(...coin(1,W*.66,H*.18,u*26),...coin(2,W*.82,H*.5,u*16),...coin(3,W*.6,H*.62,u*12));else L.push(...coin(1,W*.58,pad*.8,u*28),...coin(2,W*.8,pad*.8+u*24,u*14),...coin(3,W*.52,pad*.8+u*26,u*10));
 const tw=m==='la'?W*.52:W-pad*2,top=m==='la'?pad:pad+u*34;L.push(...vcenter(k,pad,tw,{hs:u*(m==='po'?11:10),hmax:4,ss:u*3.8,hc:ink,sc:ink,cf:'#fff',cc:P.dark},top,H-pad*1.8));L.push(brandT(k,pad,pad*.8,W*.45,ink));return{bg,L}}},
{id:'editorial',n:'Minimal editorial',cat:['post','story','print','pres'],def:{headline:'What 10,000 Indians told us about saving money',tag:'RESEARCH NOTE · NO. 07',cta:'Read the report'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=P.light?P.bg1:P.soft;if(m==='wide'||m==='tall')return strip(k,P.light?P.bg1:P.soft,{ink:P.dark,darkbg:1,cf:P.dark,cc:'#fff'});const L=[];const acc=P.light?P.acc:P.bg2;
 L.push(T('tag',C.tag,pad,pad,W-pad*2,u*2.3,{font:F.b,weight:700,color:acc,ls:.22}),R('rule',pad,pad+u*5,W-pad*2,Math.max(1,u*.25),P.dark,{op:.8}));
 const tw=m==='la'?W*.5:W-pad*2;if(m==='la')L.push(I('photo',W*.6,pad,W*.4-pad,H-pad*2,{r:0}));
 L.push(...vcenter(k,pad,tw,{hs:u*(m==='po'?10:8.5),hmax:5,hfont:'DM Serif Display',hw:400,up:0,ss:u*3.2,hc:P.dark,sc:'#57534e',sop:1,cf:P.dark,cc:'#fff',cr:0},pad+u*8,H-pad*1.6));
 L.push(T('brand',C.brand,pad,H-pad-u*2.4,W*.5,u*2.4,{font:F.b,weight:700,color:P.dark,ls:.1,up:1}));return{bg,L}}},
{id:'spot',n:'Product spotlight',cat:['post','story','ad'],def:{headline:'Meet the new rewards card',sub:'Earn points on every survey and redeem instantly.',cta:'Get yours'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.bg2,P.bg1,180);if(m==='wide'||m==='tall')return strip(k,bg);const L=[];const ink=P.light?P.dark:P.ink;
 const s=m==='la'?H*.66:Math.min(W,H)*.52,cx=m==='la'?W*.7:W/2,cy=m==='la'?H/2:H*(m==='po'?.55:.56);
 L.push(E('halo',cx-s*.75,cy-s*.75,s*1.5,s*1.5,P.acc2,{op:.35,blur:u*8}),E('ring',cx-s*.6,cy-s*.6,s*1.2,s*1.2,'none',{stroke:P.acc,sw:u*.6,op:.9}),I('photo',cx-s/2,cy-s/2,s,s,{shape:'circle'}));
 L.push(...pill(k,'price',C.price,cx+s*.32,cy+s*.28,u*3.4,P.acc,P.dark));
 if(m==='la')L.push(...vcenter(k,pad,W*.44,{hs:u*10,hmax:3,ss:u*3.4,hc:ink,sc:ink,cf:'#fff',cc:P.dark},pad,H-pad));
 else{const hs=fit(C.headline,{font:F.h,weight:F.hw,w:W-pad*2,up:F.up},u*9,2);L.push(T('headline',C.headline,pad,pad*1.1,W-pad*2,hs,{font:F.h,weight:F.hw,color:ink,align:'center',lh:1.05,up:F.up}));const cs=u*3.4,cw=mw(C.cta,{font:F.b,weight:700},cs)+cs*2.6,ch=cs*2.5;L.push(R('ctabg',(W-cw)/2,H-pad-ch,cw,ch,'#fff',{r:ch/2}),T('cta',C.cta,(W-cw)/2,H-pad-ch+(ch-cs)/2,cw,cs,{font:F.b,weight:700,color:P.dark,align:'center',lh:1}))}
 return{bg,L}}},
{id:'tips',n:'3 tips list / carousel',cat:['post','story','pres','print'],def:{headline:'3 ways to earn faster',cta:'Start now'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=P.soft;if(m==='wide'||m==='tall')return strip(k,grad(P.bg1,P.bg2,135));const L=[];
 const hs=fit(C.headline,{font:F.h,weight:F.hw,w:W-pad*2,up:F.up},u*(m==='la'?8:10),2);L.push(T('headline',C.headline,pad,pad,W-pad*2,hs,{font:F.h,weight:F.hw,color:P.dark,lh:1.05,up:F.up}));
 const top=pad+hs*2.3+u*4,bot=H-pad-u*12,rh=(bot-top)/3;['l1','l2','l3'].forEach((key,i)=>{const y=top+rh*i,cs=Math.min(u*11,rh*.7);L.push(R('row'+i,pad,y,W-pad*2,rh-u*2,'#ffffff',{r:u*3}),E('num'+i,pad+u*3,y+(rh-u*2-cs)/2,cs,cs,P.bg2),T('numt'+i,String(i+1),pad+u*3,y+(rh-u*2-cs)/2+cs*.22,cs,cs*.55,{font:F.h,weight:800,color:'#fff',align:'center',lh:1}),T(key,C[key],pad+u*6+cs,y+(rh-u*2)/2-u*2.4,W-pad*2-cs-u*9,u*(m==='la'?3.6:4.2),{font:F.b,weight:700,color:P.dark,lh:1.2}))});
 L.push(R('foot',0,H-u*10,W,u*10,P.bg2),T('brand',C.brand,pad,H-u*6.6,W*.5,u*3.2,{font:F.h,weight:800,color:'#fff'}),T('cta',C.cta+'  →',W/2,H-u*6.4,W/2-pad,u*3,{font:F.b,weight:700,color:'#fff',align:'right'}));return{bg,L}}},
{id:'thumb',n:'Video thumbnail',cat:['thumb','post'],def:{headline:'I tried 30 survey apps. Only 3 paid.',badge:'NEW'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.dark,P.bg2,120);if(m==='wide'||m==='tall')return strip(k,bg);const L=[];
 const pw=m==='la'?W*.42:W*.9,ph=m==='la'?H:H*.45;L.push(E('glow',W-pw,H*.1,pw*1.1,pw*1.1,P.acc,{op:.35,blur:u*10}),I('photo',m==='la'?W-pw:(W-pw)/2,m==='la'?0:H-ph-pad,pw,ph,{r:m==='la'?0:u*4}));
 const tw=m==='la'?W*.56:W-pad*2;const hs=fit(C.headline,{font:'Bebas Neue',weight:400,w:tw,up:1},u*(m==='la'?17:15),3);const Hh=T('headline',C.headline,pad,0,tw,hs,{font:'Bebas Neue',weight:400,color:'#fff',up:1,lh:.95,stroke:'#000',sw:hs*.06,shadow:1});const hh=th(Hh);Hh.y=m==='la'?(H-hh)/2:pad*1.8;
 L.push(R('hl',pad-u,Hh.y+hs*.05,Math.min(tw,mw(wrap(Hh,hs)[0],Hh,hs))+u*2,hs*.95,P.acc,{rot:-1.5,op:.95}),Hh);L.push(...pill(k,'badge',C.badge,pad,pad*.7,u*2.8,'#ef4444','#fff'));
 L.push(PA('arrow','M5 12h14M13 6l6 6-6 6',m==='la'?W*.5:W*.75,m==='la'?H*.68:Hh.y+hh+u*2,u*13,{stroke:P.acc,sw:3}));return{bg,L}}},
{id:'hiring',n:'We are hiring',cat:['post','story','ad'],def:{headline:'We’re hiring',sub:'Join a research team that works with brands in 40+ countries.',cta:'Apply now'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=P.dark;if(m==='wide'||m==='tall')return strip(k,grad(P.dark,P.bg1,90));const L=[E('blob1',W*.5,-H*.2,W*.9,W*.9,P.bg2,{op:.5,blur:u*12})];
 const tw=m==='la'?W*.55:W-pad*2;const blk=textBlock(k,pad,0,tw,{hs:u*(m==='la'?14:16),hmax:2,ss:u*3.6,hc:'#fff',sc:'#fff',cf:P.acc,cc:P.dark});
 const roles=C.roles.split(',').map(s=>s.trim()).filter(Boolean).slice(0,4);let rx=m==='la'?W*.62:pad,ry=m==='la'?pad*1.5:0;const chips=[];const rs=u*3;
 roles.forEach((r,i)=>{const cw=mw(r,{font:F.b,weight:700},rs)+rs*2.4;if(m!=='la'&&rx+cw>W-pad){rx=pad;ry+=rs*3}chips.push(R('role'+i,rx,ry,cw,rs*2.3,'none',{stroke:P.acc,sw:u*.35,r:rs*1.15}),T('rolet'+i,r,rx,ry+rs*.62,cw,rs,{font:F.b,weight:700,color:'#fff',align:'center',lh:1}));if(m==='la'){ry+=rs*3.2}else rx+=cw+u*2});
 if(m==='la'){L.push(...vcenter(k,pad,tw,{hs:u*14,hmax:2,ss:u*3.6,hc:'#fff',sc:'#fff',cf:P.acc,cc:P.dark},pad,H-pad),...shift(chips,0,(H-ry)/2-pad*1.5))}
 else{const y0=pad*1.6;L.push(...shift(blk.L,0,y0),...shift(chips,0,y0+blk.h+u*6))}
 L.push(brandT(k,pad,pad*.7,W*.6,P.acc,'left',u*2.8));return{bg,L}}},
{id:'greet',n:'Festive greeting',cat:['post','story','print'],def:{headline:'Happy New Year',sub:'Wishing you a year full of good opinions and great rewards.',cta:'From all of us'},fn(k){const{W,H,u,P,C,F,m,pad}=k;const bg=grad(P.bg1,P.bg2,180);if(m==='wide'||m==='tall')return strip(k,bg);const L=[];const s=Math.min(W,H);
 [1,.78,.56].forEach((f,i)=>L.push(E('ring'+i,W/2-s*f/2,H/2-s*f/2,s*f,s*f,'none',{stroke:P.acc,sw:u*(0.5-i*.1),op:.35+i*.15})));
 for(let i=0;i<10;i++){const a=i/10*Math.PI*2;L.push(E('dot'+i,W/2+Math.cos(a)*s*.45-u,H/2+Math.sin(a)*s*.45-u,u*2,u*2,P.acc,{op:.9}))}
 const hs=fit(C.headline,{font:'Caveat',weight:700,w:W*.8},u*18,2);L.push(T('headline',C.headline,W*.1,H/2-hs*1.05,W*.8,hs,{font:'Caveat',weight:700,color:'#fff',align:'center',lh:1,shadow:1}));
 L.push(T('sub',C.sub,W*.18,H/2+u*3,W*.64,u*3.4,{font:F.b,weight:500,color:'#fff',align:'center',lh:1.4,op:.9}),brandT(k,pad,H-pad-u*3,W-pad*2,'#fff','center'));return{bg,L}}},
/* logos */
{id:'logo-badge',n:'Logo · circle badge',cat:['logo'],logo:1,fn(k){const{W,H,u,P,C,F,m}=k;const s=Math.min(W,H);const L=[];const ini=C.logo.split(/(?=[A-Z0-9])| /).map(x=>x[0]).join('').slice(0,2).toUpperCase();
 if(m==='la'||m==='wide'){const d=H*.62,x=H*.19;L.push(E('mark',x,(H-d)/2,d,d,grad(P.bg2,P.bg1,135)),T('ini',ini,x,(H-d*.42)/2,d,d*.42,{font:F.h,weight:F.hw,color:'#fff',align:'center',lh:1}));const tw=W-x*2-d-H*.12;const ls=fit(C.logo,{font:F.h,weight:F.hw,w:tw},H*.3,1);L.push(T('logo',C.logo,x+d+H*.12,H/2-ls*.78,tw,ls,{font:F.h,weight:F.hw,color:P.dark,lh:1}),T('slogan',C.slogan,x+d+H*.12,H/2+ls*.35,tw,ls*.38,{font:F.b,weight:600,color:P.bg2,ls:.08}))}
 else{const d=s*.46;L.push(E('mark',(W-d)/2,H*.16,d,d,grad(P.bg2,P.bg1,135)),E('markring',(W-d)/2-s*.03,H*.16-s*.03,d+s*.06,d+s*.06,'none',{stroke:P.bg2,sw:s*.008,op:.5}),T('ini',ini,(W-d)/2,H*.16+d*.29,d,d*.42,{font:F.h,weight:F.hw,color:'#fff',align:'center',lh:1}));const ls=fit(C.logo,{font:F.h,weight:F.hw,w:W*.84},s*.11,1);L.push(T('logo',C.logo,W*.08,H*.7,W*.84,ls,{font:F.h,weight:F.hw,color:P.dark,align:'center',lh:1}),T('slogan',C.slogan,W*.1,H*.7+ls*1.25,W*.8,ls*.36,{font:F.b,weight:600,color:P.bg2,align:'center',ls:.08}))}
 return{bg:'#ffffff',L}}},
{id:'logo-word',n:'Logo · wordmark',cat:['logo'],logo:1,fn(k){const{W,H,P,C,F}=k;const L=[];const w=W*.8;const ls=fit(C.logo,{font:F.h,weight:F.hw,w:w*.92},Math.min(H*.32,W*.16),1);const tw=mw(C.logo,{font:F.h,weight:F.hw},ls);const x=(W-tw-ls*.32)/2;
 L.push(T('logo',C.logo,x,H/2-ls*.7,tw+4,ls,{font:F.h,weight:F.hw,color:P.dark,lh:1}),E('dot',x+tw+ls*.06,H/2+ls*.02,ls*.26,ls*.26,P.bg2),T('slogan',C.slogan,W*.1,H/2+ls*.55,W*.8,ls*.3,{font:F.b,weight:600,color:'#64748b',align:'center',ls:.18,up:1}));return{bg:'#ffffff',L}}},
{id:'logo-hex',n:'Logo · hex emblem',cat:['logo'],logo:1,fn(k){const{W,H,P,C,F,m}=k;const s=Math.min(W,H);const L=[];const ini=C.logo.split(/(?=[A-Z0-9])| /).map(x=>x[0]).join('').slice(0,2).toUpperCase();const hex='M50 3 93 27v46L50 97 7 73V27Z';
 const d=m==='la'||m==='wide'?H*.66:s*.44,x=m==='la'||m==='wide'?H*.17:(W-d)/2,y=m==='la'||m==='wide'?(H-d)/2:H*.14;
 L.push(PA('hex',hex,x,y,d,{vb:100,fill:grad(P.bg1,P.bg2,160)}),PA('hexline',hex,x+d*.08,y+d*.08,d*.84,{vb:100,stroke:P.acc,sw:2.2,op:.8}),T('ini',ini,x,y+d*.3,d,d*.38,{font:F.h,weight:F.hw,color:'#fff',align:'center',lh:1}));
 if(m==='la'||m==='wide'){const tw=W-x*2-d-H*.12;const ls=fit(C.logo,{font:F.h,weight:F.hw,w:tw},H*.3,1);L.push(T('logo',C.logo,x+d+H*.12,H/2-ls*.78,tw,ls,{font:F.h,weight:F.hw,color:P.dark,lh:1}),T('slogan',C.slogan,x+d+H*.12,H/2+ls*.35,tw,ls*.38,{font:F.b,weight:600,color:P.bg2,ls:.08}))}
 else{const ls=fit(C.logo,{font:F.h,weight:F.hw,w:W*.84},s*.11,1);L.push(T('logo',C.logo,W*.08,H*.68,W*.84,ls,{font:F.h,weight:F.hw,color:P.dark,align:'center',lh:1}),T('slogan',C.slogan,W*.1,H*.68+ls*1.25,W*.8,ls*.36,{font:F.b,weight:600,color:P.bg2,align:'center',ls:.08}))}return{bg:'#ffffff',L}}},
{id:'logo-stack',n:'Logo · app icon',cat:['logo'],logo:1,fn(k){const{W,H,P,C,F,m}=k;const s=Math.min(W,H);const L=[];const d=m==='la'||m==='wide'?H*.62:s*.42,x=m==='la'||m==='wide'?H*.19:(W-d)/2,y=m==='la'||m==='wide'?(H-d)/2:H*.15;
 L.push(R('tile',x,y,d,d,grad(P.bg2,P.bg1,135),{r:d*.24}),E('tileglow',x+d*.1,y-d*.1,d*.7,d*.5,'#ffffff',{op:.18,blur:d*.08}),PA('icon',IC.spark,x+d*.2,y+d*.2,d*.6,{stroke:'#fff',sw:2}));
 if(m==='la'||m==='wide'){const tw=W-x*2-d-H*.12;const ls=fit(C.logo,{font:F.h,weight:F.hw,w:tw},H*.3,1);L.push(T('logo',C.logo,x+d+H*.12,H/2-ls*.78,tw,ls,{font:F.h,weight:F.hw,color:P.dark,lh:1}),T('slogan',C.slogan,x+d+H*.12,H/2+ls*.35,tw,ls*.38,{font:F.b,weight:600,color:P.bg2,ls:.08}))}
 else{const ls=fit(C.logo,{font:F.h,weight:F.hw,w:W*.84},s*.11,1);L.push(T('logo',C.logo,W*.08,H*.68,W*.84,ls,{font:F.h,weight:F.hw,color:P.dark,align:'center',lh:1}),T('slogan',C.slogan,W*.1,H*.68+ls*1.25,W*.8,ls*.36,{font:F.b,weight:600,color:P.bg2,align:'center',ls:.08}))}return{bg:'#ffffff',L}}}];
export const TP=id=>TPL.find(t=>t.id===id)||TPL[0];const PP=id=>PAL.find(p=>p.id===id)||PAL[0];const FF=id=>FP.find(f=>f.id===id)||FP[0];
/* ── Build layers for a page ── */
export const CKEYS=Object.keys(C0);
export const STY=['color','fill','font','weight','align','lh','ls','up','it','op','rot','blur','r','stroke','sw','shadow','flt','shape','src','anim','hide','lock','cedit'];
export function build(doc,pg,W=doc.W,H=doc.H){const P=PP(doc.pal),F=FF(doc.font),m=mode(W,H),u=Math.min(W,H)/100;const k={W,H,u,P,F,C:pg.C,m,pad:u*7};
 const out=TP(pg.tpl).fn(k);const ov=pg.ov;const L=out.L.map((l,i)=>{const o=ov[l.rid];let x={...l,lid:'t'+i};if(o){STY.forEach(s=>{if(o[s]!==undefined)x[s]=o[s]});if(o.text!==undefined&&!CKEYS.includes(l.rid))x.text=o.text;if(o.sk)x.size*=o.sk;if(o.dx)x.x+=o.dx*W;if(o.dy)x.y+=o.dy*H;if(o.wk){x.w*=o.wk;if(x.t!=='text')x.h*=(o.hk||o.wk)}else if(o.hk)x.h*=o.hk}return x}).filter(l=>!(ov[l.rid]&&ov[l.rid].del));
 const sx=W/pg.bw,sy=H/pg.bh,s=Math.min(sx,sy);pg.custom.forEach((c,i)=>L.push({...c,lid:'c'+i,custom:1,x:c.x*sx,y:c.y*sy,w:c.w*s,h:c.h*s,size:c.size?c.size*s:undefined}));
 return{bg:ov.__bg||out.bg,L,W,H}}
/* ── SVG renderer ── */
export const gcoords=(a,x,y,w,h)=>{const r=(a||0)*Math.PI/180,vx=Math.sin(r),vy=-Math.cos(r),Lh=(Math.abs(w*vx)+Math.abs(h*vy))/2,cx=x+w/2,cy=y+h/2;return[cx-vx*Lh,cy-vy*Lh,cx+vx*Lh,cy+vy*Lh]};
let gid=0;
export function fillOf(f,defs,x,y,w,h){if(!f||typeof f==='string')return f||'none';const id='g'+(++gid),[x1,y1,x2,y2]=gcoords(f.a,x,y,w,h);defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${f.g[0]}"/><stop offset="1" stop-color="${f.g[1]}"/></linearGradient>`);return `url(#${id})`}
export const FLT={none:'',mono:'grayscale(1)',warm:'sepia(.35) saturate(1.3)',cool:'hue-rotate(15deg) saturate(1.1) brightness(1.05)',vivid:'saturate(1.6) contrast(1.1)',fade:'contrast(.85) brightness(1.1) saturate(.8)'};
export function layerSvg(l,defs,edit){if(l.hide)return'';const rot=l.rot?` transform="rotate(${l.rot} ${l.x+l.w/2} ${l.y+(l.t==='text'?th(l):l.h)/2})"`:'';const op=l.op!=null&&l.op!==1?` opacity="${l.op}"`:'';let flt='';
 if(l.blur){const id='b'+(++gid);defs.push(`<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${l.blur}"/></filter>`);flt=` filter="url(#${id})"`}
 const da=edit?` data-lid="${l.lid}" style="cursor:${l.lock?'default':'move'}"`:'';const st=l.stroke&&l.stroke!=='none'?` stroke="${l.stroke}" stroke-width="${l.sw||1}"`:'';
 if(l.t==='rect')return `<rect x="${l.x}" y="${l.y}" width="${Math.max(0,l.w)}" height="${Math.max(0,l.h)}" rx="${l.r||0}" fill="${fillOf(l.fill,defs,l.x,l.y,l.w,l.h)}"${st}${op}${rot}${flt}${da}/>`;
 if(l.t==='ell')return `<ellipse cx="${l.x+l.w/2}" cy="${l.y+l.h/2}" rx="${Math.max(0,l.w/2)}" ry="${Math.max(0,l.h/2)}" fill="${fillOf(l.fill,defs,l.x,l.y,l.w,l.h)}"${st}${op}${rot}${flt}${da}/>`;
 if(l.t==='path'){const sc=l.w/(l.vb||24);return `<g transform="${l.rot?`rotate(${l.rot} ${l.x+l.w/2} ${l.y+l.h/2}) `:''}translate(${l.x} ${l.y}) scale(${sc})"${op}${da}><rect width="${l.vb||24}" height="${l.vb||24}" fill="transparent"/><path d="${l.d}" fill="${fillOf(l.fill,defs,0,0,l.vb||24,l.vb||24)}" stroke="${l.stroke}" stroke-width="${l.sw}" stroke-linecap="round" stroke-linejoin="round"/></g>`}
 if(l.t==='img'){const id='c'+(++gid);defs.push(`<clipPath id="${id}">${l.shape==='circle'?`<ellipse cx="${l.x+l.w/2}" cy="${l.y+l.h/2}" rx="${l.w/2}" ry="${l.h/2}"/>`:`<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="${l.r||0}"/>`}</clipPath>`);
  const inner=l.src?`<image href="${l.src}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" preserveAspectRatio="xMidYMid slice" style="filter:${FLT[l.flt||'none']||'none'}"/>`:`<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" fill="${fillOf({g:['#cbd5e1','#94a3b8'],a:160},defs,l.x,l.y,l.w,l.h)}"/><circle cx="${l.x+l.w*.3}" cy="${l.y+l.h*.32}" r="${Math.min(l.w,l.h)*.09}" fill="#ffffff" opacity=".7"/><path d="M${l.x} ${l.y+l.h} L${l.x+l.w*.38} ${l.y+l.h*.55} L${l.x+l.w*.58} ${l.y+l.h*.75} L${l.x+l.w*.75} ${l.y+l.h*.6} L${l.x+l.w} ${l.y+l.h} Z" fill="#ffffff" opacity=".45"/>${edit?`<text x="${l.x+l.w/2}" y="${l.y+l.h-Math.min(l.w,l.h)*.08}" text-anchor="middle" font-family="Inter" font-weight="700" font-size="${Math.max(10,Math.min(l.w,l.h)*.07)}" fill="#334155">Add your photo</text>`:''}`;
  return `<g clip-path="url(#${id})"${op}${rot}${da}>${inner}</g>`}
 if(l.t==='text'){const lines=wrap(l,l.size),lh=l.size*(l.lh||1.15);const ax=l.align==='center'?l.x+l.w/2:l.align==='right'?l.x+l.w:l.x,an=l.align==='center'?'middle':l.align==='right'?'end':'start';let sh='';
  if(l.shadow){const id='s'+(++gid);defs.push(`<filter id="${id}" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="${l.size*.06}" stdDeviation="${l.size*.08}" flood-color="#000" flood-opacity=".45"/></filter>`);sh=` filter="url(#${id})"`}
  const fw=l.w,hh=lines.length*lh;return `<g${rot}${op}${da}><rect x="${l.x}" y="${l.y}" width="${fw}" height="${hh}" fill="transparent"/><text x="${ax}" y="${l.y}" font-family="${esc(ffam(l.font))}" font-weight="${l.weight||400}" font-size="${l.size}"${l.it?' font-style="italic"':''} fill="${l.color}" text-anchor="${an}"${l.ls?` letter-spacing="${l.ls*l.size}"`:''}${l.stroke?` stroke="${l.stroke}" stroke-width="${l.sw||2}" paint-order="stroke" stroke-linejoin="round"`:''}${sh}>${lines.map((t,i)=>`<tspan x="${ax}" y="${l.y+l.size*.8+i*lh}">${esc(t)}</tspan>`).join('')}</text></g>`}
 return''}
export function svgDoc(d,dispW,edit,sel){const defs=[];const body=d.L.map(l=>layerSvg(l,defs,edit)).join('');const bgf=fillOf(d.bg,defs,0,0,d.W,d.H);let ov='';
 if(edit&&sel){const l=d.L.find(x=>x.lid===sel);if(l){const h=l.t==='text'?th(l):l.h,hs=Math.max(d.W,d.H)/80;ov=`<g pointer-events="none"${l.rot?` transform="rotate(${l.rot} ${l.x+l.w/2} ${l.y+h/2})"`:''}><rect x="${l.x}" y="${l.y}" width="${l.w}" height="${h}" fill="none" stroke="#7c3aed" stroke-width="${hs*.25}" stroke-dasharray="${hs*.8} ${hs*.5}"/></g>${l.lock?'':`<rect data-h="se" x="${l.x+l.w-hs/2}" y="${l.y+h-hs/2}" width="${hs}" height="${hs}" rx="${hs*.2}" fill="#7c3aed" stroke="#fff" stroke-width="${hs*.15}" style="cursor:nwse-resize"/>`}`}}
 const dh=dispW*d.H/d.W;return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.W} ${d.H}" width="${dispW}" height="${dh}"${edit?' id="dsvg"':''}><defs>${defs.join('')}</defs><rect width="${d.W}" height="${d.H}" fill="${bgf}"/>${body}${edit?`<line id="gdv" x1="${d.W/2}" y1="0" x2="${d.W/2}" y2="${d.H}" stroke="#ec4899" stroke-width="${d.W/400}" opacity="0"/><line id="gdh" x1="0" y1="${d.H/2}" x2="${d.W}" y2="${d.H/2}" stroke="#ec4899" stroke-width="${d.W/400}" opacity="0"/>`:''}${ov}</svg>`}
/* ── Canvas renderer (export, animation, video) ── */
export const IMGC={};const loadImg=src=>IMGC[src]?Promise.resolve(IMGC[src]):new Promise(r=>{const i=new Image();i.onload=()=>{IMGC[src]=i;r(i)};i.onerror=()=>r(null);i.src=src});
const cfill=(ctx,f,x,y,w,h)=>{if(!f||typeof f==='string')return f||'transparent';const[x1,y1,x2,y2]=gcoords(f.a,x,y,w,h),g=ctx.createLinearGradient(x1,y1,x2,y2);g.addColorStop(0,f.g[0]);g.addColorStop(1,f.g[1]);return g};
export const ease=p=>1-Math.pow(1-p,3);
export function drawDoc(ctx,d,sc,t=null,dur=4){ctx.save();ctx.scale(sc,sc);ctx.fillStyle=cfill(ctx,d.bg,0,0,d.W,d.H);ctx.fillRect(0,0,d.W,d.H);let ai=0;
 d.L.forEach(l=>{if(l.hide)return;ctx.save();let op=l.op??1,dx=0,dy=0,s=1;if(t!=null&&l.anim&&l.anim!=='none'){const st=.15+ai*.14;ai++;const p=ease(Math.min(1,Math.max(0,(t-st)/.6)));op*=p;if(l.anim==='up')dy=(1-p)*d.H*.06;if(l.anim==='left')dx=-(1-p)*d.W*.08;if(l.anim==='zoom'||l.anim==='pop')s=l.anim==='pop'?.4+.6*p:.85+.15*p}
  ctx.globalAlpha=op;const h=l.t==='text'?th(l):l.h,cx=l.x+l.w/2+dx,cy=l.y+h/2+dy;ctx.translate(cx,cy);if(l.rot)ctx.rotate(l.rot*Math.PI/180);if(s!==1)ctx.scale(s,s);ctx.translate(-l.w/2,-h/2);const X=0,Y=0;
  if(l.blur)ctx.filter=`blur(${l.blur*sc}px)`;
  if(l.t==='rect'||l.t==='ell'){ctx.beginPath();if(l.t==='ell')ctx.ellipse(l.w/2,l.h/2,Math.max(0,l.w/2),Math.max(0,l.h/2),0,0,Math.PI*2);else ctx.roundRect(X,Y,Math.max(0,l.w),Math.max(0,l.h),Math.min(l.r||0,l.w/2,l.h/2));if(l.fill&&l.fill!=='none'){ctx.fillStyle=cfill(ctx,l.fill,0,0,l.w,l.h);ctx.fill()}if(l.stroke&&l.stroke!=='none'){ctx.filter='none';ctx.strokeStyle=l.stroke;ctx.lineWidth=l.sw||1;ctx.stroke()}}
  else if(l.t==='path'){const k=l.w/(l.vb||24);ctx.scale(k,k);const p=new Path2D(l.d);ctx.lineCap='round';ctx.lineJoin='round';if(l.fill&&l.fill!=='none'){ctx.fillStyle=cfill(ctx,l.fill,0,0,l.vb||24,l.vb||24);ctx.fill(p)}if(l.stroke&&l.stroke!=='none'){ctx.strokeStyle=l.stroke;ctx.lineWidth=l.sw;ctx.stroke(p)}}
  else if(l.t==='img'){ctx.beginPath();if(l.shape==='circle')ctx.ellipse(l.w/2,l.h/2,l.w/2,l.h/2,0,0,Math.PI*2);else ctx.roundRect(0,0,l.w,l.h,l.r||0);ctx.clip();const im=l.src&&IMGC[l.src];if(im){const r=Math.max(l.w/im.width,l.h/im.height),sw=l.w/r,sh=l.h/r;ctx.filter=FLT[l.flt||'none']||'none';ctx.drawImage(im,(im.width-sw)/2,(im.height-sh)/2,sw,sh,0,0,l.w,l.h)}else{ctx.fillStyle=cfill(ctx,{g:['#cbd5e1','#94a3b8'],a:160},0,0,l.w,l.h);ctx.fillRect(0,0,l.w,l.h)}}
  else if(l.t==='text'){ctx.font=fstr(l,l.size);ctx.fillStyle=l.color;ctx.textAlign=l.align==='center'?'center':l.align==='right'?'right':'left';if('letterSpacing' in ctx)ctx.letterSpacing=(l.ls||0)*l.size+'px';const ax=l.align==='center'?l.w/2:l.align==='right'?l.w:0,lh=l.size*(l.lh||1.15);
   if(l.shadow){ctx.shadowColor='rgba(0,0,0,.45)';ctx.shadowBlur=l.size*.16*sc;ctx.shadowOffsetY=l.size*.06*sc}
   wrap(l,l.size).forEach((tx,i)=>{const y=l.size*.8+i*lh;if(l.stroke){ctx.lineJoin='round';ctx.strokeStyle=l.stroke;ctx.lineWidth=(l.sw||2)*2;ctx.strokeText(tx,ax,y)}ctx.fillText(tx,ax,y)})}
  ctx.restore()});ctx.restore()}
export async function toCanvas(d,maxPx=2400){await document.fonts.ready;await Promise.all(d.L.filter(l=>l.t==='img'&&l.src).map(l=>loadImg(l.src)));const sc=Math.min(1,maxPx/Math.max(d.W,d.H));const c=document.createElement('canvas');c.width=Math.round(d.W*sc);c.height=Math.round(d.H*sc);drawDoc(c.getContext('2d'),d,sc);return c}
export const dl=(url,name)=>{const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove()};
export const slug=s=>(s||'design').replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-')||'design';
/* ── Documents ── */
export const newPage=(tpl,C,W,H)=>({tpl,C:{...C0,...(TP(tpl).def||{}),...(C||{})},ov:{},custom:[],bw:W,bh:H});
export const newDoc=(tpl='hero',sz='ig-sq',pal='royal',font='jak',name)=>{const s=SZ[sz];const d={id:'d'+Date.now()+Math.random().toString(36).slice(2,5),name:name||TP(tpl).n,sz,W:s.w,H:s.h,pal,font,pages:[],pg:0,dur:4,status:'Draft',comments:[{who:'Aditi',txt:'Can we make the button yellow?',when:'10:20'}],perf:null};d.pages.push(newPage(tpl,{brand:PP(pal).brand||C0.brand},s.w,s.h));return d};
export { FF, PP, brandT, cfill, ffam, loadImg, pill, vcenter };
