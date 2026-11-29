"use strict";
// Painel Carlos Alberto Joias. Fica num arquivo separado para o painel poder proibir
// qualquer script embutido na página (proteção contra injeção de código).
(() => {
const CATS={aneis:"Anéis",formatura:"Formatura",aliancas:"Alianças",cordoes:"Cordões",pulseiras:"Pulseiras",brincos:"Brincos",pingentes:"Pingentes",outros:"Outras peças"};
const MAXFEAT=6, IDLE_MIN=15, REFRESH_MS=4*60*1000;
let token="",list=[],dirty=false,cur=null,busy=false,lastAct=Date.now(),lastRefresh=0;
const $=id=>document.getElementById(id);
const esc=t=>String(t==null?"":t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const src=i=>!i?"":i.startsWith("/")?i:"/"+i;
function toast(t,bad){const e=$("ts");e.textContent=t;e.className="on"+(bad?" bad":"");clearTimeout(toast.h);toast.h=setTimeout(()=>e.className="",4500)}
function show(id){for(const s of ["login","setup","recov","app"])$(s).hidden=s!==id}
async function api(path,opt={}){
  const h={...(opt.headers||{})};if(token)h.authorization="Bearer "+token;
  const r=await fetch(path,{...opt,headers:h,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});let d={};try{d=await r.json()}catch(e){}
  if(r.status===401&&!["/api/login","/api/password"].includes(path)){logout("Sua sessão terminou. Entre de novo.");throw new Error(d.error||"Sessão expirada.")}
  if(!r.ok){if(!d.error&&[404,405,501].includes(r.status))throw new Error("O painel ainda não está ativo neste endereço. Publique o site com o arquivo PUBLICAR-NO-NETLIFY.bat (veja o LEIA-ME).");const e=new Error(d.error||"Erro "+r.status);e.data=d;throw e}return d}
function setDirty(v){dirty=v;$("save").disabled=!v}
function logout(msg){token="";$("pw").value="";$("cd").value="";$("cw").hidden=true;$("lb").textContent="Entrar";$("le").textContent=msg||"";
  for(const d of document.querySelectorAll("dialog[open]"))d.close();show("login");setTimeout(()=>$("pw").focus(),50)}
function endSession(){if(!token)return;const t=token;token="";try{fetch("/api/logout",{method:"POST",keepalive:true,headers:{authorization:"Bearer "+t}})}catch(e){}}

// ---------------- entrar ----------------
$("lf").onsubmit=async e=>{e.preventDefault();$("le").textContent="";$("lb").disabled=true;
  try{const d=await api("/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:$("pw").value,code:$("cd").value.trim()||undefined,website:$("hpw").value||undefined})});
    token=d.token;$("pw").value="";$("cd").value="";lastAct=Date.now();lastRefresh=Date.now();
    if(d.setup2fa)startSetup();else{enter();if(d.recoveryLeft!=null)toast(`Você entrou com um código de recuperação. Restam ${d.recoveryLeft}.`,d.recoveryLeft<3)}}
  catch(x){$("le").textContent=x.message;if(x.data&&x.data.need2fa){$("cw").hidden=false;$("lb").textContent="Confirmar código";$("cd").value="";$("cd").focus()}}
  $("lb").disabled=false};

// ---------------- primeiro acesso: verificação em duas etapas ----------------
async function startSetup(){show("setup");$("se").textContent="";
  try{const d=await api("/api/2fa/setup",{method:"POST"});
    const q=qrcode(0,"M");q.addData(d.uri);q.make();$("qr").innerHTML=q.createSvgTag({cellSize:4,margin:2,scalable:true});
    $("key").textContent=d.secret;setTimeout(()=>$("sc").focus(),50)}
  catch(x){$("se").textContent=x.message}}
$("sf").onsubmit=async e=>{e.preventDefault();$("se").textContent="";
  try{const d=await api("/api/2fa/enable",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code:$("sc").value.trim()})});
    token=d.token;$("sc").value="";$("qr").innerHTML="";$("key").textContent="";
    $("rcl").innerHTML=d.recovery.map(c=>`<li>${esc(c)}</li>`).join("");$("rok").checked=false;$("rgo").disabled=true;show("recov");
    $("rcopy").onclick=()=>navigator.clipboard.writeText(d.recovery.join("\n")).then(()=>toast("Códigos copiados. Cole num lugar seguro."),()=>toast("Não consegui copiar. Anote à mão.",true))}
  catch(x){$("se").textContent=x.message}};
$("rok").onchange=()=>$("rgo").disabled=!$("rok").checked;
$("rgo").onclick=()=>{$("rcl").innerHTML="";enter();toast("Verificação em duas etapas ativada.")};

// ---------------- sessão: expira sem uso, renova enquanto usa ----------------
for(const ev of ["pointerdown","keydown","scroll","touchstart"])addEventListener(ev,()=>{lastAct=Date.now()},{passive:true,capture:true});
setInterval(async()=>{if(!token)return;const idle=Date.now()-lastAct;
  if(idle>IDLE_MIN*60000){if(dirty&&!confirm("O painel vai fechar por inatividade. As alterações não salvas serão perdidas.")){lastAct=Date.now();return}
    setDirty(false);endSession();logout("O painel foi fechado após "+IDLE_MIN+" minutos sem uso. Entre de novo.");return}
  if(idle>(IDLE_MIN-1)*60000)toast("Sem uso há um tempo: o painel fecha em 1 minuto.",true);
  if(Date.now()-lastRefresh>REFRESH_MS&&idle<REFRESH_MS){lastRefresh=Date.now();try{const d=await api("/api/refresh",{method:"POST"});token=d.token}catch(e){}}},15000);

// ---------------- painel ----------------
$("out").onclick=()=>{if(!dirty||confirm("Há alterações sem salvar. Sair mesmo assim?")){setDirty(false);endSession();logout("Você saiu do painel.")}};
async function enter(){show("app");
  try{const r=await (await fetch("/api/pecas",{cache:"no-store"})).json();
    if(r.exists)list=r.pecas;else{list=await (await fetch("/data/pecas.json",{cache:"no-store"})).json();setDirty(true);$("first").hidden=false}
    list.sort((a,b)=>(a.order||0)-(b.order||0));
  }catch(e){toast("Não consegui carregar as peças.",true)}
  fillFilter();render()}
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"");
function fillFilter(){const old=$("fs").value;
  $("fs").innerHTML=`<option value="">Todas as categorias (${list.length})</option>`+Object.entries(CATS).map(([k,n])=>`<option value="${k}">${n} (${list.filter(p=>p.cat===k).length})</option>`).join("");
  if(old)$("fs").value=old}
function render(){
  const t=norm($("q").value),c=$("fs").value,filtering=!!(t||c);
  const rows=list.filter(p=>(!c||p.cat===c)&&(!t||norm(p.title+" "+(p.tags||[]).join(" ")).includes(t)));
  $("list").innerHTML=rows.length?rows.map(p=>{const i=list.indexOf(p);return `<div class="row${p.active===false?" off":""}">
    <div class="mv"><button class="btn sm ic" data-a="up" data-i="${i}" title="Subir"${filtering||i===0?" disabled":""}>↑</button><button class="btn sm ic" data-a="dn" data-i="${i}" title="Descer"${filtering||i===list.length-1?" disabled":""}>↓</button></div>
    ${p.img?`<img class="th" src="${esc(src(p.img))}" alt="">`:`<div class="th none">sem foto</div>`}
    <div class="inf"><b>${esc(p.title)}</b><small>${CATS[p.cat]||"Outras peças"}${p.date?" · "+esc(p.date):""}${p.active===false?" · oculta":""}</small>
      <div class="flags">${p.home!==false?'<span class="flag">Página inicial</span>':""}${p.featured?'<span class="flag">Destaque</span>':""}</div></div>
    <div class="act"><button class="star${p.featured?" on":""}" data-a="fe" data-i="${i}" title="Destaque nas cenas do portfólio">★</button>
    <label class="chk"><input type="checkbox" data-a="on" data-i="${i}"${p.active===false?"":" checked"}> Ativa</label>
    <button class="btn sm" data-a="ed" data-i="${i}">Editar</button><button class="btn sm" data-a="dup" data-i="${i}">Duplicar</button><button class="btn sm dg" data-a="del" data-i="${i}">Excluir</button></div></div>`}).join(""):'<p style="color:var(--mut)">Nenhuma peça encontrada.</p>'}
$("q").oninput=render;$("fs").onchange=render;
const featCount=()=>list.filter(p=>p.featured).length;
function toggleFeat(p){if(!p.featured&&featCount()>=MAXFEAT){toast(`O portfólio mostra no máximo ${MAXFEAT} destaques. Tire a ★ de outra peça antes.`,true);return false}
  p.featured=!p.featured;if(p.featured)p.scene=Math.max(0,...list.map(x=>x.scene||0))+1;return true}
$("list").onclick=e=>{const b=e.target.closest("[data-a]");if(!b||b.disabled)return;const i=+b.dataset.i,p=list[i];if(!p)return;const a=b.dataset.a;
  if(a==="ed")edit(p);
  if(a==="dup")edit({...p,id:"",title:p.title+" (cópia)",featured:false},true);
  if(a==="del"&&confirm(`Excluir "${p.title}"? Depois você precisa clicar em Salvar alterações.`)){list.splice(i,1);setDirty(true);fillFilter();render()}
  if(a==="fe"&&toggleFeat(p)){setDirty(true);render()}
  if(a==="up"&&i>0){[list[i-1],list[i]]=[list[i],list[i-1]];setDirty(true);render()}
  if(a==="dn"&&i<list.length-1){[list[i+1],list[i]]=[list[i],list[i+1]];setDirty(true);render()}};
$("list").onchange=e=>{const b=e.target.closest('[data-a="on"]');if(!b)return;const p=list[+b.dataset.i];if(p){p.active=b.checked;setDirty(true);render()}};
$("new").onclick=()=>edit({id:"",img:"",cat:$("fs").value||"aneis",title:"",kicker:"",desc:"",specs:[],tags:[],date:"",post:"",alt:"",featured:false,scene:0,home:true,active:true},true);
$("c").innerHTML=Object.entries(CATS).map(([k,n])=>`<option value="${k}">${n}</option>`).join("");
function pv(){$("pv").innerHTML=cur.img?`<img class="th" src="${esc(src(cur.img))}" alt="">`:'<div class="th none">sem foto</div>'}
function edit(p,isNew){cur={...p,_new:!!isNew};$("et").textContent=isNew?"Nova peça":"Editar peça";
  $("n").value=cur.title||"";$("c").value=CATS[cur.cat]?cur.cat:"outros";$("dt").value=cur.date||"";$("d").value=cur.desc||"";
  $("sp").value=(cur.specs||[]).map(([k,v])=>k+": "+v).join("\n");$("tg").value=(cur.tags||[]).join(", ");$("k").value=cur.kicker||"";
  $("ig").value=cur.post?"https://www.instagram.com/p/"+cur.post+"/":"";$("al").value=cur.alt||"";
  $("a").checked=cur.active!==false;$("h").checked=cur.home!==false;$("fe").checked=!!cur.featured;
  $("pm").textContent="Sem foto a peça não aparece no site.";$("fi").value="";pv();$("ed").showModal()}
$("cn").onclick=()=>$("ed").close();
$("rm").onclick=()=>{cur.img="";pv()};
$("fi").onchange=async e=>{const f=e.target.files[0];if(!f)return;
  if(!/^image\/(jpeg|png|webp)$/.test(f.type)){toast("Envie uma foto JPG, PNG ou WEBP.",true);e.target.value="";return}
  if(f.size>25*1024*1024){toast("Foto grande demais (máximo 25 MB antes de reduzir).",true);e.target.value="";return}
  $("pm").textContent="Enviando foto...";busy=true;
  try{const blob=await shrink(f);const r=await api("/api/upload",{method:"POST",headers:{"content-type":"image/jpeg"},body:blob});cur.img=r.url;pv();$("pm").textContent="Foto enviada."}
  catch(x){$("pm").textContent="";toast(x.message,true)}busy=false};
// a foto é redesenhada (isso também apaga dados escondidos, como a localização do GPS) e reduzida para 1400 px
function shrink(file){return new Promise((res,rej)=>{const im=new Image(),u=URL.createObjectURL(file);
  im.onload=()=>{const m=1400,k=Math.min(1,m/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);
    const x=c.getContext("2d");x.fillStyle="#000";x.fillRect(0,0,c.width,c.height);x.imageSmoothingQuality="high";x.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);
    c.toBlob(b=>b?res(b):rej(new Error("Não consegui preparar a foto.")),"image/jpeg",.88)};
  im.onerror=()=>rej(new Error("Esse arquivo não parece uma imagem."));im.src=u})}
function postId(v){v=String(v||"").trim();const m=/instagram\.com\/(?:[^/]+\/)?(?:p|reel)\/([A-Za-z0-9_-]+)/.exec(v);if(m)return m[1];return /^[A-Za-z0-9_-]{5,40}$/.test(v)?v:""}
$("ef").onsubmit=e=>{e.preventDefault();if(busy){toast("Aguarde a foto terminar de enviar.",true);return}
  const ig=$("ig").value.trim(),post=postId(ig);
  if(ig&&!post){toast("Esse link do Instagram não parece de um post. Cole o link do post ou deixe em branco.",true);return}
  const p={id:cur.id,img:cur.img||"",cat:$("c").value,title:$("n").value.trim(),kicker:$("k").value.trim(),desc:$("d").value.trim(),
    specs:$("sp").value.split("\n").map(l=>{const j=l.indexOf(":");return j>0?[l.slice(0,j).trim(),l.slice(j+1).trim()]:null}).filter(x=>x&&x[0]&&x[1]),
    tags:$("tg").value.split(",").map(t=>t.trim()).filter(Boolean),date:$("dt").value.trim(),post,alt:$("al").value.trim(),
    featured:!!cur.featured,scene:cur.scene||0,home:$("h").checked,active:$("a").checked};
  if(!p.title){toast("Preencha o nome da peça.",true);return}
  if($("fe").checked!==p.featured){if($("fe").checked&&featCount()-(cur._new?0:(cur.featured?1:0))>=MAXFEAT){toast(`O portfólio mostra no máximo ${MAXFEAT} destaques. Tire a ★ de outra peça antes.`,true);return}
    p.featured=$("fe").checked;if(p.featured)p.scene=Math.max(0,...list.map(x=>x.scene||0))+1}
  if(cur._new){p.id="n"+Date.now().toString(36);list.unshift(p)}else{Object.assign(list.find(x=>x.id===cur.id),p)}
  setDirty(true);fillFilter();render();$("ed").close();if(!p.img)toast("Peça guardada, mas sem foto ela não aparece no site.")};
$("save").onclick=async()=>{$("save").disabled=true;
  try{const r=await api("/api/pecas",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({pecas:list.map((p,i)=>({...p,order:i+1}))})});
    setDirty(false);$("first").hidden=true;toast(`Salvo! ${r.count} peças no site.`)}catch(x){toast(x.message,true);$("save").disabled=false}};

// ---------------- segurança: acessos, versões, senha ----------------
const when=t=>new Date(t).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});
const BAD=/errad|bloque|robô|código errado/;
function secTab(s){document.querySelectorAll(".stab").forEach(b=>b.setAttribute("aria-selected",b.dataset.s===s));document.querySelectorAll("[data-p]").forEach(p=>p.hidden=p.dataset.p!==s);
  if(s==="log")loadLog();if(s==="ver")loadVer();if(s==="pwd"){$("pe").textContent="";$("pf").reset()}}
document.querySelectorAll(".stab").forEach(b=>b.onclick=()=>secTab(b.dataset.s));
$("secb").onclick=()=>{$("sec").showModal();secTab("log")};$("secx").onclick=()=>$("sec").close();
async function loadLog(){$("logl").textContent="Carregando…";
  try{const d=await api("/api/audit");
    $("rcinfo").innerHTML=d.recoveryLeft==null?"":`Verificação em duas etapas <b style="color:var(--ok)">ativa</b>. Códigos de recuperação restantes: <b>${d.recoveryLeft}</b> de 8.`;
    $("logl").innerHTML=d.items.length?d.items.map(x=>`<div class="${BAD.test(x.ev)?"bad":/^entrou|ativou/.test(x.ev)?"good":""}"><time>${when(x.t)}</time><b>${esc(x.ev)}</b><small>${esc(x.dev)} · IP ${esc(x.ip)}</small></div>`).join(""):"Nenhum registro ainda."}
  catch(x){$("logl").textContent=x.message}}
async function loadVer(){$("verl").textContent="Carregando…";
  try{const d=await api("/api/versions");
    $("verl").innerHTML=d.versions.length?d.versions.map(v=>`<div><time>${when(v.t)}</time><b>${v.count} peças</b><small><button class="btn sm" data-r="${esc(v.id)}">Restaurar esta versão</button></small></div>`).join(""):"Ainda não há versões guardadas. Elas aparecem depois do segundo salvamento."}
  catch(x){$("verl").textContent=x.message}}
$("verl").onclick=async e=>{const b=e.target.closest("[data-r]");if(!b)return;
  if(dirty&&!confirm("Há alterações não salvas que serão perdidas. Continuar?"))return;
  if(!confirm("Restaurar esta versão? A lista atual também fica guardada, então dá para voltar."))return;
  try{const r=await api("/api/restore",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:b.dataset.r})});
    setDirty(false);$("sec").close();await enter();toast(`Versão restaurada: ${r.count} peças no site.`)}catch(x){toast(x.message,true)}};
$("pf").onsubmit=async e=>{e.preventDefault();$("pe").textContent="";
  if($("p1").value!==$("p2").value){$("pe").textContent="As duas senhas novas não são iguais.";return}
  if($("p1").value===$("p0").value){$("pe").textContent="A senha nova precisa ser diferente da atual.";return}
  try{await api("/api/password",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({current:$("p0").value,next:$("p1").value,code:$("p3").value.trim()})});
    $("pf").reset();setDirty(false);token="";logout("Senha trocada. Entre com a senha nova.")}catch(x){$("pe").textContent=x.message}};

// ---------------- ao sair da página, a sessão acaba ----------------
addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=""}});
addEventListener("pagehide",endSession);
addEventListener("pageshow",e=>{if(e.persisted){token="";setDirty(false);logout()}});
// o painel nunca roda dentro de outro site
let framedBySite=false;try{framedBySite=window.top!==window.self&&window.parent.location.origin===location.origin}catch(e){}
if(window.top!==window.self&&!framedBySite){document.body.innerHTML="";try{window.top.location=location.href}catch(e){}}
// quando aberto dentro do catálogo: o catálogo pergunta se há algo sem salvar e encerra a sessão ao fechar
window.caDirty=()=>dirty;window.caEnd=()=>{endSession();setDirty(false);logout()};
if(framedBySite)for(const a of document.querySelectorAll("header a.btn"))a.hidden=true;
})();
