(function(){
"use strict";
const KiB=1024, MiB=1024*KiB, jpegLimit=500*KiB;
function filename(file,ext){
 const stem=String(file.name||"").split(/[\\/]/).pop().replace(/\.[^.]*$/,"")
  .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>:"|?*]/g,"")
  .trim().slice(0,100-ext.length).replace(/[\ud800-\udbff]$/,"").replace(/^[. ]+|[. ]+$/g,"");
 return (stem||"管理費收據")+ext;
}
async function decode(file){
 if(typeof createImageBitmap==="function"){
  try{return await createImageBitmap(file,{imageOrientation:"from-image"})}
  catch(_){/* Some Safari versions only decode HEIC in an image element. */}
 }
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{
   img.onload=resolve;
   img.onerror=()=>reject(Error("無法讀取收據照片，請確認檔案完整。若裝置不支援 HEIC，請改用 JPG 或 PNG。"));
   img.src=url;
  });
  return img;
 }finally{URL.revokeObjectURL(url)}
}
async function compress(file){
 const canvas=document.createElement("canvas"),image=await decode(file);
 try{
  const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
  if(!w||!h)throw Error("收據照片沒有有效的影像尺寸。");
  const edge=Math.max(w,h);
  let scale=Math.min(1,2200/edge);
  for(let step=0;step<5;step++){
   canvas.width=Math.max(1,Math.round(w*scale));
   canvas.height=Math.max(1,Math.round(h*scale));
   const ctx=canvas.getContext("2d");
   if(!ctx)throw Error("裝置無法處理這張照片，請縮小後再試。");
   ctx.fillStyle="#fff";
   ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.imageSmoothingQuality="high";
   ctx.drawImage(image,0,0,canvas.width,canvas.height);
   let blob;
   for(const quality of (step===0?[.91,.81,.72]:[.82,.72])){
    blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
    if(!blob||blob.type!=="image/jpeg")throw Error("無法轉換收據照片，請改用其他照片或 PDF。");
    if(blob.size<=jpegLimit)return new Uint8Array(await blob.arrayBuffer());
   }
   scale*=Math.min(.9,.96*Math.sqrt(jpegLimit/blob.size));
  }
  throw Error("收據照片壓縮後仍過大，請裁切後再試。");
 }finally{
  image.close?.();
  if(image.tagName==="IMG")image.removeAttribute("src");
  canvas.width=canvas.height=0;
 }
}
async function prepare(file){
 if(!file?.size)throw Error("請選擇有內容的收據照片或 PDF。");
 const header=String.fromCharCode(...new Uint8Array(await file.slice(0,16).arrayBuffer()));
 if(file.type==="application/pdf"||/\.pdf$/i.test(file.name)||header.startsWith("%PDF-")){
  if(!header.startsWith("%PDF-"))throw Error("收據檔案不是有效的 PDF。");
  if(file.size>2*MiB)throw Error("收據 PDF 不可超過 2 MB。");
  return {name:filename(file,".pdf"),mime:"application/pdf",bytes:new Uint8Array(await file.arrayBuffer())};
 }
 // Check the file signature before invoking any browser image decoder.
 const photo=header.startsWith("\xff\xd8\xff")||header.startsWith("\x89PNG\r\n\x1a\n")||
  (header.startsWith("RIFF")&&header.slice(8,12)==="WEBP")||
  /^ftyp(heic|heix|heis|hevc|hevx|hevs|hevm|heif|mif1|msf1)/.test(header.slice(4));
 if(!photo)throw Error("收據僅支援 JPG、PNG、WebP、HEIC、HEIF 照片或 PDF。");
 if(file.size>20*MiB)throw Error("收據照片不可超過 20 MB。");
 return {name:filename(file,".jpg"),mime:"image/jpeg",bytes:await compress(file)};
}
window.FeeAttachment={prepare};
})();
