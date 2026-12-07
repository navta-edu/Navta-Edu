const maxBytes=12*1024*1024;
const fail=message=>Object.assign(new Error(message),{statusCode:400});
function validateUrl(value){
  let url;try{url=new URL(value);}catch{throw fail('Choose a saved NAVTA question image.');}
  if(url.protocol!=='https:'||url.hostname!=='res.cloudinary.com'||url.username||url.password||url.port&&url.port!=='443')throw fail('Only saved HTTPS Cloudinary question images can be cropped. Upload the image to NAVTA first.');
  return url;
}
async function downloadImageBuffer(value){
  const url=validateUrl(value);
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw fail('The saved question image could not be downloaded.');
  if(Number(response.headers.get('content-length'))>maxBytes){await response.body?.cancel();throw fail('The image is too large to crop.');}
  const reader=response.body?.getReader();if(!reader)throw fail('The question image is unavailable.');
  const chunks=[];let size=0;
  try{while(true){const {done,value:chunk}=await reader.read();if(done)break;size+=chunk.length;if(size>maxBytes)throw fail('The image is too large to crop.');chunks.push(Buffer.from(chunk));}}
  catch(error){await reader.cancel();throw error;}finally{reader.releaseLock();}
  const buffer=Buffer.concat(chunks),png=buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),jpeg=buffer.subarray(0,3).equals(Buffer.from('ffd8ff','hex')),webp=buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP';
  if(!png&&!jpeg&&!webp)throw fail('The saved image must be PNG, JPG or WebP.');
  return buffer;
}
module.exports={validateUrl,downloadImageBuffer};
