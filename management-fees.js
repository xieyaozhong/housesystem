(function(){
  "use strict";
  const el=id=>document.getElementById(id);
  const tbody=el("managementFeeRows"), dialog=el("feeDialog"), form=el("managementFeeForm");
  const paid=form.elements.paid_through, period=form.elements.period_months;
  const submit=form.querySelector('button[type="submit"]'), next=el("nextFeePeriod");
  const periods={1:"每月",2:"每 2 個月",3:"每 3 個月",12:"每年"};
  const canEdit=()=>HouseOpsForms.isEditor();
  let currentSession, initialRows, editing, saving=false, rows=new Map();
  let jumpToFees=location.hash==="#managementFees";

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
    cell(fee.property_label);
    cell("NT$ "+fee.amount.toLocaleString("zh-TW")).className="money";
    cell(periods[months],"繳費週期");
    cell(coverage(end,months),"最近已繳期間");
    cell(coverage(shift(end,months),months),"下期涵蓋月份");
    const action=cell("");
    action.className="fee-action";
    const button=document.createElement("button");
    button.type="button";
    button.className="secure-btn";
    button.textContent="編輯";
    button.setAttribute("aria-label","編輯"+fee.property_label+"管理費");
    button.dataset.editFee=fee.id;
    button.onclick=()=>openForm(fee);
    action.append(button);
  }
  async function readInitial(session){
    const data=await HouseTrusted.decryptVaultWithKey(window.HOUSE_MANAGEMENT_FEES_SECURE,session.key);
    if(data?.type!=="management-fees-v1"||!Array.isArray(data.rows))throw Error("管理費格式錯誤");
    return data.rows.map(HouseOpsLive.normalizeManagementFee);
  }
  function syncStatus(){
    const {mode}=HouseOpsLive.getStatus();
    el("feeStatus").textContent=mode==="online"?"":mode==="connecting"?
      "正在核對雲端管理費紀錄…":"尚未完成同步，畫面可能未包含最新異動。";
    if(dialog.open)submit.disabled=saving||!canEdit();
    // Cloud payables and editor controls above this section may change its position.
    if(jumpToFees&&mode==="online"&&rows.size){
      jumpToFees=false;
      if(location.hash==="#managementFees")el("managementFees").scrollIntoView();
    }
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
      tbody.replaceChildren();
      rows.forEach(addRow);
      el("feeCount").textContent=rows.size+" 筆";
      el("addManagementFee").disabled=false;
      syncStatus();
      if(jumpToFees&&location.hash==="#managementFees")el("managementFees").scrollIntoView();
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
    el("feePreview").textContent=valid?"最近已繳期間　"+coverage(end,months)+"　｜　下期　"+coverage(shift(end,months),months):"請選擇最近一期已繳的最後一個月。";
  }
  function openForm(fee){
    if(!canEdit()||saving)return;
    editing=fee;
    form.reset();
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
  }
  el("addManagementFee").onclick=()=>openForm(null);
  el("cancelFee").onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(saving)event.preventDefault()};
  form.oninput=preview;
  next.onclick=()=>{
    paid.value=shift(paid.value,Number(period.value));
    preview();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(saving||!canEdit())return;
    const data=Object.fromEntries(new FormData(form));
    if(editing){
      if(JSON.stringify(rows.get(editing.id))!==JSON.stringify(editing)){
        el("feeError").textContent="這筆管理費已有更新，請取消後重新編輯。";
        return;
      }
      data.id=editing.id;
    }
    const sameName=s=>s.trim().replace(/[陜陕]/g,"陝");
    if([...rows.values()].some(r=>r.id!==data.id&&sameName(r.property_label)===sameName(data.property_label))){
      el("feeError").textContent="已有同名物件，請編輯原紀錄或改用不同名稱。";
      return;
    }
    saving=true;
    submit.disabled=el("cancelFee").disabled=true;
    submit.textContent="同步中…";
    el("feeError").textContent="";
    try{
      await HouseOpsLive.saveManagementFee(data);
      dialog.close();
      el("feeFeedback").textContent=data.property_label.trim()+"管理費已加密同步。";
    }catch(error){
      el("feeError").textContent=error.message||"管理費儲存失敗，請再試一次。";
    }finally{
      saving=false;
      el("cancelFee").disabled=false;
      submit.disabled=!canEdit();
      submit.textContent="儲存並同步";
    }
  };
  window.addEventListener("house-ops-live-state",syncStatus);
  window.HouseManagementFees={render};
})();
