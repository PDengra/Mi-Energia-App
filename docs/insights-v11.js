/* A missing amount is not a zero; use only explicitly extracted invoice data. */
export const breakdownKeys=['energy','power','electricityTax','vat','rental','other'];
const number=v=>typeof v==='number'&&Number.isFinite(v);
const moneyNumber=v=>number(v)&&v>=0;
const cents=n=>Math.round(n*100)/100;
export function cleanBreakdown(value){
 const out={};for(const k of breakdownKeys)if(moneyNumber(value?.[k]))out[k]=cents(value[k]);
 return out;
}
const num='(-?\\d+(?:[.,]\\d+)*)';
export function extractBreakdown(text,parseNumber){
 const normalized=String(text||'').normalize('NFKC').replace(/\r/g,'\n').replace(/\u00a0/g,' ');
 const section=normalized.match(/facturaci[oó]n\s+total\s+del\s+per[ií]odo([\s\S]*?)(?=\btotal\s+factura\s*[: ]*\d)/i);
 const source=section?.[1]||normalized;
 const patterns={
  energy:['total\\s+energ[ií]a','total\\s+consumo','energ[ií]a\\s+consumida','t[eé]rmino\\s+(?:de\\s+)?energ[ií]a(?:\\s+activa)?'],
  power:['total\\s+potencia','t[eé]rmino\\s+(?:de\\s+)?potencia','potencia\\s+contratada'],
  electricityTax:['impuesto\\s+el[eé]ctrico','impuesto\\s+(?:especial\\s+)?(?:sobre|de)\\s+(?:la\\s+)?electricidad'],
  vat:['IVA(?:\\s+\\d+(?:[.,]\\d+)?\\s*%)?','I\\.?V\\.?A\\.?(?:\\s+\\d+(?:[.,]\\d+)?\\s*%)?'],
  rental:['alquiler\\s+(?:de\\s+)?(?:equipos\\s+de\\s+medida|contador(?:es)?)'],
  other:['otros\\s+conceptos','otros\\s+servicios','total\\s+servicios']
 };
 const out={};
 for(const [key,labels] of Object.entries(patterns)){
  const found=[];for(const label of labels){
   const re=new RegExp('(?:^|\\n)\\s*'+label+'[ \\t:·–]*'+num+'[ \\t]*(?:€|EUR|euros?)','gim');
   for(const m of source.matchAll(re)){const n=parseNumber(m[1]);if(moneyNumber(n))found.push(cents(n))}
  }
  const unique=[...new Set(found)];if(unique.length===1)out[key]=unique[0];
 }
 return out;
}
export function mergeBreakdowns(a,b){
 const left=cleanBreakdown(a),right=cleanBreakdown(b),out={};
 for(const k of breakdownKeys){if(number(left[k])&&number(right[k])&&Math.abs(left[k]-right[k])>.01)continue;if(number(left[k]??right[k]))out[k]=left[k]??right[k]}
 return out;
}
// Only enrich an existing invoice when the re-read total matches. Preserve IDs,
// confirmed corrections, original source, dates, cost and consumption.
export function enrichBreakdown(old,next){
 if(!number(old.total)||!number(next.total)||Math.abs(old.total-next.total)>.011||
    (number(old.kwh)&&number(next.kwh)&&Math.abs(old.kwh-next.kwh)>.02))return null;
 const candidate=cleanBreakdown(next.breakdown),existing=cleanBreakdown(old.breakdown);
 if(!next.breakdownChecked)return null;
 const combined={...candidate,...existing};
 return {...old,breakdown:combined,breakdownChecked:true};
}
const dateOf=r=>r.periodEnd||r.date||'';
function monthOf(r){const s=dateOf(r);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s?s.slice(0,7):''}
export function shiftMonth(month,offset){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))return '';
 const [year,m]=month.split('-').map(Number),d=new Date(Date.UTC(year,m-1+offset,1));
 return d.toISOString().slice(0,7);
}
function aggregate(rows){
 if(!rows.length)return null;
 const validTotal=rows.every(r=>number(r.total)),validKwh=rows.every(r=>moneyNumber(r.kwh));
 return {count:rows.length,total:validTotal?cents(rows.reduce((s,r)=>s+r.total,0)):null,kwh:validKwh?cents(rows.reduce((s,r)=>s+r.kwh,0)):null};
}
export function change(current,previous){return number(current)&&number(previous)&&previous>0?Math.round((current-previous)/previous*1000)/10:null}
export function computeInsights(rows,year='',selectedMonth=''){
 const groups=new Map();
 for(const r of rows){const key=monthOf(r);if(!key)continue;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}
 const months=[...groups.keys()].sort().reverse().filter(m=>!year||m.startsWith(year+'-'));
 const month=months.includes(selectedMonth)?selectedMonth:months[0]||'';
 if(!month)return {months,month,comparison:null,breakdown:null,forecast:null};
 const dated=groups.get(month),current=aggregate(dated),priorMonth=shiftMonth(month,-1),priorYear=shiftMonth(month,-12);
 const previous=aggregate(groups.get(priorMonth)||[]),yearAgo=aggregate(groups.get(priorYear)||[]);
 const compare=base=>({base,total:change(current.total,base?.total),kwh:change(current.kwh,base?.kwh)});
 // If there are multiple bills in the selected month, show each invoice instead
 // of combining ambiguous partial line items.
 const latest=dated.slice().sort((a,b)=>dateOf(b).localeCompare(dateOf(a)))[0];
 const breakdown=invoiceBreakdown(latest);
 // Use three consecutive billed months ending at the chosen month. Do not
 // forecast from a missing month or from a negative correction/credit.
 const history=[-2,-1,0].map(offset=>aggregate(groups.get(shiftMonth(month,offset))||[]));
 const estimate=key=>history.every(m=>m&&moneyNumber(m[key]))?cents(history.reduce((s,m)=>s+m[key],0)/3):null;
 const nextCost=estimate('total'),nextKwh=estimate('kwh');
 return {months,month,current,comparison:{priorMonth,priorYear,previous:compare(previous),yearAgo:compare(yearAgo)},breakdown:{...breakdown,invoice:latest,count:dated.length},forecast:{month:shiftMonth(month,1),total:nextCost,kwh:nextKwh,annual:nextCost===null?null:cents(nextCost*12)}};
}
export function invoiceBreakdown(row={}){
 const b=cleanBreakdown(row.breakdown),total=number(row.total)?row.total:null;
 const taxes=number(b.electricityTax)&&number(b.vat)?cents(b.electricityTax+b.vat):null;
 const partialTax=taxes===null&&(number(b.electricityTax)||number(b.vat))?cents((b.electricityTax??0)+(b.vat??0)):null;
 const others=number(b.rental)||number(b.other)?cents((b.rental??0)+(b.other??0)):null;
 const items=[{key:'energy',label:'Energía consumida',value:b.energy??null},{key:'power',label:'Potencia contratada',value:b.power??null},{key:'taxes',label:partialTax!==null?'Impuestos identificados':'Impuestos',value:taxes??partialTax},{key:'other',label:'Otros conceptos identificados',value:others}];
 const known=Object.keys(b).length>0,sum=cents(items.reduce((s,i)=>s+(i.value??0),0));
 const consistent=known&&total!==null&&total>=0&&sum<=total+.02;
 const remainder=consistent?Math.max(0,cents(total-sum)):null;
 return {items,total,known,consistent,remainder,complete:consistent&&remainder<=.02,
  effective:moneyNumber(total)&&number(row.kwh)&&row.kwh>0?total/row.kwh:null,
  checked:row.breakdownChecked===true};
}
