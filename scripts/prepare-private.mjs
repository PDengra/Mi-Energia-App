import {cp,mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
// Output outside docs; never publish this directory on public Pages.
const dest=resolve('dist-private');
await rm(dest,{recursive:true,force:true});await mkdir(dest,{recursive:true});
await cp('docs',dest,{recursive:true});await cp('private-client',dest,{recursive:true});
await rm(resolve(dest,'app.js'),{force:true});
console.log('Plantilla privada generada en dist-private/. Requiere el servidor autenticado descrito en backend/README.md.');
