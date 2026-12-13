(function(){
  "use strict";
  const el=id=>document.getElementById(id);
  const tbody=el("managementFeeRows"), dialog=el("feeDialog"), form=el("managementFeeForm");
  const paid=form.elements.paid_through, period=form.elements.period_months;
  const submit=form.querySelector('button[type="submit"]'), next=el("nextFeePeriod");
  const periods={1:"每月",2:"每 2 個月",3:"每 3 個月",12:"每年"};
  const canEdit=()=>HouseOpsForms.isEditor();
  let currentSession, initialRows, editing, saving=false, rows=new Map();
  const search=el("feeSearch"),missing=el("missingFees");
  const picker=FeeReceipts.picker(dialog,syncStatus);
  const normalize=s=>s.trim().replace(/[陜陕]/g,"陝").toLowerCase();

  // Count calendar months, independent of local timezone and month-end day.
  function shift(ym,months){
    const [year,month]=ym.split("-").map(Number);
    const index=year*12+month-1+months;
    return Math.floor(index/12)+"-"+String(index%12+1).padStart(2,"0");
  }
  function coverage(end,length){
    const [y,m]=end.split("-").map(Number);
    const [a,b]=shift(end,1-length).split("-").map(Number);
    if(length===12&&m===12)return y+" 年度";
    if(length===1)return y+" 年 "+m+" 月";
    if(a===y)return y+" 年 "+b+"–"+m+" 月";
    return a+" 年 "+b+" 月至 "+y+" 年 "+m+" 月";
  }
  function addRow(fee){
    const tr=tbody.insertRow(), months=fee.period_months, end=fee.paid_through;
    function cell(text,label){
      const td=tr.insertCell();
      td.textContent=text;
      if(label)td.dataset.label=label;
      return td;
    }
    const property=cell(fee.property_label);
    property.prepend(HouseUI.icon("rooms"));
    cell("NT$ "+fee.amount.toLocaleString("zh-TW")).className="money";
    cell(periods[months],"繳費週期");
    cell(coverage(end,months),"最近已繳期間");
    cell(coverage(shift(end,months),months),"下期涵蓋月份");
    const receipts=cell(""), count=FeeReceipts.current(fee).length, any=FeeReceipts.list(fee).length>0;
    receipts.className="fee-files";
    const view=document.createElement("button");
    view.type="button";
    view.dataset.feeReceipts=fee.id;
    view.className=count?"has-file":"";
    view.textContent=count?"收據 "+count+" 張":any?"收據紀錄":"上傳收據";
    view.setAttribute("aria-label",fee.property_label+" "+view.textContent);
    view.prepend(HouseUI.icon(count||any?"receipt":"upload"));
    view.onclick=()=>FeeReceipts.open(fee);
    if(!any){
      view.classList.add("editor-only");
      const empty=document.createElement("span");
      empty.className="fee-readonly";
      empty.textContent="尚未上傳";
      receipts.append(empty);
    }else if(!count){
      const note=document.createElement("small");
      note.textContent="本期未附";
      receipts.append(note);
    }
    receipts.append(view);
    const action=cell("");
    action.className="fee-action";
    const button=document.createElement("button");
    button.type="button";
    button.className="secure-btn";
    button.textContent="編輯";
    button.prepend(HouseUI.icon("edit"));
    button.setAttribute("aria-label","編輯"+fee.property_label+"管理費");
    button.dataset.editFee=fee.id;
    button.onclick=()=>openForm(fee);
    action.append(button);
  }
  function paintRows(){
    const term=normalize(search.value), onlyMissing=missing.getAttribute("aria-pressed")==="true";
    let attached=0;
    tbody.replaceChildren();
    for(const fee of rows.values()){
      const hasFile=FeeReceipts.current(fee).length>0;
      if(hasFile)attached++;
      if((!onlyMissing||!hasFile)&&normalize(fee.property_label).includes(term))addRow(fee);
    }
    el("feeCount").textContent=rows.size+" 筆";
    el("receiptSummary").textContent="最近一期已有 "+attached+" / "+rows.size+" 筆附上收據";
    missing.textContent="未附收據 "+(rows.size-attached);
    el("noFees").hidden=tbody.rows.length>0;
    tbody.closest(".tbl").hidden=!tbody.rows.length;
  }
  search.oninput=paintRows;
  missing.onclick=()=>{
    missing.setAttribute("aria-pressed",String(missing.getAttribute("aria-pressed")!=="true"));
    paintRows();
  };
  async function readInitial(session){
    const data=await HouseTrusted.decryptVaultWithKey(window.HOUSE_MANAGEMENT_FEES_SECURE,session.key);
    if(data?.type!=="management-fees-v1"||!Array.isArray(data.rows))throw Error("管理費格式錯誤");
    return data.rows.map(HouseOpsLive.normalizeManagementFee);
  }
  function syncStatus(){
    const {mode,role}=HouseOpsLive.getStatus();
    el("feeLoginHint").hidden=mode!=="online"||role==="editor"||document.body.classList.contains("supervisor-view");
    el("feeStatus").textContent=mode==="online"?"":mode==="connecting"?
      "正在核對雲端管理費紀錄…":"尚未完成同步，畫面可能未包含最新異動。";
    if(dialog.open)submit.disabled=saving||picker.busy||picker.invalid||!canEdit();
  }
  async function render(session){
    if(currentSession!==session){
      currentSession=session;
      initialRows=session.key?readInitial(session):Promise.resolve([]);
      if(dialog.open)dialog.close();
      el("feeFeedback").textContent="";
    }
    try{
      const seed=await initialRows;
      if(session!==currentSession)return;
      // Merge by stable ID, so a renamed property keeps its row and initial order.
      rows=new Map(seed.map(fee=>[fee.id,fee]));
      for(const fee of session.ops.management_fees||[])rows.set(fee.id,fee);
      FeeReceipts.sync(session,rows,coverage);
      paintRows();
      el("addManagementFee").disabled=false;
      syncStatus();
    }catch{
      tbody.replaceChildren();
      el("feeCount").textContent="";
      el("addManagementFee").disabled=true;
      el("feeFeedback").textContent="無法讀取管理費資料，請重新整理並解鎖。";
    }
  }
  function preview(){
    const end=paid.value, months=Number(period.value);
    const valid=/^20\d\d-(0[1-9]|1[0-2])$/.test(end);
    next.disabled=!valid||shift(end,months)>"2099-12";
    el("feePreview").textContent=valid?"已繳　"+coverage(end,months)+"\n下期　"+coverage(shift(end,months),months):"請選擇已繳的最後一個月。";
  }
  function openForm(fee){
    if(!canEdit()||saving)return;
    editing=fee;
    form.reset();
    picker.reset();
    el("feeFormTitle").textContent=fee?"編輯管理費":"新增管理費";
    el("feeError").textContent="";
    el("feeFeedback").textContent="";
    if(fee){
      for(const name of ["property_label","amount","period_months","paid_through"])
        form.elements.namedItem(name).value=fee[name];
    }
    submit.disabled=false;
    preview();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  el("addManagementFee").onclick=()=>openForm(null);
  el("cancelFee").onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(saving)event.preventDefault()};
  dialog.onclose=picker.reset;
  form.oninput=preview;
  next.onclick=()=>{
    paid.value=shift(paid.value,Number(period.value));
    preview();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(saving||picker.busy||picker.invalid||!canEdit())return;
    const data=Object.fromEntries(new FormData(form));
    if(editing){
      if(JSON.stringify(rows.get(editing.id))!==JSON.stringify(editing)){
        el("feeError").textContent="這筆管理費已有更新，請取消後重新編輯。";
        return;
      }
      data.id=editing.id;
    }
    if([...rows.values()].some(r=>r.id!==data.id&&normalize(r.property_label)===normalize(data.property_label))){
      el("feeError").textContent="已有同名物件，請編輯原紀錄或改用不同名稱。";
      return;
    }
    saving=true;
    picker.disable(true);
    form.querySelector(".sheet-body").inert=true;
    submit.disabled=el("cancelFee").disabled=true;
    submit.textContent="同步中…";
    el("feeError").textContent="";
    try{
      await HouseOpsLive.saveManagementFee(data,picker.attachment);
      const attached=!!picker.attachment;
      dialog.close();
      el("feeFeedback").textContent=data.property_label.trim()+(attached?"管理費與收據":"管理費")+"已加密同步。";
    }catch(error){
      el("feeError").textContent=error.message||"管理費儲存失敗，請再試一次。";
    }finally{
      saving=false;
      picker.disable(false);
      form.querySelector(".sheet-body").inert=false;
      el("cancelFee").disabled=false;
      submit.disabled=!canEdit();
      submit.textContent="儲存並同步";
    }
  };
  window.addEventListener("house-ops-live-state",syncStatus);
  window.HouseManagementFees={render};
})();
