// Shrinks a clip on the coach's phone before upload: 720p H.264 MP4, which plays on iPhone and Android.
const LIMIT=40*1024*1024,OK=['video/mp4','video/webm','video/quicktime'];
export const MAX_SECONDS=60;
export async function shrink(file,onProgress){
 let secs=0;
 try{
  const M=await import('./vendor/mediabunny.min.mjs');
  const input=new M.Input({source:new M.BlobSource(file),formats:M.ALL_FORMATS});
  secs=await input.computeDuration();
  if(secs<=MAX_SECONDS+1){
   const t=await input.getPrimaryVideoTrack();
   const w=t.displayWidth,h=t.displayHeight,k=Math.min(1,1280/Math.max(w,h)),ev=n=>Math.max(2,Math.round(n*k/2)*2);
   const codec=await M.getFirstEncodableVideoCodec(['avc'],{width:ev(w),height:ev(h)});
   if(codec){
    const target=new M.BufferTarget,output=new M.Output({format:new M.Mp4OutputFormat({fastStart:'in-memory'}),target});
    const c=await M.Conversion.init({input,output,video:{width:ev(w),height:ev(h),fit:'fill',codec,bitrate:1500000,forceTranscode:true}});
    if(c.isValid){c.onProgress=onProgress;await c.execute();const b=new Blob([target.buffer],{type:'video/mp4'});if(b.size&&(b.size<file.size||file.type!='video/mp4'))return b}
   }
  }
 }catch(e){console.warn('Could not shrink video',e)}
 if(secs>MAX_SECONDS+1)throw Error(`Keep demos under ${MAX_SECONDS} seconds. This one is ${Math.round(secs)}.`);
 if(file.size>LIMIT)throw Error("This phone couldn't shrink that clip and it's too big to send. Try a shorter one.");
 const type=OK.includes(file.type)?file.type:/\.mov$/i.test(file.name)?'video/quicktime':'video/mp4';
 return new Blob([file],{type});
}
export async function shrinkPhoto(file){
 let bmp;try{bmp=await createImageBitmap(file,{imageOrientation:'from-image'})}catch{throw Error("That photo couldn't be opened. Try a JPEG or a screenshot of it.")}
 const k=Math.min(1,1280/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
 return new Promise((r,j)=>c.toBlob(b=>b?r(b):j(Error('Could not read that photo.')),'image/jpeg',.82));
}
