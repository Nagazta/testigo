import {cp,mkdir,copyFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
// Static output is intentionally separate from the QA app's dist/ directory.
const output=resolve('website-dist');
await rm(output,{recursive:true,force:true});
await mkdir(output,{recursive:true});
await cp('website',output,{recursive:true,filter:src=>!src.endsWith('README.md')});
await copyFile('public/brand/testigo-mark.png',output+'/assets/testigo-mark.png');
console.log('Static Testigo homepage built: '+output);
