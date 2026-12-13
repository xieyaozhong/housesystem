(function(){
  "use strict";
  const el=id=>document.getElementById(id);
  const canEdit=()=>HouseOpsForms.isEditor();
  const {icon}=HouseUI;
  const dialog=el("receiptDialog"), history=el("receiptHistory"), viewer=el("receiptViewer");
  const upload=el("uploadFeeReceipt"), feedback=el("receiptFeedback"), close=el("closeReceipts");
  const money=n=>"NT$ "+n.toLocaleString("zh-TW");
  let session, selected, currentRows, coverage, sending=false, readToken=0;
  function textNode(tag,value){
    const node=document.createElement(tag);
    node.textContent=value;
    return node;
  }
  function resetMedia(node){
    if(node.dataset.url)URL.revokeObjectURL(node.dataset.url);
    delete node.dataset.url;
    node.replaceChildren();
  }
  function showMedia(node,file,download){
    resetMedia(node);
    const url=URL.createObjectURL(new Blob([file.bytes],{type:file.mime}));
    node.dataset.url=url;
    const image=file.mime==="image/jpeg";
    const link=textNode("a",image?"放大檢視":"開啟 PDF");
    link.target="_blank";
    link.rel="noopener noreferrer";
    link.href=url;
    if(image){
      const img=new Image();
      img.dataset.receiptImage="";
      img.alt="收據預覽";
      img.src=url;
      node.append(img);
    }
    const actions=document.createElement("div");
    actions.className="media-actions";
    actions.append(link);
    if(download){
      const save=textNode("a","下載收據");
      save.href=url;
      save.download=file.name;
      actions.append(save);
    }
    node.append(actions);
  }

  // Both entry points share the same file validation, cancellable preview and cleanup.
  function picker(host,onChange){
    const root=host.querySelector("[data-pick]");
    root.append(el("receiptPicker").content.cloneNode(true));
    const buttons=root.querySelectorAll(".pick-options button");
    const inputs=root.querySelectorAll("input[type=file]");
    const picked=root.querySelector(".picked-file"), preview=root.querySelector("[data-preview]");
    const message=root.querySelector("[data-message]"), remove=root.querySelector("[data-remove]");
    const clearError=root.querySelector("[data-clear-error]");
    let file=null,busy=false,token=0;
    function reset(){
      token++;
      file=null;
      busy=false;
      clearError.hidden=true;
      picked.hidden=true;
      resetMedia(preview);
      inputs.forEach(input=>input.value="");
      message.textContent="";
      root.querySelector("[data-name]").textContent="";
    }
    function disable(disabled){
      for(const control of [...buttons,...inputs,remove,clearError])control.disabled=disabled;
    }
    async function select(input){
      const chosen=input.files?.[0];
      if(!chosen||!canEdit())return;
      reset();
      const mine=token;
      busy=true;
      message.classList.remove("error");
      message.textContent="正在處理收據…";
      onChange();
      try{
        const result=await FeeAttachment.prepare(chosen);
        if(mine!==token)return;
        file=result;
        root.querySelector("[data-name]").textContent=file.name+" · "+Math.ceil(file.bytes.length/1024)+" KB";
        showMedia(preview,file,false);
        picked.hidden=false;
        message.textContent="";
      }catch(error){
        if(mine!==token)return;
        clearError.hidden=false;
        message.classList.add("error");
        message.textContent=error.message||"無法讀取檔案，請重新選擇。";
      }finally{
        if(mine===token){busy=false;onChange()}
      }
    }
    inputs.forEach((input,i)=>{
      buttons[i].prepend(icon(i===0?"camera":"file"));
      buttons[i].onclick=()=>{if(canEdit())input.click()};
      input.onchange=()=>select(input);
    });
    clearError.onclick=remove.onclick=()=>{reset();onChange()};
    return {reset,disable,get attachment(){return file},get busy(){return busy},get invalid(){return !clearError.hidden}};
  }
  const files=picker(dialog,()=>{feedback.textContent="";access()});
  function access(){
    const allowed=canEdit()&&!sending;
    upload.disabled=!allowed||files.busy||!files.attachment;
    upload.textContent=sending?"正在加密上傳…":"上傳收據";
    close.disabled=sending;
    files.disable(!allowed);
  }
  function list(fee){
    return (session?.ops.management_fee_receipts||[]).filter(r=>r.fee_id===fee.id)
      .sort((a,b)=>b.paid_through.localeCompare(a.paid_through)||b.created_at.localeCompare(a.created_at));
  }
  function current(fee){
    return list(fee).filter(r=>r.paid_through===fee.paid_through&&r.period_months===fee.period_months);
  }
  function clearView(){
    readToken++;
    resetMedia(viewer);
    viewer.hidden=true;
  }
  async function view(receipt){
    clearView();
    const token=readToken;
    viewer.hidden=false;
    viewer.textContent="正在解密收據…";
    viewer.scrollIntoView({block:"nearest"});
    try{
      const bytes=await HouseOpsLive.readManagementFeeReceipt(receipt.id);
      if(token!==readToken||!dialog.open)return;
      showMedia(viewer,{...receipt,bytes},true);
      const name=textNode("strong",coverage(receipt.paid_through,receipt.period_months)+" · "+money(receipt.amount));
      const hide=textNode("button","收合");
      hide.type="button";
      hide.onclick=clearView;
      const head=document.createElement("div");
      head.className="media-title";
      head.append(name,hide);
      viewer.prepend(head);
      viewer.scrollIntoView({block:"nearest"});
    }catch{
      if(token===readToken)viewer.textContent="無法讀取完整收據，請檢查連線後再試。";
    }
  }
  function paintHistory(){
    const receipts=list(selected);
    history.replaceChildren();
    el("receiptTotal").textContent=receipts.length+" 張";
    if(!receipts.length)history.append(textNode("p","尚未上傳收據"));
    for(const receipt of receipts){
      const button=document.createElement("button");
      button.type="button";
      button.dataset.viewReceipt=receipt.id;
      const info=document.createElement("span");
      const date=new Date(receipt.created_at).toLocaleDateString("zh-TW",{timeZone:"Asia/Taipei"});
      info.append(textNode("b",coverage(receipt.paid_through,receipt.period_months)+" · "+money(receipt.amount)),
        textNode("small",date+" 上傳　"+receipt.name));
      button.append(icon(receipt.mime==="image/jpeg"?"receipt":"file"),info,icon("arrow"));
      button.onclick=()=>view(receipt);
      history.append(button);
    }
  }
  function open(fee){
    if(!canEdit()&&!list(fee).length)return;
    selected=fee;
    feedback.textContent="";
    el("receiptTitle").textContent=fee.property_label+" · 管理費收據";
    el("receiptPeriod").replaceChildren(textNode("span",coverage(fee.paid_through,fee.period_months)),
      textNode("strong",money(fee.amount)));
    files.reset();
    clearView();
    paintHistory();
    access();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  upload.onclick=async()=>{
    if(upload.disabled||sending||!files.attachment||!canEdit())return;
    if(JSON.stringify(currentRows.get(selected.id))!==JSON.stringify(selected)){
      feedback.textContent="管理費已更新，請關閉後重新確認繳費期間。";
      return;
    }
    clearView();
    sending=true;
    access();
    feedback.classList.remove("error");
    feedback.textContent="";
    try{
      await HouseOpsLive.saveManagementFeeReceipt(selected,files.attachment);
      files.reset();
      paintHistory();
      feedback.textContent="收據已加密上傳。";
    }catch(error){
      feedback.classList.add("error");
      feedback.textContent=error.code?"上傳未完成，請確認連線及管理員權限後重試。":error.message||"上傳失敗，請再試一次。";
    }finally{
      sending=false;
      access();
    }
  };
  close.onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(sending)event.preventDefault()};
  dialog.onclose=()=>{
    files.reset();
    clearView();
    feedback.textContent="";
    feedback.classList.remove("error");
    history.replaceChildren();
    selected=null;
  };
  window.addEventListener("house-ops-live-state",access);
  function sync(next,rows,format){
    if(next!==session&&dialog.open)dialog.close();
    session=next;
    currentRows=rows;
    coverage=format;
    if(dialog.open){access();paintHistory()}
  }
  window.FeeReceipts={picker,sync,list,current,open};
})();
