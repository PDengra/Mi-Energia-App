import {extractBreakdown,mergeBreakdowns,enrichBreakdown} from './insights-v11.js';
/* Parsing without guesses: only explicitly labelled amounts, consumption and dates. */
const normalize=s=>String(s??'').normalize('NFKC').replace(/\u00a0/g,' ').replace(/\r/g,'\n');
export const validDate=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s};
export function parseDate(value){
 const s=String(value||'').trim();let m=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/),y,mo,d;
 if(m){[,y,mo,d]=m}else{m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);if(!m)return '';[,d,mo,y]=m}
 const iso=y+'-'+mo.padStart(2,'0')+'-'+d.padStart(2,'0');return validDate(iso)?iso:'';
}
export function parseNumber(value){
 let s=String(value??'').trim().replace(/\s/g,'').replace(/[€]/g,'');
 if(!/^-?\d+(?:[.,]\d+)*$/.test(s))return null;
 const comma=s.lastIndexOf(','),dot=s.lastIndexOf('.');
 if(comma>=0&&dot>=0){s=comma>dot?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'')}
 else if(comma>=0){s=s.replace(/\./g,'').replace(',','.')}
 else if(dot>=0&&/^\d{1,3}(?:\.\d{3})+$/.test(s.replace(/^-/,'') ))s=s.replace(/\./g,'');
 let n=Number(s);return Number.isFinite(n)?n:null;
}
const num='(-?\\d+(?:[.,]\\d+)*)(?:\\s*)';
const dt='(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4})';
function unique(values){return [...new Set(values.filter(x=>x!==null&&x!==''))]}
function labelledNumbers(text,labels,unit){
 const values=[];
 for(const label of labels){
  const re=new RegExp('(?:^|\\n|\\b)'+label+'[ \\t:·–-]*(?:\\n[ \\t]*)?'+num+unit+'(?=\\s|$|[.,;])','gim');
  for(const m of text.matchAll(re))values.push(parseNumber(m[1]));
  const before=new RegExp('(?:^|\\n|\\b)'+label+'[ \\t:·–-]*(?:\\n[ \\t]*)?'+unit+'[ \\t]*'+num+'(?=\\s|$|[.,;])','gim');
  for(const m of text.matchAll(before))values.push(parseNumber(m[1]));
  const inLabel=new RegExp('(?:^|\\n|\\b)'+label+'[ \\t]*\\(('+unit+')\\)[ \\t:·–-]*(?:\\n[ \\t]*)?'+num+'(?=\\s|$|[.,;])','gim');
  for(const m of text.matchAll(inLabel))values.push(parseNumber(m[2]));

 }
 return unique(values);
}
// Eres Energía bills historically use three layouts. Only use the charged energy
// row or explicitly identified active consumption; never take a historical mean.
function eresConsumption(text,supplier){
 if(!/eres\s*energ[ií]a|eresenergia|daimuz\s+energ[ií]a/i.test(supplier+' '+text)&&!/n[úu]mero\s+factura\s*:\s*\d{4}\/EL\/\d+|importe\s+t[eé]rmino\s+energ[ií]a\s+activa|activa\s*[-–—]\s*consumo|\bconsumo\s+energ[ií]a\b/i.test(text))return null;
 text=text.replace(/(\d)[ \t]*([,.])[ \t]*(?=\d)/g,'$1$2').replace(/k[ \t]*w[ \t]*h/gi,'kWh');
 const n='(-?\\d+(?:[.,]\\d+)*)(?:[ \\t]*)', round=x=>Math.round(x*100)/100;
 // Exact label in the energy table, then the quantity column, regardless of
 // the positioning of price or line amount. A standalone €/kWh is not a quantity.
 const labelled=[];
 for(const line of text.split('\n')){
  if(!/\bconsumo\s+energ[ií]a\b/i.test(line))continue;
  const quantities=unique([...line.matchAll(new RegExp(n+'kWh(?!\\s*\\/)','gi'))].map(m=>parseNumber(m[1])));
  if(quantities.length===1&&quantities[0]>=0)labelled.push(quantities[0])
 }
 const labelledUnique=unique(labelled);
 if(labelledUnique.length===1)return round(labelledUnique[0]);
 if(labelledUnique.length>1)return null;
 // Price per kWh, actual quantity, and line amount, from the energy section.
 const rows=[...text.matchAll(new RegExp(n+'€\\s*\\/\\s*kWh\\s+'+n+'kWh\\s+'+n+'€','gi'))].map(m=>({rate:parseNumber(m[1]),qty:parseNumber(m[2]),charge:parseNumber(m[3])})).filter(x=>x.rate!==null&&x.qty!==null&&x.qty>=0&&x.charge!==null&&Math.abs(x.rate*x.qty-x.charge)<=Math.max(.15,Math.abs(x.charge)*.025));
 const distinct=unique(rows.map(x=>[x.rate,x.qty,x.charge].join('|')));
 if(distinct.length===1)return round(rows[0].qty);
 // Explicit period quantities in the active-energy charge block. Sum only
 // one value for each of the three named tariff periods.
 const block=text.match(/importe\s+t[eé]rmino\s+energ[ií]a\s+activa([\s\S]{1,2500}?)(?=\b(?:importe\s+t[eé]rmino\s+(?!energ[ií]a\s+activa)|total\s+factura|impuesto\s+el[eé]ctrico|total\s+energ[ií]a|reactiva|alquiler)|$)/i);
 if(block){
  const values=[];
  for(const name of ['(?:P\\s*1|punta)','(?:P\\s*2|llano)','(?:P\\s*3|valle)']){
   const matches=unique([...block[1].matchAll(new RegExp('(?:^|\\n|\\b)'+name+'[ \\t:·–-]*(?:\\n[ \\t]*)?'+n+'kWh(?!\\s*\\/)','gim'))].map(m=>parseNumber(m[1])));
   if(matches.length!==1||matches[0]<0){values.length=0;break}values.push(matches[0])
  }
  if(values.length===3)return round(values.reduce((a,b)=>a+b,0))
  // Detailed bills may put the quantity first, then x cent€/kWh, with
  // P1/P2/P3 on the same row. Capture exactly one quantity per labeled line.
  const labelled={};
  for(const line of block[1].split('\n')){
   const period=line.match(/(?:^|\b)P\s*([123])\b/i),qty=[...line.matchAll(new RegExp(n+'kWh(?!\\s*\\/)','gi'))].map(m=>parseNumber(m[1]));
   if(period&&qty.length===1&&qty[0]>=0){const key=period[1];if(labelled[key]!==undefined&&labelled[key]!==qty[0]){labelled[key]=null}else if(labelled[key]!==null)labelled[key]=qty[0]}
  }
  if(['1','2','3'].every(k=>typeof labelled[k]==='number'))return round(labelled[1]+labelled[2]+labelled[3])
 }
 // Historic reading table: three consumption period cells, not meter readings.
 const active=text.match(/\bactiva\s*[-–—]\s*consumo\s*(?:\(kWh\))?[ :\t]*\n?([^\n]+?)(?=\n|\b(?:reactiva|potencia|total)\b|$)/i);
 if(active){
  const row=active[1].trim();
  const cells=row.match(/^(-?\d+(?:[.,]\d+)*)\s*(?:kWh\s*)?\s+(-?\d+(?:[.,]\d+)*)\s*(?:kWh\s*)?\s+(-?\d+(?:[.,]\d+)*)\s*(?:kWh)?\s*$/i);
  if(cells){const qty=cells.slice(1).map(parseNumber);if(qty.every(x=>x!==null&&x>=0))return round(qty.reduce((a,b)=>a+b,0))}
 }
 return null
}
export function extractInvoice(raw,{supplier='',receivedDate='',fileName='',source='manual',sourceKey='',hash='',sourceSender=''}={}){
 const text=normalize(raw).slice(0,500000);const warnings=[];
 const totals=labelledNumbers(text,[
  'total\\s+(?:a\\s+(?:pagar|cobrar)|factura|de\\s+la\\s+factura)',
  'importe\\s+(?:total(?:\\s+(?:de\\s+la\\s+)?factura)?|a\\s+(?:pagar|cobrar)|(?:de\\s+la\\s+)?factura)',
  'total\\s+importe(?:\\s+factura)?','importe\\s+facturado','total\\s+recibo',
  'factura\\s+total','total\\s+a\\s+abonar','importe\\s+del\\s+recibo','total\\s+con\\s+impuestos','importe\\s+final'
 ],'(?:€|EUR|euros?)');
 const consumptions=labelledNumbers(text,[
  'consumo\\s+(?:total(?:\\s+de\\s+energ[ií]a)?|facturado|de\\s+energ[ií]a)',
  'energ[ií]a\\s+(?:consumida|total\\s+facturada|total\\s+consumida)',
  'total\\s+(?:consumo|energ[ií]a\\s+consumida)',
  '(?:tu\\s+|su\\s+)?consumo\\s+(?:en|durante|de)\\s+(?:este\\s+|el\\s+)?per[ií]odo(?:\\s+facturado)?(?:\\s+(?:ha\\s+sido|es|fue)\\s+de)?',
  'consumo\\s+el[eé]ctrico\\s+total','energ[ií]a\\s+facturada','consumo\\s+de\\s+electricidad','total\\s+consumido','energ[ií]a\\s+activa\\s+facturada','consumo\\s+del\\s+per[ií]odo'
 ],'kWh');
 let total=totals.length===1?totals[0]:null,kwh=consumptions.length===1&&consumptions[0]>=0?consumptions[0]:null;
 const eres=eresConsumption(text,supplier+' '+sourceSender);if(eres!==null){if(consumptions.length===0||consumptions.length===1&&Math.abs(consumptions[0]-eres)<=.01)kwh=eres;else kwh=null}
 if(total===null)warnings.push(totals.length>1?'Varios importes totales distintos.':'No se localizó un importe total inequívoco.');
 if(kwh===null)warnings.push(consumptions.length>1?'Varios consumos distintos.':'No se localizó un consumo total inequívoco.');
 const dates=unique([...text.matchAll(new RegExp('(?:fecha\\s+(?:de\\s+)?(?:emisi[oó]n|factura|facturaci[oó]n)|fecha\\s+del\\s+recibo)[\\s:·-]*'+dt,'gi'))].map(m=>parseDate(m[1])));
 const periods=[...text.matchAll(new RegExp('(?:per[ií]odo\\s+(?:de\\s+)?(?:facturaci[oó]n|consumo|suministro|liquidaci[oó]n)|per[ií]odo\\s+facturado)[\\s:·-]*(?:desde|del|de)?\\s*'+dt+'\\s*(?:al|hasta|a|–|—|-)?\\s*'+dt,'gi'))].map(m=>[parseDate(m[1]),parseDate(m[2])]).filter(([a,b])=>a&&b&&a<=b);
 const starts=unique([...text.matchAll(new RegExp('(?:inicio\\s+(?:del\\s+)?per[ií]odo|fecha\\s+inicio\\s+(?:del\\s+)?per[ií]odo)[\\s:·-]*'+dt,'gi'))].map(m=>parseDate(m[1])));
 const ends=unique([...text.matchAll(new RegExp('(?:fin\\s+(?:del\\s+)?per[ií]odo|fecha\\s+fin\\s+(?:del\\s+)?per[ií]odo)[\\s:·-]*'+dt,'gi'))].map(m=>parseDate(m[1])));
 if(starts.length===1&&ends.length===1&&starts[0]<=ends[0])periods.push([starts[0],ends[0]]);
 const period=periods.length&&periods.every(v=>v[0]===periods[0][0]&&v[1]===periods[0][1])?periods[0]:['',''];
 const date=dates.length===1?dates[0]:'';
 if(periods.length>1&&!period[1])warnings.push('Periodos discrepantes: revisa las fechas.');
 if(!date&&!period[1])warnings.push(dates.length>1?'Varias fechas de emisión.':'Falta la fecha de factura o el periodo.');
 const refs=unique([...text.matchAll(/(?:n[úu]mero\s+(?:de\s+)?factura|factura\s+n[ºo°úu]?(?:mero)?\.?|referencia\s+factura)[ \t:·-]*([A-Z0-9][A-Z0-9./_-]{3,48})/gi)].map(m=>m[1]));
 return {id:globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random(),supplier,receivedDate,fileName,source,sourceKey,hash,invoiceNumber:refs.length===1?refs[0]:'',date,periodStart:period[0]||'',periodEnd:period[1]||'',total,kwh,breakdown:extractBreakdown(text,parseNumber),breakdownChecked:!!text.trim()&&total!==null,status:warnings.length?'pending':'extracted',warnings};
}
export function extractPdfInvoice(variants,meta={}){
 const raw=extractInvoice(variants.raw,meta),layout=extractInvoice(variants.layout,meta);const chosen={...raw};
 for(const [key,warning] of [['total','importe'],['kwh','consumo']]){
  const a=raw[key],b=layout[key];
  if(a===null&&b!==null&&!raw.warnings.some(w=>w.startsWith(key==='total'?'Varios importes':'Varios consumos'))){chosen[key]=b;chosen.warnings=chosen.warnings.filter(w=>!w.toLowerCase().includes(warning))}
  else if(a!==null&&b!==null&&Math.abs(a-b)>.01){chosen[key]=null;chosen.warnings=chosen.warnings.filter(w=>!w.toLowerCase().includes(warning));chosen.warnings.push('Lecturas discrepantes de '+warning+'.')}
 }
 if(!raw.date&&layout.date)chosen.date=layout.date;
 if(raw.date&&layout.date&&raw.date!==layout.date){chosen.date='';chosen.warnings.push('Fechas de emisión discrepantes.')}
 if(!raw.periodEnd&&layout.periodEnd&&!raw.warnings.some(w=>w.includes('Periodos discrepantes'))){chosen.periodStart=layout.periodStart;chosen.periodEnd=layout.periodEnd}
 if(raw.periodEnd&&layout.periodEnd&&(raw.periodStart!==layout.periodStart||raw.periodEnd!==layout.periodEnd)){chosen.periodStart='';chosen.periodEnd='';chosen.warnings.push('Periodos discrepantes: revisa las fechas.')}
 if(chosen.date||chosen.periodEnd)chosen.warnings=chosen.warnings.filter(w=>!w.startsWith('Falta la fecha'));
 if(!raw.invoiceNumber&&layout.invoiceNumber)chosen.invoiceNumber=layout.invoiceNumber;
 chosen.breakdown=mergeBreakdowns(raw.breakdown,layout.breakdown);chosen.breakdownChecked=chosen.total!==null&&(raw.breakdownChecked||layout.breakdownChecked);
 chosen.status=chosen.warnings.length?'pending':'extracted';return chosen
}
export function isReady(r){return (r.status==='extracted'||r.status==='confirmed')&&typeof r.total==='number'&&Number.isFinite(r.total)&&typeof r.kwh==='number'&&Number.isFinite(r.kwh)&&r.kwh>=0&&validDate(r.periodEnd||r.date)}
export const billDate=r=>r.periodEnd||r.date||r.receivedDate||'';
export function mergeUnique(existing,added){
 const out=existing.slice(),keys=new Set(existing.map(x=>x.sourceKey).filter(Boolean)),hashes=new Set(existing.map(x=>x.hash).filter(Boolean)),refs=new Set(existing.filter(x=>x.invoiceNumber&&x.supplier).map(x=>(x.supplier+'|'+x.invoiceNumber).toLowerCase()));
 let duplicates=0;
 for(const x of added){
  const ref=x.invoiceNumber&&x.supplier?(x.supplier+'|'+x.invoiceNumber).toLowerCase():'';
  if(x.sourceKey&&keys.has(x.sourceKey)||x.hash&&hashes.has(x.hash)||ref&&refs.has(ref)){duplicates++;continue}
  out.push(x);if(x.sourceKey)keys.add(x.sourceKey);if(x.hash)hashes.add(x.hash);if(ref)refs.add(ref)
 }
 return {rows:out,duplicates};
}
// Upgrade previously pending Gmail records in place; never replace a confirmed record.
export function mergeRetry(existing,added){
 const out=existing.slice();let updated=0,duplicates=0,inserted=0;
 for(const x of added){
  let i=x.sourceKey?out.findIndex(r=>r.sourceKey===x.sourceKey):-1;
  if(i<0&&x.hash)i=out.findIndex(r=>r.hash===x.hash);
  if(i>=0){
    const old=out[i];
    if(old.status!=='pending'){const enriched=enrichBreakdown(old,x);if(enriched&&(!old.breakdownChecked||JSON.stringify(enriched.breakdown)!==JSON.stringify(old.breakdown||{}))){out[i]=enriched;updated++;continue}duplicates++;continue}
    const other=out.findIndex((r,j)=>j!==i&&isReady(r)&&((x.hash&&r.hash===x.hash)||(x.invoiceNumber&&r.invoiceNumber===x.invoiceNumber&&x.supplier&&x.supplier===r.supplier)));
    if(other>=0){out.splice(i,1);duplicates++;continue}
    // An unsuccessful retry must not erase already extracted fields.
    if(!isReady(x)){for(const k of ['total','kwh','date','periodStart','periodEnd','invoiceNumber'])if(x[k]===null||x[k]==='')x[k]=old[k]??x[k]}
    out[i]={...x,breakdown:mergeBreakdowns(old.breakdown,x.breakdown),breakdownChecked:x.breakdownChecked||old.breakdownChecked||false,id:old.id,sourceKey:old.sourceKey||x.sourceKey,source:old.sourceKey?old.source:x.source,supplier:old.supplier||x.supplier,receivedDate:old.receivedDate||x.receivedDate};updated++;continue
  }
  const m=mergeUnique(out,[x]);if(m.duplicates){duplicates++;continue}
  out.push(x);inserted++;
 }
 return {rows:out,updated,duplicates,inserted}
}
export function summarize(rows,year){
 const subset=rows.filter(r=>!year||billDate(r).startsWith(year+'-'));
 const ready=subset.filter(isReady),validTotal=r=>typeof r.total==='number'&&Number.isFinite(r.total),validKwh=r=>typeof r.kwh==='number'&&Number.isFinite(r.kwh)&&r.kwh>=0;
 const amounts=subset.filter(validTotal).sort((a,b)=>billDate(b).localeCompare(billDate(a))),consumptions=subset.filter(validKwh),months=new Map();
 for(const r of subset){
  // Use only an actual billing date, never assign charges to the email-received month.
  const date=r.periodEnd||r.date;if(!validDate(date)||(!validTotal(r)&&!validKwh(r)))continue;
  const key=date.slice(0,7),m=months.get(key)||{month:key,total:0,kwh:0,totalCount:0,kwhCount:0,count:0};
  if(validTotal(r)){m.total+=r.total;m.totalCount++}
  if(validKwh(r)){m.kwh+=r.kwh;m.kwhCount++}
  m.count++;months.set(key,m)
 }
 const total=amounts.reduce((sum,r)=>sum+r.total,0);
 return {count:ready.length,recordCount:subset.length,pending:subset.length-ready.length,amountCount:amounts.length,kwhCount:consumptions.length,total,kwh:consumptions.reduce((sum,r)=>sum+r.kwh,0),average:amounts.length?total/amounts.length:0,latest:amounts[0]||null,months:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month))};
}
export function gmailQuery(settings){
 const sender=String(settings.sender||'').trim();
 if(!/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(sender))throw Error('Indica el correo exacto de tu compañía eléctrica.');
 const subject=String(settings.subject||'').replace(/["\r\n]/g,'').trim().slice(0,80),after=settings.after||'';
 if(after&&!validDate(after))throw Error('La fecha inicial no es válida.');
 return 'from:('+sender+') '+(subject?'subject:"'+subject+'" ':'')+(after?'after:'+after.replace(/-/g,'/')+' ':'')+(settings.pdfOnly?'has:attachment filename:pdf ':'')+'-in:trash -in:spam';
}
export function senderMatches(from,expected){
 const s=String(from||'').trim(),addr=s.match(/<([^<>]+)>\s*$/)?.[1]||s;
 return addr.trim().toLowerCase()===String(expected||'').trim().toLowerCase()
}
