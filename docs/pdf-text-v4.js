let pdfLib=null;
// Reconstruct rows by physical coordinates. PDF text objects frequently arrive in
// column or painting order instead of reading order; never assume item order.
export function layoutLines(items){
 const groups=[];
 const tokens=items.filter(i=>i.str?.trim()&&Number.isFinite(i.transform?.[4])&&Number.isFinite(i.transform?.[5])).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5],w:i.width||0,h:Math.abs(i.height||i.transform[3]||8)})).sort((a,b)=>b.y-a.y||a.x-b.x);
 for(const token of tokens){const row=groups[groups.length-1],threshold=Math.max(2,Math.min(4,token.h*.30));if(row&&Math.abs(row.y-token.y)<=threshold){row.tokens.push(token);row.y=(row.y*(row.tokens.length-1)+token.y)/row.tokens.length}else groups.push({y:token.y,tokens:[token]})}
 return groups.map(row=>{
  const ordered=row.tokens.sort((a,b)=>a.x-b.x);let line='',previous=null;
  for(const t of ordered){const gap=previous?t.x-(previous.x+previous.w):999;const join=previous&&gap<Math.max(.7,t.h*.10)&&!(/\s$/.test(line)||/^\s/.test(t.s));line+=(line&&!join?' ':'')+t.s;previous=t}
  return line.trim()
 }).filter(Boolean)
}
export async function pdfTextVariants(bytes){
 if(bytes.byteLength>20*1024*1024)throw Error('PDF mayor de 20 MB: importar manualmente una copia más pequeña.');
 if(!pdfLib){pdfLib=await import('./vendor/pdfjs/pdf.min.mjs');pdfLib.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href}
 let pdf;try{pdf=await pdfLib.getDocument({data:bytes,isEvalSupported:false,cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href}).promise;
 if(pdf.numPages>60)throw Error('PDF de más de 60 páginas. Revisa si corresponde a una factura.');
 const result=[],spatial=[];for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i),content=await page.getTextContent();let line='',lastY=null;
 for(const item of content.items){if(!item.str)continue;const y=item.transform?.[5];if(lastY!==null&&Number.isFinite(y)&&Math.abs(y-lastY)>3){result.push(line);line=''}line+=(line?' ':'')+item.str;if(item.hasEOL){result.push(line);line='';lastY=null}else lastY=y}
 if(line)result.push(line);spatial.push(...layoutLines(content.items));page.cleanup()}
 const raw=result.join('\n'),layout=spatial.join('\n');if(!raw.trim())throw Error('PDF escaneado o sin texto. Necesita revisión manual.');return {raw,layout}
 }finally{if(pdf)await pdf.destroy().catch(()=>{})}
}
export async function pdfText(bytes){return (await pdfTextVariants(bytes)).raw}
