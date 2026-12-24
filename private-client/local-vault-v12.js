const LEGACY='mi-energia-v1-records',STORE='mi-energia-v2-records-encrypted';
const utf8=new TextEncoder(),aad=utf8.encode('Mi Energía · historial local · v2');
let key=null;
const from64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
function to64(array){let s='';for(let i=0;i<array.length;i+=8192)s+=String.fromCharCode(...array.subarray(i,i+8192));return btoa(s)}
export async function initializeVault(raw){const bytes=from64(raw);if(bytes.length!==32)throw Error('Clave local inválida.');key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);bytes.fill(0)}
export function clearVault(){key=null}
export async function encryptRecords(records){if(!key)throw Error('Desbloquea Mi Energía.');const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,utf8.encode(JSON.stringify(records))));return JSON.stringify({v:2,iv:to64(iv),ciphertext:to64(ciphertext)})}
export async function decryptRecords(raw){if(!key)throw Error('Desbloquea Mi Energía.');const data=JSON.parse(raw);if(data.v!==2)throw Error('Formato de historial no reconocido.');const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(data.iv),additionalData:aad},key,from64(data.ciphertext));const records=JSON.parse(new TextDecoder().decode(decoded));if(!Array.isArray(records))throw Error('Historial no válido.');return records}
export async function saveEncryptedRecords(records,storage=localStorage){const encrypted=await encryptRecords(records);if(!key)throw Error('Sesión bloqueada.');storage.setItem(STORE,encrypted)}
export async function loadEncryptedRecords(storage=localStorage){
 const encrypted=storage.getItem(STORE);
 if(encrypted){const rows=await decryptRecords(encrypted);storage.removeItem(LEGACY);return rows}
 const raw=storage.getItem(LEGACY);if(!raw)return [];
 const rows=JSON.parse(raw);if(!Array.isArray(rows))throw Error('Historial anterior no válido.');
 // Verify the encrypted copy before removing the legacy copy.
 await saveEncryptedRecords(rows,storage);const restored=await decryptRecords(storage.getItem(STORE));if(JSON.stringify(restored)!==JSON.stringify(rows))throw Error('No se pudo verificar el historial cifrado.');
 storage.removeItem(LEGACY);return restored;
}
