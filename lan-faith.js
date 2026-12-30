/* Direct WebRTC connection: no signaling server, STUN, TURN, or analytics.
 * The two QR codes carry only the temporary connection description, not worship data. */
(function(root){
'use strict';
const TAG='LFS1', LIMIT=32768, TTL=180000;
const tr=(lang,a,d,e)=>lang==='de'?d:lang==='en'?e:a;
function localHost(s){
 if(/^[a-z0-9-]+\.local$/i.test(s))return true;
 if(/^f[cd][0-9a-f]{2}:/i.test(s)||/^fe[89ab][0-9a-f]:/i.test(s)||s==='::1')return true;
 const p=s.split('.').map(Number);
 return p.length===4&&p.every(n=>Number.isInteger(n)&&n>=0&&n<=255)&&
 (p[0]===10||p[0]===127||p[0]===192&&p[1]===168||p[0]===172&&p[1]>=16&&p[1]<=31||p[0]===169&&p[1]===254);
}
function safeSDP(sdp){
 if(typeof sdp!=='string'||sdp.length>12000||!sdp.startsWith('v=0'))throw Error('sdp');
 const lines=sdp.split(/\r?\n/), candidates=lines.filter(x=>x.startsWith('a=candidate:'));
 if(!candidates.length)throw Error('no-local-candidate');
 if(candidates.some(l=>{const a=l.slice(12).split(/\s+/);return a[6]!=='typ'||a[7]!=='host'||!localHost(a[4])}))throw Error('non-local-candidate');
 if(lines.filter(l=>l.startsWith('m=')).some(l=>!l.startsWith('m=application ')))throw Error('media');
 return sdp;
}
function encode(id,desc){return TAG+'.'+id+'.'+desc.type+'.'+btoa(safeSDP(desc.sdp))}
function decode(code,type,id){
 if(typeof code!=='string'||code.length>17000)throw Error('code');
 const parts=code.trim().split('.');
 if(parts.length!==4||parts[0]!==TAG||!/^[a-f0-9]{32}$/.test(parts[1])||parts[2]!==type||id&&parts[1]!==id)throw Error('code');
 return {id:parts[1],desc:{type,sdp:safeSDP(atob(parts[3]))}};
}
function randomId(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')}
function el(tag,txt){let e=document.createElement(tag);if(txt!=null)e.textContent=txt;return e}
function makeUI(lang,title){
 const rtl=lang==='ar';let box=el('div');box.dir=rtl?'rtl':'ltr';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
 Object.assign(box.style,{position:'fixed',inset:'0',zIndex:'2147483647',background:'#f6ebda',color:'#2b1e14',overflow:'auto',fontFamily:'system-ui,sans-serif',padding:'max(18px,env(safe-area-inset-top)) 16px max(18px,env(safe-area-inset-bottom))'});
 let panel=el('div');Object.assign(panel.style,{maxWidth:'460px',margin:'0 auto',padding:'16px',background:'#fff9ee',border:'2px solid #2b1e14',borderRadius:'18px',boxShadow:'0 4px 0 #2b1e14'});
 let head=el('h2',title),status=el('p'),content=el('div'),cancel=el('button',tr(lang,'إلغاء','Abbrechen','Cancel'));
 status.setAttribute('aria-live','polite');status.style.lineHeight='1.5';
 function button(t,fn){let b=el('button',t);Object.assign(b.style,{display:'block',width:'100%',padding:'13px',margin:'10px 0',border:'2px solid #2b1e14',borderRadius:'12px',background:'#b5eddb',color:'#2b1e14',fontSize:'17px',fontWeight:'700'});b.onclick=fn;return b}
 Object.assign(cancel.style,{display:'block',margin:'14px auto',padding:'12px 20px',border:'1px solid #685746',background:'#fff',borderRadius:'12px',fontSize:'16px'});
 panel.append(head,status,content,cancel);box.append(panel);document.body.append(box);
 return {box,status,content,cancel,button,clear(){content.replaceChildren()},remove(){box.remove()}};
}
async function gather(pc){
 if(pc.iceGatheringState==='complete')return;
 await new Promise((ok,no)=>{
  const timer=setTimeout(()=>{pc.removeEventListener('icegatheringstatechange',done);no(Error('gather-timeout'))},12000);
  function done(){if(pc.iceGatheringState==='complete'){clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',done);ok()}}
  pc.addEventListener('icegatheringstatechange',done);done();
 });
}
function makePeerUI(lang,role,childId,payload){
 return new Promise(resolve=>{
  let ui=makeUI(lang,tr(lang,'مشاركة السجل داخل المنزل','Im Heimnetz teilen','Share on home Wi-Fi'));
  let p=null,d=null,session=null,active=true,received=false,stream=null,frame=0,sendPayload=null,expiry=setTimeout(()=>fail('timeout'),TTL);
  const t=(a,g,e)=>tr(lang,a,g,e);
  function stopScan(){if(frame)cancelAnimationFrame(frame);frame=0;if(stream)stream.getTracks().forEach(x=>x.stop());stream=null}
  function close(result){if(!active)return;active=false;clearTimeout(expiry);stopScan();if(d)try{d.close()}catch(_){}if(p)p.close();ui.remove();resolve(result||'')}
  function fail(){if(!active)return;ui.clear();stopScan();ui.status.textContent=t('لم ينجح الاتصال. تأكد أن الهاتفين على شبكة البيت نفسها، وليسا على شبكة الضيوف، ثم أعد المحاولة.','Verbindung fehlgeschlagen. Beide Geräte müssen im selben Heim-WLAN (nicht im Gastnetz) sein.','Connection failed. Join both devices to the same home Wi-Fi, not the guest network, and try again.');ui.cancel.textContent=t('إغلاق','Schließen','Close');if(p)p.close();clearTimeout(expiry)}
  ui.cancel.onclick=()=>close('');
  function showCode(code,caption){
   let ptext=el('p',caption);ui.content.append(ptext);
   try{const qr=root.qrcode(0,'L');qr.addData(code);qr.make();let img=el('img');img.src=qr.createDataURL(5,12);img.alt=t('رمز ربط مؤقت','Temporärer QR-Code','Temporary QR code');Object.assign(img.style,{width:'100%',maxWidth:'380px',height:'auto',display:'block',margin:'8px auto',imageRendering:'pixelated'});ui.content.append(img)}catch(_){}
   let details=el('details'),summary=el('summary',t('بدلاً من الكاميرا: نسخ رمز الربط','Alternativ: Verbindungscode kopieren','Alternatively: copy connection code')),ta=el('textarea');ta.readOnly=true;ta.value=code;ta.rows=3;ta.style.width='100%';
   details.append(summary,ta,ui.button(t('نسخ','Kopieren','Copy'),async()=>{try{await navigator.clipboard.writeText(code);ui.status.textContent=t('تم نسخ رمز الربط فقط','Nur Verbindungscode kopiert','Only connection code copied')}catch(_){ta.select()}}));ui.content.append(details)
  }
  function inputCode(type,expected,callback){
   const wrap=el('div');ui.content.append(wrap);
   let scan=ui.button(t('فتح الكاميرا لمسح الرمز','QR-Code scannen','Scan QR code'),async()=>{
    if(!active)return;scan.disabled=true;
    try{
     if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!root.jsQR)throw Error('camera');
     const obtained=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
     if(!active){obtained.getTracks().forEach(x=>x.stop());return}stream=obtained;
     let v=el('video');v.playsInline=true;v.muted=true;v.autoplay=true;v.srcObject=stream;v.style.width='100%';wrap.append(v);await v.play();
     const canvas=el('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});let last=0;
     function tick(now){if(!active||!stream)return;if(v.readyState>=2&&now-last>180){last=now;canvas.width=Math.min(v.videoWidth,720);canvas.height=Math.round(v.videoHeight*canvas.width/v.videoWidth);ctx.drawImage(v,0,0,canvas.width,canvas.height);const im=ctx.getImageData(0,0,canvas.width,canvas.height);let hit=root.jsQR(im.data,im.width,im.height,{inversionAttempts:'dontInvert'});if(hit){try{let valid=decode(hit.data,type,expected);stopScan();v.remove();callback(valid);return}catch(_){}}}frame=requestAnimationFrame(tick)}frame=requestAnimationFrame(tick);
    }catch(_){stopScan();scan.disabled=false;ui.status.textContent=t('تعذر فتح الكاميرا. يمكنك لصق الرمز يدوياً.','Kamera nicht verfügbar. Code kann eingefügt werden.','Camera unavailable. Paste the code instead.')}
   });wrap.append(scan);
   const detail=el('details'),summary=el('summary',t('لصق رمز الربط','Code einfügen','Paste connection code')),ta=el('textarea');ta.rows=3;ta.style.width='100%';detail.append(summary,ta,ui.button(t('متابعة','Weiter','Continue'),()=>{try{let v=decode(ta.value,type,expected);stopScan();callback(v)}catch(_){ui.status.textContent=t('الرمز غير صحيح أو من جلسة أخرى','Ungültiger oder fremder Code','Invalid code or another session')}}));wrap.append(detail);
  }
  function attach(channel){
   d=channel;d.onopen=()=>{
    if(!active)return;stopScan();ui.clear();
    if(role==='child'){
     ui.status.textContent=t('تم الاتصال المباشر. لا ترسل إلا بموافقتك.','Direkt verbunden. Du entscheidest, ob du sendest.','Direct connection established. Send only if you agree.');
     const b=ui.button(t('إرسال سجل الصلاة والحفظ للوالد','Gebets- und Lernstand senden','Send prayer & Quran progress'),()=>{
      b.disabled=true;try{const raw=JSON.stringify(payload);if(raw.length>LIMIT)throw Error('size');d.send(raw);ui.status.textContent=t('أُرسل السجل. بانتظار تأكيد الوالد.','Gesendet. Warte auf Bestätigung.','Sent. Waiting for parent confirmation.')}catch(_){fail()}
     });ui.content.append(b);
    }else{
     ui.status.textContent=t('تم الاتصال. انتظر موافقة الطفل على الإرسال.','Verbunden. Warte auf Freigabe des Kindes.','Connected. Waiting for the child to send.');
    }
   };
   d.onmessage=e=>{
    if(!active||typeof e.data!=='string'||e.data.length>LIMIT)return;
    if(role==='child'){
     if(e.data==='accepted'){ui.status.textContent=t('استلم الوالد السجل وحفظه.','Elternteil hat gespeichert.','Parent received and saved.');ui.cancel.textContent=t('تم','Fertig','Done');clearTimeout(expiry);ui.clear()}
     if(e.data==='rejected'){ui.status.textContent=t('لم يحفظ الوالد السجل.','Nicht gespeichert.','Parent did not save.');ui.clear();ui.cancel.textContent=t('تم','Fertig','Done');clearTimeout(expiry)}
     return;
    }
    if(received)return;
    try{const val=JSON.parse(e.data);if(val.v!==1||val.childId!==childId||!val.prayers||!val.hifz)throw Error('profile');received=true;
     // Keep the connection alive briefly while Flutter reviews and persists.
     ui.remove();root.__finishLanFaith=(ok)=>{if(active&&d&&d.readyState==='open')d.send(ok?'accepted':'rejected');setTimeout(()=>close(''),400)};
     resolve(e.data);
    }catch(_){try{d.send('rejected')}catch(_){}fail()}
   };
   d.onerror=()=>fail();
  }
  function peer(){if(!root.RTCPeerConnection)throw Error('unsupported');p=new RTCPeerConnection({iceServers:[],iceTransportPolicy:'all',bundlePolicy:'max-bundle'});p.onconnectionstatechange=()=>{if(p.connectionState==='failed')fail()};return p}
  async function parentStart(){
   try{session=randomId();peer();attach(p.createDataChannel('faith',{ordered:true}));ui.status.textContent=t('جارٍ إنشاء اتصال محلي…','Lokale Verbindung wird erstellt…','Creating a local connection…');await p.setLocalDescription(await p.createOffer());await gather(p);if(!active)return;let code=encode(session,p.localDescription);ui.clear();ui.status.textContent=t('الخطوة ١: اطلب من الطفل مسح الرمز أدناه. ثم امسح رمزه الذي يظهر له.','1. Kind scannt diesen Code. Danach den Antwortcode des Kindes scannen.','1. Child scans this code, then scan the child’s response code.');showCode(code,t('رمز الربط المؤقت','Temporärer Code','Temporary pairing code'));inputCode('answer',session,async(v)=>{ui.clear();ui.status.textContent=t('جارٍ الاتصال…','Verbindung…','Connecting…');try{await p.setRemoteDescription(v.desc)}catch(_){fail()}})}catch(_){fail()}
  }
  async function childStart(v){
   try{session=v.id;ui.clear();ui.status.textContent=t('جارٍ إعداد الرد المحلي…','Lokale Antwort…','Preparing local reply…');peer();p.ondatachannel=e=>{if(e.channel.label==='faith')attach(e.channel);else e.channel.close()};await p.setRemoteDescription(v.desc);await p.setLocalDescription(await p.createAnswer());await gather(p);if(!active)return;ui.status.textContent=t('الخطوة ٢: دع الوالد يمسح هذا الرمز.','2. Elternteil scannt diesen Code.','2. Ask your parent to scan this response.');ui.clear();showCode(encode(session,p.localDescription),t('رمز الرد','Antwortcode','Response code'))}catch(_){fail()}
  }
  if(role==='parent')parentStart();else{ui.status.textContent=t('افتح المزامنة عند الوالد ثم امسح رمز هاتفه. لا تُرسل بياناتك إلا بعد أن تضغط إرسال.','Öffne die Synchronisierung beim Elternteil und scanne dessen Code.','Open sync on parent’s phone and scan their code. You must press Send.');inputCode('offer',null,childStart)}
 });
}
// Encrypted optical fallback for browsers that suppress local ICE candidates.
// The parent shows an ephemeral ECDH public key; the child displays only ciphertext.
const utf8=new TextEncoder(), decoder=new TextDecoder(), P=['none','jamaah','onTime','late','missed','recorded'], H=['notStarted','learning','pending','needsReview'];
function b64u(x){return btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'')}
function from64(x){if(typeof x!=='string'||! /^[A-Za-z0-9_-]+$/.test(x)||x.length>4500)throw Error('encoding');return Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))}
async function keypair(){return crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey'])}
async function rawPub(pair){return b64u(await crypto.subtle.exportKey('raw',pair.publicKey))}
async function shared(pair,pub){const other=await crypto.subtle.importKey('raw',from64(pub),{name:'ECDH',namedCurve:'P-256'},false,[]);return crypto.subtle.deriveKey({name:'ECDH',public:other},pair.privateKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
function pack(report){
 const prayers=Object.keys(report.prayers).sort().slice(-30).map(day=>[day,['fajr','dhuhr','asr','maghrib','isha'].map(k=>{const n=P.indexOf(report.prayers[day][k]);return n<0?'-':String(n)}).join('')]);
 const hifz=Object.entries(report.hifz).filter(x=>H.includes(x[1])).map(x=>[Number(x[0]),H.indexOf(x[1])]);
 return JSON.stringify({v:1,i:report.childId,p:prayers,h:hifz});
}
function unpack(raw,expected){
 let x=JSON.parse(raw);if(x.v!==1||x.i!==expected||!Array.isArray(x.p)||x.p.length>30||!Array.isArray(x.h)||x.h.length>38)throw Error('profile');
 const prayers={},hifz={};for(const row of x.p){if(!Array.isArray(row)||!/^\d{4}-\d{2}-\d{2}$/.test(row[0])||! /^[0-5-]{5}$/.test(row[1]))throw Error('prayer');const d={};['fajr','dhuhr','asr','maghrib','isha'].forEach((k,i)=>{if(row[1][i]!=='-')d[k]=P[Number(row[1][i])]});prayers[row[0]]=d}
 for(const row of x.h){if(!Array.isArray(row)||!Number.isInteger(row[0])||![0,1,2,3].includes(row[1])||!(row[0]===1||row[0]>=78&&row[0]<=114))throw Error('surah');hifz[row[0]]=H[row[1]]}
 return {v:1,childId:expected,prayers,hifz};
}
async function opticalOffer(){const pair=await keypair(),id=randomId();return {pair,id,code:'LFQ1.'+id+'.'+await rawPub(pair)}}
function opticalParseOffer(code){const a=code.trim().split('.');if(a.length!==3||a[0]!=='LFQ1'||! /^[0-9a-f]{32}$/.test(a[1])||from64(a[2]).length!==65)throw Error('offer');return a}
async function opticalResponse(code,report){const a=opticalParseOffer(code),pair=await keypair(),key=await shared(pair,a[2]),iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(a[1])},key,utf8.encode(pack(report)));return ['LFQ2',a[1],await rawPub(pair),b64u(iv),b64u(encrypted)].join('.')}
async function opticalDecode(code,offer,childId){const a=code.trim().split('.');if(a.length!==5||a[0]!=='LFQ2'||a[1]!==offer.id||from64(a[2]).length!==65||from64(a[3]).length!==12)throw Error('response');const key=await shared(offer.pair,a[2]),raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(a[3]),additionalData:utf8.encode(offer.id)},key,from64(a[4]));return unpack(decoder.decode(raw),childId)}
function opticalUI(lang,role,childId,payload){
 return new Promise(async resolve=>{
 const t=(a,d,e)=>tr(lang,a,d,e),ui=makeUI(lang,t('نقل السجل برمز مشفّر','Verschlüsselte QR-Übertragung','Encrypted QR transfer'));
 let active=true,stream=null,frame=0,last=0,timer=setTimeout(()=>end(''),TTL);
 function stop(){if(frame)cancelAnimationFrame(frame);frame=0;if(stream)stream.getTracks().forEach(x=>x.stop());stream=null}
 function end(result){if(!active)return;active=false;clearTimeout(timer);stop();ui.remove();resolve(result||'')}
 ui.cancel.onclick=()=>end('');
 function display(code,caption){ui.content.append(el('p',caption));try{const qr=root.qrcode(0,'L');qr.addData(code);qr.make();const img=el('img');img.src=qr.createDataURL(5,12);img.alt=t('رمز مشفر','Verschlüsselter Code','Encrypted code');Object.assign(img.style,{width:'100%',maxWidth:'420px',imageRendering:'pixelated'});ui.content.append(img)}catch(_){}
 const details=el('details'),summary=el('summary',t('نسخ الرمز المشفّر','Code kopieren','Copy encrypted code')),ta=el('textarea');ta.readOnly=true;ta.value=code;ta.rows=3;ta.style.width='100%';details.append(summary,ta,ui.button(t('نسخ','Kopieren','Copy'),async()=>{try{await navigator.clipboard.writeText(code)}catch(_){ta.select()}}));ui.content.append(details)}
 function scan(prefix,handler){let wrap=el('div');ui.content.append(wrap);let busy=false;
 async function pass(code){if(busy||!active||typeof code!=='string'||!code.startsWith(prefix+'.'))return;busy=true;stop();try{await handler(code)}catch(_){busy=false;ui.status.textContent=t('رمز غير صحيح، جرّب مجدداً.','Ungültiger Code. Bitte erneut versuchen.','Invalid code. Try again.');}}
 const button=ui.button(t('مسح الرمز بالكاميرا','QR-Code scannen','Scan QR code'),async()=>{button.disabled=true;try{const v=el('video');v.playsInline=true;v.muted=true;v.autoplay=true;const c=el('canvas'),ctx=c.getContext('2d',{willReadFrequently:true});const obtained=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(!active){obtained.getTracks().forEach(x=>x.stop());return}stream=obtained;v.srcObject=stream;v.style.width='100%';wrap.append(v);await v.play();function tick(now){if(!active||!stream)return;if(v.readyState>=2&&now-last>180){last=now;c.width=Math.min(v.videoWidth,960);c.height=Math.round(v.videoHeight*c.width/v.videoWidth);ctx.drawImage(v,0,0,c.width,c.height);const im=ctx.getImageData(0,0,c.width,c.height),r=root.jsQR(im.data,im.width,im.height,{inversionAttempts:'dontInvert'});if(r&&r.data.startsWith(prefix+'.')){v.remove();button.disabled=false;pass(r.data);return}}frame=requestAnimationFrame(tick)}frame=requestAnimationFrame(tick)}
 catch(_){stop();button.disabled=false;ui.status.textContent=t('الكاميرا غير متاحة؛ الصق الرمز المشفر.','Kamera nicht verfügbar; Code einfügen.','Camera unavailable; paste encrypted code.')}});wrap.append(button);
 const details=el('details'),summary=el('summary',t('لصق الرمز','Code einfügen','Paste code')),ta=el('textarea');ta.style.width='100%';ta.rows=3;details.append(summary,ta,ui.button(t('متابعة','Weiter','Continue'),()=>pass(ta.value.trim())));wrap.append(details);}
 try{
 if(role==='parent'){const offer=await opticalOffer();if(!active)return;ui.status.textContent=t('اعرض هذا الرمز للطفل ثم امسح رمزه المشفّر. لا حاجة لأي اتصال سحابي.','Kind scannt diesen Code; danach verschlüsselten Antwortcode scannen.','Child scans this code, then scan their encrypted response. No cloud.');display(offer.code,t('رمز الاستقبال المؤقت','Temporärer Empfangscode','Temporary receiver code'));scan('LFQ2',async(code)=>{const report=await opticalDecode(code,offer,childId);end(JSON.stringify(report))})}
 else{ui.status.textContent=t('امسح رمز الاستقبال عند الوالد.','Empfangscode des Elternteils scannen.','Scan the parent receiver code.');scan('LFQ1',async(code)=>{if(!confirm(t('هل تسمح بعرض السجل مشفراً لوالدك؟','Verschlüsselten Lernstand für Eltern anzeigen?','Show your encrypted report to your parent?'))){end('');return}const response=await opticalResponse(code,payload);if(!active)return;ui.clear();ui.status.textContent=t('اجعل الوالد يمسح هذا الرمز. السجل مشفر ولا يُرسل إلى أي خادم.','Elternteil scannt diesen verschlüsselten Code. Kein Server.','Ask your parent to scan this encrypted code. No server.');display(response,t('السجل المشفر','Verschlüsselter Lernstand','Encrypted report'));ui.cancel.textContent=t('إغلاق','Schließen','Close')})}
 }catch(_){ui.status.textContent=t('تعذر تجهيز النقل المشفر.','Verschlüsselte Übertragung nicht verfügbar.','Encrypted transfer unavailable.')}
 });
}
function chooseTransfer(lang,role,childId,payload){return new Promise(resolve=>{const t=(a,d,e)=>tr(lang,a,d,e),ui=makeUI(lang,t('مشاركة داخل البيت','Zu Hause teilen','Share at home'));ui.status.textContent=t('اختر الطريقة نفسها على الهاتفين. لا تُرفع السجلات إلى الإنترنت.','Auf beiden Handys die gleiche Methode wählen. Keine Daten in der Cloud.','Choose the same method on both phones. No cloud upload.');ui.cancel.onclick=()=>{ui.remove();resolve('')};ui.content.append(ui.button(t('١. عبر شبكة Wi-Fi المنزلية','1. Über Heim-WLAN','1. Over home Wi-Fi'),()=>{ui.remove();makePeerUI(lang,role,childId,payload).then(resolve)}),ui.button(t('٢. رمز مشفّر (إن تعذر الاتصال)','2. Verschlüsselter QR-Code (Offline)','2. Encrypted QR code (offline fallback)'),()=>{ui.remove();opticalUI(lang,role,childId,payload).then(resolve)}))})}
const api={localHost,safeSDP,encode,decode,opticalOffer,opticalResponse,opticalDecode,receive:(child,lang)=>chooseTransfer(lang,'parent',child,null),send:(payload,lang)=>chooseTransfer(lang,'child',payload.childId,payload)};
root.LanFaith=api;
root.receiveLocalFaith=(child,lang)=>api.receive(child,lang);
root.finishLocalFaith=ok=>{if(root.__finishLanFaith){const fn=root.__finishLanFaith;delete root.__finishLanFaith;fn(ok)}};
if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
