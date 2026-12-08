const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
// npm install can rewrite these build inputs on the hosting OS. Preserve their
// differences as diagnostics without classifying them as application-source edits.
const lockfiles=new Set(['package-lock.json','frontend/package-lock.json']);
function inspect(sourceHashes,root){
 const entries=Object.entries(sourceHashes||{}),base=path.resolve(root)+path.sep;
 const mismatches=entries.filter(([file,digest])=>{const full=path.resolve(root,file);return !full.startsWith(base)||!fs.existsSync(full)||crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')!==digest;}).map(([file])=>file);
 const sourceMismatches=mismatches.filter(file=>!lockfiles.has(file)),lockfileMismatches=mismatches.filter(file=>lockfiles.has(file));
 return {sourcesMatch:sourceMismatches.length===0,sourceMismatches,sourceFileCount:entries.filter(([file])=>!lockfiles.has(file)).length,lockfileMismatches,dependencyLockfilesMatch:lockfileMismatches.length===0};
}
module.exports={inspect};
