import {privateConfig} from './private-config.js';
import {permanentRequest,readGoogleCredential,callbackMessage,personalClientId,redirectUri} from './permanent-gmail-v12.js';
import {loadEncryptedRecords,saveEncryptedRecords} from './local-vault-v12.js';
import {isUnlocked,lockApp} from './security-v14.js';
import {pdfTextVariants} from './pdf-text-v4.js';
import {extractInvoice,extractPdfInvoice,mergeUnique,mergeRetry,summarize,billDate,isReady,gmailQuery,senderMatches,validDate} from './parser-v5.js';
import {computeInsights,cleanBreakdown} from './insights-v11.js';
import {billingPeriods} from './chart-periods-v14.js';
const $=id=>document.getElementById(id),e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
const fmt=n=>new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(n);
const day=s=>validDate(s)?s.split('-').reverse().join('/'):'Sin fecha';
const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const SETTINGS='mi-energia-v1-settings',LAST_SYNC='mi-energia-last-success';
const defaultSettings={clientId:personalClientId,supplier:privateConfig.supplier,sender:privateConfig.sender,subject:privateConfig.subject,after:(new Date().getFullYear()-1)+'-01-01',pdfOnly:true,autoSync:true};
let rows=[],settings={...defaultSettings},busy=false,view='dashboard',chartType='total',demoMode=false;
let loadError='',lastAttempt=0,lastSync=0;
let permanent={configured:false,connected:false},permanentBusy=false,permanentCheck=0;
try{lastSync=Number(localStorage.getItem(LAST_SYNC)||0)||0}catch{}
try{const prefs=JSON.parse(localStorage.getItem(SETTINGS)||'{}');if(prefs&&typeof prefs==='object')settings={...defaultSettings,after:validDate(prefs.after)?prefs.after:defaultSettings.after,autoSync:prefs.autoSync!==false}}catch{}
rows=await loadEncryptedRecords();
async function saveRows(next){if(!isUnlocked())throw Error('Sesión bloqueada.');try{await saveEncryptedRecords(next);rows=next}catch{throw Error('No se pudieron guardar los datos cifrados. Tus datos anteriores se conservan.')}render()}
function notify(message){$('notice').hidden=!message;$('notice').textContent=message||''}
function setScreen(screen){view=screen;document.querySelectorAll('.screen').forEach(el=>el.hidden=el.id!==screen);document.querySelectorAll('.bottom button').forEach(b=>b.classList.toggle('active',b.dataset.screen===screen));window.scrollTo({top:0,behavior:'instant'});if(screen==='settings')fillSettings();render()}
document.querySelectorAll('[data-screen]').forEach(b=>b.addEventListener('click',()=>setScreen(b.dataset.screen)));
const samples=[['2025-12-14',88.50,350],['2026-07-14',78.30,310],['2026-08-14',72.40,295],['2026-09-14',61.20,220],['2026-10-14',48.50,195],['2026-11-14',56.80,240],['2026-12-14',70.80,280]].map(([date,total,kwh],i)=>({id:'demo-'+i,supplier:'Ejemplo ficticio',date,periodStart:(Number(date.slice(5,7))===1?(Number(date.slice(0,4))-1)+'-12':date.slice(0,4)+'-'+String(Number(date.slice(5,7))-1).padStart(2,'0'))+'-14',periodEnd:date,total,kwh,status:'confirmed',warnings:[],breakdownChecked:true,breakdown:{energy:Math.round(total*.60*100)/100,power:Math.round(total*.23*100)/100,electricityTax:Math.round(total*.04*100)/100,vat:Math.round(total*.11*100)/100,rental:Math.round((total-Math.round(total*.60*100)/100-Math.round(total*.23*100)/100-Math.round(total*.04*100)/100-Math.round(total*.11*100)/100)*100)/100}}));
const currentRows=()=>demoMode?samples:rows;
function render(){
 const filter=$('yearFilter'),old=filter.value,years=[...new Set(currentRows().map(r=>billDate(r).slice(0,4)).filter(x=>/^\d{4}$/.test(x)))].sort().reverse();
 filter.innerHTML='<option value="">Todo</option>'+years.map(y=>'<option>'+e(y)+'</option>').join('');
 if(years.includes(old))filter.value=old;
 const s=summarize(currentRows(),filter.value);
 $('total').textContent=s.amountCount?money(s.total):'—';$('kwh').textContent=s.kwhCount?fmt(s.kwh)+' kWh':'—';$('average').textContent=s.amountCount?money(s.average):'—';$('latest').textContent=s.latest?money(s.latest.total):'—';
 $('totalNote').textContent=s.recordCount?s.amountCount+' de '+s.recordCount+' facturas con importe':'Todavía no hay facturas';$('consumptionNote').textContent=s.recordCount?s.kwhCount+' de '+s.recordCount+' facturas con consumo':'kWh facturados';$('metricNote').textContent=s.amountCount?'Media de '+s.amountCount+' facturas con importe':'Importe medio';
 $('demoBanner').hidden=!demoMode;$('demo').hidden=demoMode;$('reviewBanner').hidden=!s.pending;$('reviewText').textContent=s.pending+' factura'+(s.pending===1?'':'s')+' pendiente'+(s.pending===1?'':'s')+' de revisar';
 renderChart(s.months);renderInsights();
 const list=currentRows().slice().sort((a,b)=>billDate(b).localeCompare(billDate(a)));$('billEmpty').hidden=!!list.length;
 $('billList').innerHTML=list.map(r=>{
  const ready=isReady(r),label=r.status==='confirmed'?'Confirmada':ready?'Extraída · por verificar':'Pendiente de revisar';
  return '<article class="bill-row"><div><h3>'+e(r.supplier||'Factura de luz')+'</h3><time>'+e(day(billDate(r)))+'</time><span class="badge '+(ready?'':'pending')+'">'+e(label)+'</span>'+(r.invoiceNumber?'<small>Referencia: '+e(r.invoiceNumber)+'</small>':'')+(r.status==='pending'&&r.warnings?.length?'<small class="warning">'+e(r.warnings.join(' '))+'</small>':'')+'</div><div class="amount">'+(typeof r.total==='number'?e(money(r.total)):'—')+'<small>'+(typeof r.kwh==='number'?e(fmt(r.kwh))+' kWh':'Consumo sin confirmar')+'</small></div>'+(demoMode?'':'<div class="actions-row"><button data-edit="'+e(r.id)+'">Revisar / editar</button><button class="danger" data-delete="'+e(r.id)+'">Eliminar</button></div>')+'</article>';
 }).join('');
 const connected=permanent.connected;
 $('sync').textContent=connected?'Sincronizar Gmail':'Configurar conexión segura';
 $('lastSync').textContent=lastSync?'Última actualización: '+new Date(lastSync).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'}):'Aún no hay una actualización registrada en esta versión.';$('connection').textContent=connected?'Gmail protegido':'Gmail sin conectar';$('connection').classList.toggle('connected',connected);
 $('sync').disabled=busy||demoMode||permanentBusy;$('retryPending').disabled=busy||demoMode||permanentBusy;$('addManual').disabled=demoMode||busy;$('importPdf').disabled=busy||demoMode;$('exportCsv').disabled=demoMode||!rows.length;
 renderPermanent();
}
function renderPermanent(){
 $('permanentReady').textContent=permanent.connected?'Conexión automática activa · '+(permanent.email||'Gmail'):permanent.configured?'Credenciales guardadas. Falta autorizar Gmail una sola vez.':'Sin configurar. Autoriza Gmail una sola vez de forma segura.';
 $('permanentConnect').hidden=!permanent.configured||permanent.connected;$('permanentConnect').disabled=permanentBusy||busy;
 $('permanentFile').disabled=permanentBusy||permanent.connected||busy;$('permanentUpload').disabled=permanentBusy||permanent.connected||busy; $('manualSecretPanel').hidden=permanent.connected; $('permanentSecret').disabled=permanentBusy||permanent.connected||busy; $('permanentSaveSecret').disabled=permanentBusy||permanent.connected||busy;
 $('permanentDisconnect').hidden=!permanent.configured;$('permanentDisconnect').disabled=permanentBusy||busy;
}
function permanentNotice(msg){$('permanentStatus').textContent=msg;}
async function checkPermanent(force=false){
 if(!force&&Date.now()-permanentCheck<15000)return;
 permanentCheck=Date.now();try{permanent=await permanentRequest('status');render()}catch(err){if(err.status===423)void lockApp(false,false)}
}
$('permanentClientId').textContent=personalClientId;$('permanentRedirect').textContent=redirectUri;
$('permanentUpload').onclick=()=>$('permanentFile').click();
$('permanentFile').onchange=async()=>{
 const file=$('permanentFile').files[0];$('permanentFile').value='';if(!file||permanentBusy)return;
 permanentBusy=true;render();permanentNotice('Guardando las credenciales de forma segura…');
 try{if(file.size>8192)throw Error('El archivo JSON es demasiado grande.');const creds=readGoogleCredential(JSON.parse(await file.text()));permanent=await permanentRequest('config',creds);permanentNotice('Credenciales cifradas y guardadas. Pulsa Conectar Gmail automáticamente.');}
 catch(err){permanentNotice(err instanceof SyntaxError?'El archivo no es un JSON de Google válido.':err.message)}finally{permanentBusy=false;render()}
};
$('permanentSaveSecret').onclick=async()=>{
 if(permanentBusy||permanent.connected)return;
 const secret=$('permanentSecret').value.trim();
 if(!/^[-A-Za-z0-9_]{12,200}$/.test(secret)){permanentNotice('Pega el secreto de cliente completo que te muestra Google.');return}
 $('permanentSecret').value='';permanentBusy=true;render();permanentNotice('Guardando el secreto de forma segura…');
 try{permanent=await permanentRequest('config',{clientId:personalClientId,clientSecret:secret});permanentNotice('Secreto cifrado y guardado. Pulsa Conectar Gmail automáticamente.');}
 catch(err){permanentNotice(err.message+' Si es necesario, copia el secreto de nuevo desde Google.')}finally{permanentBusy=false;render()}
};
$('permanentConnect').onclick=async()=>{
 if(permanentBusy)return;permanentBusy=true;render();permanentNotice('Abriendo Google…');
 try{const d=await permanentRequest('start',{});const url=new URL(d.url);if(url.origin!=='https://accounts.google.com')throw Error('Dirección de Google inválida.');location.assign(url.href)}catch(err){permanentBusy=false;render();permanentNotice(err.message)}
};
$('permanentDisconnect').onclick=async()=>{
 if(permanentBusy||!confirm('¿Eliminar las credenciales y revocar la conexión automática de Gmail? Tus facturas locales se conservarán.'))return;
 permanentBusy=true;render();try{const d=await permanentRequest('disconnect',{});permanent=d;permanentNotice(d.revoked?'Conexión y credenciales eliminadas.':'Credenciales eliminadas. Si Google sigue mostrando acceso, revócalo desde tu cuenta de Google.')}catch(err){permanentNotice(err.message)}finally{permanentBusy=false;render()}
};
const monthLabel=key=>{if(!key)return 'Sin fecha';const [year,month]=key.split('-').map(Number);return new Intl.DateTimeFormat('es-ES',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(year,month-1,1)))};
const valueLabel=(value,key)=>typeof value==='number'&&Number.isFinite(value)?(key==='total'?money(value):fmt(value)+' kWh'):'Sin datos';
function deltaLabel(n){
 if(n===null||!Number.isFinite(n))return '<span class="delta neutral">Sin datos comparables</span>';
 return '<span class="delta '+(n>0?'up':n<0?'down':'neutral')+'">'+(n>0?'↑ ':n<0?'↓ ':'')+e(fmt(Math.abs(n)))+' %</span>';
}
let selectedInsightMonth='';
function renderInsights(){
 const year=$('yearFilter').value, data=computeInsights(currentRows(),year,selectedInsightMonth), selector=$('insightMonth');
 selector.innerHTML=data.months.length?data.months.map(m=>'<option value="'+e(m)+'">'+e(monthLabel(m))+'</option>').join(''):'<option value="">Sin facturas</option>';
 selector.value=data.month;selector.disabled=!data.months.length;
 $('insightsEmpty').hidden=!!data.month;$('insightGrid').hidden=!data.month;
 if(!data.month)return;
 const {month,current,comparison,breakdown,forecast}=data;
 $('comparePeriod').textContent=monthLabel(month)+' frente a '+monthLabel(comparison.priorMonth);
 const compareCard=(label,key,base,withValue)=>'<article><small>'+label+'</small>'+(withValue?'<strong>'+e(valueLabel(current[key],key))+'</strong>':'')+deltaLabel(base[key])+'<small>Antes: '+e(valueLabel(base.base?.[key],key))+'</small></article>';
 $('compareMonth').innerHTML=compareCard('Consumo','kwh',comparison.previous,true)+compareCard('Gasto','total',comparison.previous,true);
 $('compareYearPeriod').textContent='Comparación con '+monthLabel(comparison.priorYear);
 $('compareYear').innerHTML=compareCard('Consumo','kwh',comparison.yearAgo,false)+compareCard('Gasto','total',comparison.yearAgo,false);
 $('breakdownMonth').textContent='Desglose de '+monthLabel(month);
 $('breakdownInvoice').textContent=(breakdown.count>1?'Última de '+breakdown.count+' facturas del mes · ':'Factura · ')+day(breakdown.invoice.periodEnd||breakdown.invoice.date);
 const colors={energy:'#74e3b2',power:'#8aaaea',taxes:'#f3be75',other:'#a9bdbb',remainder:'#72858f'};
 const items=breakdown.items.slice();
 if(breakdown.remainder!==null&&breakdown.remainder>.02)items.push({key:'remainder',label:'Importe sin desglosar',value:breakdown.remainder});
 $('breakdownBars').hidden=!(breakdown.consistent&&breakdown.total>0);
 $('breakdownBars').innerHTML=breakdown.consistent&&breakdown.total>0?items.filter(i=>i.value>0).map(i=>'<span style="flex:'+i.value+';background:'+colors[i.key]+'" title="'+e(i.label+' · '+money(i.value))+'"></span>').join(''):'';
 $('breakdownRows').innerHTML=items.map(i=>'<div class="detail-line"><span><i style="background:'+colors[i.key]+'"></i>'+e(i.key==='other'&&breakdown.complete?'Otros conceptos':i.label)+'</span><b>'+e(typeof i.value==='number'?money(i.value):'Sin datos')+'</b></div>').join('');
 $('breakdownTotal').textContent=valueLabel(breakdown.total,'total');
 $('effectiveRate').textContent=breakdown.effective===null?'Sin datos':new Intl.NumberFormat('es-ES',{minimumFractionDigits:3,maximumFractionDigits:3}).format(breakdown.effective)+' €/kWh';
 $('breakdownInfo').textContent=breakdown.complete?'Desglose extraído de la factura; comprueba el original.':breakdown.known&&!breakdown.consistent?'Los conceptos identificados no cuadran con el total. Revisa la factura original.':breakdown.checked?'Desglose parcial: no se inventan conceptos ausentes.':'Sincroniza Gmail para recuperar el desglose de las facturas guardadas, o vuelve a importar su PDF.';
 $('forecastMonth').textContent=monthLabel(forecast.month)+' · estimación';
 $('forecastKwh').textContent=valueLabel(forecast.kwh,'kwh');$('forecastTotal').textContent=valueLabel(forecast.total,'total');
 $('forecastAnnual').textContent=valueLabel(forecast.annual,'total');
 $('forecastNote').textContent=forecast.total===null||forecast.kwh===null?'Se necesitan tres meses facturados consecutivos con datos completos de cada métrica.':'Media de los tres últimos meses facturados. La factura real puede variar; no es una predicción de la tarifa.';
}
$('insightMonth').onchange=()=>{selectedInsightMonth=$('insightMonth').value;renderInsights()};

function renderChart(data){
 let chart=$('chart');chart.classList.toggle('consumption-chart',chartType==='kwh');data=data.filter(m=>chartType==='total'?m.totalCount:m.kwhCount);if(!data.length){chart.innerHTML='<p class="empty">No hay datos de esta métrica con fecha de facturación.</p>';return}
 const items=data.slice(-18),max=Math.max(...items.map(m=>Math.abs(m[chartType])),1);
 const records=currentRows(),periods=items.map(m=>billingPeriods(records,m.month,chartType)),periodHeight=32*Math.max(1,...periods.map(p=>p.length));
 chart.innerHTML=items.map((m,i)=>{const val=m[chartType],height=Math.max(3,Math.round(Math.abs(val)/max*104)),year=m.month.slice(0,4),mon=months[Number(m.month.slice(5,7))-1],dates=periods[i];return '<div class="bar-wrap" style="height:'+(161+periodHeight)+'px" title="'+e(m.month+' · '+(chartType==='total'?money(val):fmt(val)+' kWh')+' · '+dates.map(p=>p.label).join('; '))+'"><span class="bar-value">'+e(chartType==='total'?fmt(val)+'€':fmt(val)+' kWh')+'</span><div class="bar '+(val<0?'rebate':'')+'" style="height:'+height+'px"></div><span class="bar-label">'+e(mon)+' '+e(year.slice(-2))+'</span><div class="bar-periods" style="height:'+periodHeight+'px">'+dates.map(p=>p.unknown?'<span class="bar-period" aria-label="'+e(p.label)+'"><span>Sin</span><span>fechas</span></span>':'<span class="bar-period" aria-label="'+e(p.label)+'"><span class="period-days"><span>'+e(p.start.day)+'</span><i aria-hidden="true">–</i><span>'+e(p.end.day)+'</span></span><span class="period-months"><span>'+e(p.start.month)+'</span><span>'+e(p.end.month)+'</span></span></span>').join('')+'</div></div>'}).join('')
}
$('yearFilter').onchange=()=>{selectedInsightMonth='';render()};document.querySelectorAll('.chartTab').forEach(b=>b.onclick=()=>{chartType=b.dataset.chart;document.querySelectorAll('.chartTab').forEach(x=>x.classList.toggle('selected',x===b));render()});
$('demo').onclick=()=>{demoMode=true;render()};$('leaveDemo').onclick=()=>{demoMode=false;render();maybeAutoSync()};
function fillSettings(){$('supplier').value=defaultSettings.supplier;$('after').value=settings.after;$('autoSync').checked=settings.autoSync!==false}
$('saveSettings').onclick=()=>{try{const after=$('after').value;if(after&&!validDate(after))throw Error('Fecha incorrecta.');settings={...defaultSettings,after,autoSync:$('autoSync').checked};localStorage.setItem(SETTINGS,JSON.stringify(settings));$('settingsStatus').textContent='Ajustes guardados.';void maybeAutoSync({force:true})}catch(err){$('settingsStatus').textContent=err.message}};
async function gmail(endpoint,params={}){
 if(!isUnlocked())throw Error('Sesión bloqueada.');
 try{return await permanentRequest(endpoint,params)}catch(err){if(err.status===423){void lockApp(false,false);throw err}if(err.reconnect){permanent.connected=false;render()}throw err}
}
function base64Bytes(data){const str=String(data||'').replace(/-/g,'+').replace(/_/g,'/');const raw=atob(str.padEnd(Math.ceil(str.length/4)*4,'='));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function flatten(part){return [part,...(part?.parts||[]).flatMap(flatten)].filter(Boolean)}
async function hashBytes(bytes){if(!crypto.subtle)return '';return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('')}
function pendingInvoice(meta,message){const x=extractInvoice('',meta);x.warnings=[message];return x}
async function fromPdf(bytes,meta){const hash=await hashBytes(bytes);try{return extractPdfInvoice(await pdfTextVariants(bytes),{...meta,hash})}catch(err){return pendingInvoice({...meta,hash},err.message||'No se pudo leer este PDF.')}}
function emailDate(n){const d=new Date(Number(n));return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):''}
async function syncGmail({automatic=false}={}){
 if(!isUnlocked()||busy||demoMode||permanentBusy)return;
 await checkPermanent();if(!isUnlocked())return;if(!permanent.connected){if(!automatic)setScreen('settings');$('syncStatus').textContent='Conecta Gmail de forma segura desde Ajustes.';return}
 lastAttempt=Date.now();busy=true;render();$('syncStatus').textContent=automatic?'Actualizando automáticamente tus facturas…':'Buscando facturas del remitente indicado…';let imported=0,duplicates=0,checked=0,reprocessed=0,truncated=false;
 try{
  const ids=[];let pageToken='';do{const data=await gmail('list',{after:settings.after,maxResults:Math.min(100,250-ids.length),pageToken});ids.push(...(data.messages||[]));pageToken=data.nextPageToken||'';if(ids.length>=250){truncated=!!pageToken;break}}while(pageToken);
  for(const entry of ids){if(!isUnlocked())throw Error('Sesión bloqueada.');const message=await gmail('message',{id:entry.id}),headers=message.payload?.headers||[],field=name=>headers.find(x=>x.name.toLowerCase()===name)?.value||'';
   if(!senderMatches(field('from'),settings.sender)||settings.subject&&!field('subject').toLowerCase().includes(settings.subject.toLowerCase()))continue;
   checked++;$('syncStatus').textContent='Procesando correo '+checked+' de '+ids.length+'…';
   const parts=flatten(message.payload),pdfs=parts.filter(p=>p.mimeType==='application/pdf'||/\.pdf$/i.test(p.filename||'')),added=[];
   for(const [index,part] of pdfs.entries()){
    const key='gmail:'+entry.id+':'+(part.partId||index);if(rows.some(r=>r.sourceKey===key&&isReady(r)&&r.breakdownChecked===true)){duplicates++;continue}
    const meta={supplier:settings.supplier||settings.sender,sourceSender:settings.sender,receivedDate:emailDate(message.internalDate),source:'gmail',sourceKey:key,fileName:part.filename||'Factura PDF'};
    if((part.body?.size||0)>20*1024*1024){added.push(pendingInvoice(meta,'PDF mayor de 20 MB.'));continue}
    try{const data=part.body?.data||(part.body?.attachmentId?(await gmail('attachment',{id:entry.id,attachmentId:part.body.attachmentId})).data:'');
     if(!data)throw Error('El PDF no contiene datos descargables.');added.push(await fromPdf(base64Bytes(data),meta))
    }catch(err){if(err.status===423||!isUnlocked()||err.reconnect)throw err;added.push(pendingInvoice(meta,err.message||'Error al leer el adjunto.'))}
   }
   if(added.length){const merged=mergeRetry(rows,added);duplicates+=merged.duplicates;imported+=merged.inserted;reprocessed+=merged.updated;await saveRows(merged.rows)}
  }
  lastSync=Date.now();try{localStorage.setItem(LAST_SYNC,String(lastSync))}catch{}
  $('syncStatus').textContent=checked+' correos coincidentes · '+imported+' facturas nuevas · '+reprocessed+' reanalizadas · '+duplicates+' duplicadas · '+rows.filter(r=>typeof r.kwh==='number').length+' facturas con kWh'+(truncated?' · límite de 250 correos, cambia la fecha inicial si necesitas más.':'');
  if(!checked)notify('No se encontraron correos que coincidan. Comprueba remitente, asunto y fecha inicial.');else if(automatic&&!imported&&!reprocessed)notify('Facturas al día. No hay nuevas.');else notify('Sincronización terminada. Los registros incompletos aparecen en Facturas para revisar.');
 }catch(err){$('syncStatus').textContent='Sincronización interrumpida. Las facturas ya guardadas se conservan.';notify(err.message)}
 finally{busy=false;render()}
}
async function maybeAutoSync({force=false}={}){
 if(!isUnlocked()||permanentBusy||busy||demoMode||document.visibilityState!=='visible')return;
 await checkPermanent(force);
 if(settings.autoSync===false){$('syncStatus').textContent='Actualización automática desactivada.';return}
 if(!permanent.connected){$('syncStatus').textContent='Conecta Gmail de forma segura una sola vez desde Ajustes.';return}
 if(!force&&lastAttempt&&Date.now()-lastAttempt<15000)return;
 if(isUnlocked())await syncGmail({automatic:true});
}
$('sync').onclick=()=>syncGmail();$('retryPending').onclick=()=>syncGmail();
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void maybeAutoSync()});
window.addEventListener('pageshow',()=>void maybeAutoSync());
window.addEventListener('online',()=>void maybeAutoSync());
window.addEventListener('focus',()=>void maybeAutoSync());

$('importPdf').onclick=()=>$('pdfInput').click();
$('pdfInput').onchange=async()=>{
 if(busy||demoMode)return;const files=[...$('pdfInput').files];$('pdfInput').value='';if(!files.length)return;
 busy=true;render();let imported=0,dup=0;try{for(const f of files){notify('Leyendo '+f.name+' en tu dispositivo…');const meta={supplier:$('importSupplier').value.trim().slice(0,80)||settings.supplier||'',source:'manual',fileName:f.name};const item=await fromPdf(new Uint8Array(await f.arrayBuffer()),meta);const merged=mergeRetry(rows,[item]);dup+=merged.duplicates;imported+=merged.inserted+merged.updated;await saveRows(merged.rows)}notify(imported+' PDF añadidos o actualizados · '+dup+' duplicados. Revisa los datos extraídos.')}catch(err){notify(err.message)}finally{busy=false;render()}
};
function openEdit(record){const x=record||{};$('editTitle').textContent=record?'Revisar factura':'Añadir factura';$('editWarnings').textContent=(x.warnings||[]).join(' ')||'Comprueba los datos con la factura original.';$('editId').value=x.id||'';$('editSupplier').value=x.supplier||settings.supplier||'';$('editNumber').value=x.invoiceNumber||'';$('editDate').value=x.date||'';$('editStart').value=x.periodStart||'';$('editEnd').value=x.periodEnd||'';$('editTotal').value=x.total??'';$('editKwh').value=x.kwh??'';$('editError').textContent='';$('editDialog').showModal()}
$('addManual').onclick=()=>openEdit(null);$('closeEdit').onclick=()=>$('editDialog').close();
$('billForm').onsubmit=async ev=>{
 ev.preventDefault();const date=$('editDate').value,start=$('editStart').value,end=$('editEnd').value,total=Number($('editTotal').value),kwh=Number($('editKwh').value);
 if(!validDate(end||date)||date&&!validDate(date)||start&&!validDate(start)||end&&!validDate(end)||start&&end&&start>end||!Number.isFinite(total)||!Number.isFinite(kwh)||kwh<0||!$('editTotal').value||!$('editKwh').value){$('editError').textContent='Comprueba las fechas, el importe y el consumo.';return}
 const old=rows.find(x=>x.id===$('editId').value),next={...(old||{id:crypto.randomUUID?.()||String(Date.now()),source:'manual',sourceKey:'',hash:'',fileName:'Entrada manual',receivedDate:''}),supplier:$('editSupplier').value.trim().slice(0,80),invoiceNumber:$('editNumber').value.trim().slice(0,80),date,periodStart:start,periodEnd:end,total,kwh,status:'confirmed',warnings:[]};
 if(old&&old.total!==total){next.breakdown={};next.breakdownChecked=false}
 try{await saveRows(old?rows.map(r=>r.id===old.id?next:r):[...rows,next]);$('editDialog').close();notify('Factura guardada.' )}catch(err){$('editError').textContent=err.message}
};
$('billList').onclick=async ev=>{const b=ev.target.closest('button');if(!b||demoMode)return;if(b.dataset.edit)openEdit(rows.find(x=>x.id===b.dataset.edit));if(b.dataset.delete&&confirm('¿Eliminar esta factura del historial de este dispositivo?')){try{await saveRows(rows.filter(r=>r.id!==b.dataset.delete));notify('Factura eliminada.')}catch(err){notify(err.message)}}};
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
const csvCell=s=>'"'+String(s??'').replace(/^[=+@-](?=\D)/,"'$&").replace(/"/g,'""')+'"';
$('exportCsv').onclick=()=>{if(!confirm('El CSV descargado no estará cifrado. ¿Exportarlo?'))return;const data=[['Compañía','Factura','Emisión','Desde','Hasta','Importe EUR','Consumo kWh','Estado','Energía EUR','Potencia EUR','Impuesto eléctrico EUR','IVA EUR','Alquiler EUR','Otros EUR'],...rows.map(r=>[r.supplier,r.invoiceNumber,r.date,r.periodStart,r.periodEnd,r.total===null?'':String(r.total).replace('.',','),r.kwh===null?'':String(r.kwh).replace('.',','),r.status,...['energy','power','electricityTax','vat','rental','other'].map(k=>typeof r.breakdown?.[k]==='number'?String(r.breakdown[k]).replace('.',','):'')])];download('facturas-luz.csv','\ufeff'+data.map(row=>row.map(csvCell).join(';')).join('\n'),'text/csv;charset=utf-8')};
$('backup').onclick=()=>{if(confirm('La copia descargada no estará cifrada. Guárdala en un lugar seguro. ¿Exportarla?'))download('mi-energia-copia.json',JSON.stringify({version:1,records:rows},null,2),'application/json')};
$('restore').onclick=()=>$('backupFile').click();
$('backupFile').onchange=async()=>{try{const f=$('backupFile').files[0];$('backupFile').value='';if(!f)return;if(f.size>5*1024*1024)throw Error('Copia demasiado grande.');const data=JSON.parse(await f.text());if(data.version!==1||!Array.isArray(data.records)||data.records.length>10000)throw Error('Formato de copia no reconocido.');
 const imported=data.records.map(r=>{if(!r||typeof r.id!=='string'||!['pending','extracted','confirmed'].includes(r.status))throw Error('Copia inválida.');let x={};for(const k of ['id','supplier','invoiceNumber','fileName','source','sourceKey','hash'])x[k]=String(r[k]||'').slice(0,250);for(const k of ['date','periodStart','periodEnd','receivedDate'])x[k]=validDate(r[k])?r[k]:'';x.total=typeof r.total==='number'&&Number.isFinite(r.total)?r.total:null;x.kwh=typeof r.kwh==='number'&&Number.isFinite(r.kwh)&&r.kwh>=0?r.kwh:null;x.breakdown=cleanBreakdown(r.breakdown);x.breakdownChecked=r.breakdownChecked===true;x.status=r.status;x.warnings=Array.isArray(r.warnings)?r.warnings.map(w=>String(w).slice(0,150)).slice(0,5):[];return x});
 const ids=new Set(rows.map(r=>r.id)),merged=mergeUnique(rows,imported.filter(r=>!ids.has(r.id)));if(confirm('¿Añadir '+(merged.rows.length-rows.length)+' facturas de esta copia sin borrar las existentes?')){await saveRows(merged.rows);notify('Copia importada.')}}
 catch(err){notify(err.message)}};
$('clear').onclick=async()=>{if(confirm('¿Borrar todo el historial local? No se eliminará ningún correo de Gmail.')){try{await saveRows([]);notify('Historial local eliminado.')}catch(err){notify(err.message)}}};
fillSettings();render();if(loadError)notify(loadError);
const reached=new URLSearchParams(location.search).get('gmail');if(reached){history.replaceState(null,'',location.pathname);setScreen('settings');permanentNotice(callbackMessage(reached));}
document.addEventListener('energia-unlocked',()=>void maybeAutoSync({force:true}));
