const {inflateRawSync,crc32}=require('node:zlib');
const fail=message=>Object.assign(new Error(message),{statusCode:400});
// Validate actual expansion before Mammoth/JSZip reads an untrusted DOCX archive.
function validateWordArchive(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<22)throw fail('Choose a readable Word (.docx) document.');
 let end=buffer.length-22;
 const first=Math.max(0,end-65535);
 while(end>=first&&(buffer.readUInt32LE(end)!==0x06054b50||end+22+buffer.readUInt16LE(end+20)!==buffer.length))end--;
 if(end<first)throw fail('This file is not a readable DOCX document.');
 const count=buffer.readUInt16LE(end+10),directorySize=buffer.readUInt32LE(end+12),directory=buffer.readUInt32LE(end+16);
 if(!count||count>5000||buffer.readUInt16LE(end+4)||buffer.readUInt16LE(end+6)||buffer.readUInt16LE(end+8)!==count||directory+directorySize!==end)throw fail('This DOCX archive is unsupported or too complex.');
 let offset=directory,expanded=0;const names=new Set();
 for(let i=0;i<count;i++){
  if(offset+46>end||buffer.readUInt32LE(offset)!==0x02014b50)throw fail('This DOCX archive is damaged.');
  const flags=buffer.readUInt16LE(offset+8),method=buffer.readUInt16LE(offset+10),checksum=buffer.readUInt32LE(offset+16),compressed=buffer.readUInt32LE(offset+20),size=buffer.readUInt32LE(offset+24),nameLength=buffer.readUInt16LE(offset+28),next=offset+46+nameLength+buffer.readUInt16LE(offset+30)+buffer.readUInt16LE(offset+32),local=buffer.readUInt32LE(offset+42);
  if(next>end||flags&1||![0,8].includes(method)||size>64*1024*1024||(expanded+=size)>400*1024*1024||local+30>directory||buffer.readUInt32LE(local)!==0x04034b50)throw fail('This DOCX exceeds safe processing limits or uses unsupported archive features.');
  const name=buffer.subarray(offset+46,offset+46+nameLength).toString('utf8');
  if(names.has(name)||/^(?:[\\/]|[A-Za-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(name)||/\0/.test(name))throw fail('This DOCX contains invalid archive entries.');
  names.add(name);
  const start=local+30+buffer.readUInt16LE(local+26)+buffer.readUInt16LE(local+28);
  if(start+compressed>directory||buffer.readUInt16LE(local+8)!==method||buffer.subarray(local+30,local+30+buffer.readUInt16LE(local+26)).toString('utf8')!==name)throw fail('This DOCX archive is damaged.');
  let content;try{content=method===8?inflateRawSync(buffer.subarray(start,start+compressed),{maxOutputLength:Math.max(1,size)}):buffer.subarray(start,start+compressed);}catch{throw fail('This DOCX expands beyond its declared size.');}
  if(content.length!==size||crc32(content)!==checksum)throw fail('This DOCX archive has invalid sizes or checksums.');
  if(/\.(?:xml|rels)$/i.test(name)&&/<!DOCTYPE|<!ENTITY/i.test(content.toString('utf8')))throw fail('This DOCX contains unsupported XML declarations.');
  offset=next;
 }
 if(offset!==end||!names.has('[Content_Types].xml')||!names.has('word/document.xml'))throw fail('This file is not a standard Word (.docx) document.');
}
module.exports={validateWordArchive};
