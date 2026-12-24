import {validDate} from './parser-v5.js';
const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const parts=iso=>({day:String(Number(iso.slice(8,10))),month:months[Number(iso.slice(5,7))-1]});
const full=iso=>iso.split('-').reverse().join('/');
export const hasBillingPeriod=r=>validDate(r.periodStart)&&validDate(r.periodEnd)&&r.periodStart<=r.periodEnd;
// Use precisely the records and metric contributing to the monthly bar, not
// the month of email reception. Never synthesize missing invoice dates.
export function billingPeriods(rows,month,metric){
 const periods=new Map();
 for(const r of rows){
  const date=r.periodEnd||r.date, value=r[metric];
  if(!validDate(date)||date.slice(0,7)!==month||typeof value!=='number'||!Number.isFinite(value)||(metric==='kwh'&&value<0))continue;
  if(!hasBillingPeriod(r)){periods.set('unknown',{start:'Sin',end:'fechas',label:'Periodo de facturación no disponible',unknown:true});continue}
  const key=r.periodStart+'/'+r.periodEnd;
  periods.set(key,{start:parts(r.periodStart),end:parts(r.periodEnd),label:full(r.periodStart)+' – '+full(r.periodEnd),unknown:false});
 }
 return [...periods.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,v])=>v);
}
