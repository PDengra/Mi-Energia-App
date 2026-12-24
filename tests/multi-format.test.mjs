import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extractPdfInvoice,extractInvoice,isReady,mergeUnique} from '../docs/parser-v5.js';
import {pdfTextVariants} from '../docs/pdf-text-v4.js';
async function parse(name,supplier=''){const bytes=new Uint8Array(await readFile(new URL('../docs/examples/'+name,import.meta.url)));return extractPdfInvoice(await pdfTextVariants(bytes),{supplier})}
test('independent supplier summaries with different field labels',async()=>{
 const a=await parse('factura-demo-resumen.pdf','Sol Demo');assert.equal(a.total,57.36);assert.equal(a.kwh,178.25);assert.equal(a.periodStart,'2026-02-14');assert.equal(a.periodEnd,'2026-03-15');assert.equal(isReady(a),true);
});
test('alternate column order + independent start and end dates',async()=>{
 const b=await parse('factura-demo-tabla.pdf','Nube Demo');assert.equal(b.total,73.49);assert.equal(b.kwh,246.8);assert.equal(b.periodStart,'2026-05-01');assert.equal(b.periodEnd,'2026-05-31');assert.equal(isReady(b),true);
});
test('ambiguous quantity is pending, not replaced by zero',async()=>{
 const c=await parse('factura-demo-revision.pdf');assert.equal(c.total,44);assert.equal(c.kwh,null);assert.equal(c.status,'pending');
});
test('different suppliers may share invoice number but are not duplicates',()=>{
 const text='Factura nº: A1234\nFecha de emisión: 15/02/2026\nTotal factura: 45,00 €\nConsumo total: 90 kWh';
 const a=extractInvoice(text,{supplier:'A'}),b=extractInvoice(text,{supplier:'B'});assert.equal(mergeUnique([a],[b]).rows.length,2);
});
test('conflicting explicit date periods in raw vs layout do not produce fabricated date range',()=>{
 const prefix='Total factura: 45,00 €\nConsumo total: 90 kWh\n';
 const c=extractPdfInvoice({raw:prefix+'Periodo de facturación del 01/01/2026 al 31/01/2026',layout:prefix+'Periodo de facturación del 01/02/2026 al 28/02/2026'});
 assert.equal(c.periodStart,'');assert.equal(c.periodEnd,'');assert.equal(c.status,'pending');
});
