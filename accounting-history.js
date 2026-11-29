(function(){
  "use strict";
  const $=id=>document.getElementById(id);
  const H=window.HouseAccounting;
  const E=value=>String(value??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[m]));
  const M=value=>"$"+Math.round(Number(value)||0).toLocaleString("zh-TW");
  const kindName={vendor:"廠商款",refund:"退租退款",fund:"零用金入帳",advance:"代墊",advance_repaid:"代墊歸還",petty_expense:"零用金支出"};
  const pettyKinds=new Set(["fund","advance","advance_repaid","petty_expense"]);
  let session=null,entries=[],lastFiltered=[],editPaymentId=null;
  function refundDescription(r,s){
    const description=String(r.description||r.note||"");
    if(r.kind!=="refund")return description;
    if(r.calculation_text)return r.calculation_text;
    if(description.includes("押金")&&!description.includes("費用與扣款"))return description;
    const records=s.ops.checkouts||[];
    const record=records.find(x=>x.id===String(r.id).replace(/^refund-/,"checkout-"))||
      records.find(x=>x.room===r.property_label&&x.checkout_date===r.settlement_date);
    return window.HouseOpsLive?.refundFormulaFromRecord?.(record)||description;
  }
  function normalize(s){
    const finance=new Map((s.finance.accounts||[]).map(x=>[x.id,x]));
    const payable=H.completedPayables(s.ops.weekly_accounts).map(r=>{
      const bank=finance.get(r.id)||{},cycle=H.period(r);
      const bankLast4=bank.bank_account_last4||String(bank.bank_account||"").slice(-4);
      return {
        id:r.id,kind:r.kind||"",party:r.party||"",property:r.property_label||"",
        description:refundDescription(r,s),amount:Number(r.amount)||0,
        originalDate:r.settlement_date||r.date||r.due_date||"",dueDate:r.due_date||"",
        cycle,status:r.status==="paid"?"paid":"pending",
        paidDate:r.paid_date||r.paid_at||"",bankCode:bank.bank_code||r.bank_code||"",
        bankName:bank.bank_name||"",bankLast4,receipt:r.receipt_url||"",isPetty:false
      };
    });
    const petty=(window.HOUSE_PETTY_CASH_DATA?.entries||[]).filter(x=>x&&x.status!=="void").map(r=>{
      const sign=r.kind==="fund"||r.kind==="advance_repaid"?1:-1;
      return{
        id:r.id,kind:r.kind,party:r.manager||"",property:"",
        description:r.item||"",amount:sign*(Number(r.amount)||0),
        originalDate:r.date||"",dueDate:"",cycle:H.pettyPeriod(r),
        status:"paid",paidDate:r.date||"",bankCode:"",bankName:"",bankLast4:"",
        receipt:r.receipt_url||"",isPetty:true
      };
    });
    return [...payable,...petty].sort((a,b)=>String(b.cycle).localeCompare(String(a.cycle))||
      String(b.originalDate).localeCompare(String(a.originalDate))||String(a.id).localeCompare(String(b.id)));
  }
  function buildCycleOptions(){
    const chosen=$("cycle").value,cycles=[...new Set(entries.map(r=>r.cycle).filter(Boolean))].sort().reverse();
    $("cycle").innerHTML='<option value="">全部歷史週期</option>'+
      cycles.map(c=>'<option value="'+E(c)+'">'+E(H.label(c))+'</option>').join("")+
      (entries.some(r=>!r.cycle)?'<option value="unscheduled">未排定日期</option>':"");
    if([...cycles,"unscheduled"].includes(chosen))$("cycle").value=chosen;
  }
  function filtered(){
    const current=H.current(),includeCurrent=$("includeCurrent").checked;
    const cycle=$("cycle").value,start=$("startDate").value,end=$("endDate").value;
    const kind=$("kind").value,status=$("status").value,word=$("keyword").value.trim().toLowerCase();
    return entries.filter(r=>{
      if(!includeCurrent&&r.cycle===current)return false;
      if(cycle&&r.cycle!==(cycle==="unscheduled"?"":cycle))return false;
      if(start&&(!r.cycle||r.cycle<start))return false;
      if(end&&(!r.cycle||r.cycle>end))return false;
      if(kind&&r.kind!==kind)return false;
      if(status&&r.status!==status)return false;
      if(word&&!([r.party,r.property,r.description,r.id,r.bankName,r.bankCode].join(" ").toLowerCase().includes(word)))return false;
      return true;
    });
  }
  function receiptLink(url){
    if(!/^https:\/\/drive\.google\.com\//.test(url||""))return "—";
    return '<a class="history-receipt" href="'+E(url)+'" target="_blank" rel="noopener noreferrer">查看收據</a>';
  }
  function fullInfo(r){
    const type=r.kind==="vendor"?"廠商":kindName[r.kind]||r.kind||"—";
    const status=r.isPetty?"已記帳":r.kind==="refund"?"已退款":"已付款";
    const lines=["類型："+type,(r.isPetty?"代管人：":"收款人：")+(r.party||"—")];
    if(!r.isPetty)lines.push("物件："+(r.property||"—"));
    lines.push("項目："+(r.description||"—"),"金額："+(r.amount<0?"−":"")+M(Math.abs(r.amount)));
    if(!r.isPetty){
      const bank=(session?.finance?.accounts||[]).find(x=>x.id===r.id)||{};
      const code=r.bankCode||"—",name=r.bankName||(code==="006"?"合作金庫":"");
      lines.push("銀行："+code+(name?"（"+name+"）":""));
      // Only copy account details still present in the unlocked record.
      // Never recreate removed account numbers from unrelated transactions.
      const account=String(bank.bank_account||"").trim();
      lines.push("銀行帳號："+(account|| (r.bankLast4?"末四碼 "+r.bankLast4:"—")));
      if(r.dueDate)lines.push((r.kind==="refund"?"退款期限：":"付款期限：")+r.dueDate);
    }
    lines.push((r.isPetty?"記帳日期：":"原結算日：")+(r.originalDate||"—"),"付款狀態："+status);
    if(!r.isPetty)lines.push((r.kind==="refund"?"實際退款日：":"實際付款日：")+(r.paidDate||"未記錄"));
    if(/^https:\/\//i.test(r.receipt||""))lines.push("收據："+r.receipt);
    return lines.join("\n");
  }
  async function copyText(value){
    if(navigator.clipboard&&window.isSecureContext){
      try{await navigator.clipboard.writeText(value);return true}catch(_){}
    }
    const ta=document.createElement("textarea");
    ta.value=value;ta.setAttribute("readonly","");ta.style.position="fixed";ta.style.opacity="0";
    document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,ta.value.length);
    let ok=false;try{ok=document.execCommand("copy")}catch(_){}finally{ta.remove()}
    return ok;
  }
  function paint(){
    if(!session)return;
    lastFiltered=filtered();
    const payables=lastFiltered.filter(r=>!r.isPetty);
    const petty=lastFiltered.filter(r=>r.isPetty);
    $("nRows").textContent=lastFiltered.length.toLocaleString("zh-TW");
    $("nAmount").textContent=M(payables.reduce((sum,r)=>sum+r.amount,0));
    $("nUnpaid").textContent=payables.length.toLocaleString("zh-TW");
    $("nPetty").textContent=M(petty.reduce((sum,r)=>sum+r.amount,0));
    $("filterInfo").textContent="顯示 "+lastFiltered.length+" 筆｜本週二 "+H.current()+
      "｜本頁只保留已付款／已退款與零用金紀錄；尚未付款請到每週帳務";
    $("historyTb").innerHTML=lastFiltered.map(r=>{
      const status=r.isPetty?"已記帳":r.status==="paid"?"已付款":"未付款";
      const bank=r.bankCode?[r.bankCode,r.bankName].filter(Boolean).join(" ")+" "+
        (r.bankLast4?"末四碼 "+r.bankLast4:""):"—";
      const original=r.originalDate+(r.dueDate&&r.dueDate!==r.originalDate?"（應付 "+r.dueDate+"）":"");
      return '<tr><td>'+E(r.cycle||"未排定")+'</td><td>'+E(original||"—")+'</td>'+
        '<td>'+E(kindName[r.kind]||r.kind||"—")+'</td><td>'+E(r.party||"—")+'</td>'+
        '<td>'+E(r.property||"—")+'</td><td>'+E(r.description||"—")+'</td>'+
        '<td class="money">'+E((r.amount<0?"−":"")+M(Math.abs(r.amount)))+'</td>'+
        '<td><span class="record-status '+(r.status==="paid"?"paid":"pending")+'">'+status+'</span></td>'+
        '<td>'+E(r.paidDate||"—")+'</td><td>'+E(bank)+'</td><td>'+receiptLink(r.receipt)+'</td>'+
        '<td><div class="history-row-actions"><button type="button" class="history-copy-btn" data-copy-id="'+E(r.id)+'">複製完整資訊</button>'+
        (r.isPetty?'':'<button type="button" class="history-edit-btn" data-payment-id="'+E(r.id)+'">編輯</button>')+'</div></td></tr>';
    }).join("")||'<tr><td colspan="12" class="history-empty">查無符合條件的帳務，請調整查詢條件</td></tr>';
  }
  function exportCsv(){
    if(!session)return;
    const header=["週二結算日","原始日期","退款期限","類型","收款人／代管人","物件","項目","金額","付款狀態","完成日期","銀行代號","銀行名稱","帳號末四碼","收據","紀錄ID"];
    const data=lastFiltered.map(r=>[r.cycle,r.originalDate,r.dueDate,kindName[r.kind]||r.kind,
      r.party,r.property,r.description,r.amount,r.status==="paid"?(r.isPetty?"已記帳":"已付款"):"未付款",
      r.paidDate,r.bankCode,r.bankName,r.bankLast4,r.receipt,r.id]);
    const safeCell=v=>{
      let s=String(v??"");
      if(/^[=+@\-\t\r]/.test(s)&&isNaN(Number(s)))s="'"+s;
      return '"'+s.replace(/"/g,'""')+'"';
    };
    const csv="\uFEFF"+[header,...data].map(row=>row.map(safeCell).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download="家總管_歷史帳務_"+H.todayTaiwan()+".csv";
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function render(s){
    session=s;entries=normalize(s);
    $("lock").style.display="none";
    $("updated").textContent="● 更新 "+new Date(s.ops.updated_at).toLocaleString("zh-TW");
    buildCycleOptions();paint();
  }
  async function unlock(){
    try{await render(await HouseSecureApp.unlock($("pw").value));$("pw").value="";}
    catch(e){$("err").textContent=e?.message||"無法解鎖"}
  }
  for(const id of ["includeCurrent","cycle","startDate","endDate","kind","status","keyword"])
    $(id).addEventListener(id==="keyword"?"input":"change",paint);
  $("clearFilters").onclick=()=>{
    for(const id of ["cycle","startDate","endDate","kind","status","keyword"])$(id).value="";
    $("includeCurrent").checked=true;paint();
  };
  $("exportCsv").onclick=exportCsv;
  $("unlock").onclick=unlock;
  $("pw").onkeydown=e=>{if(e.key==="Enter")unlock()};
  $("forget").onclick=async()=>{await HouseSecureApp.forget();location.reload()};
  (async()=>{try{const s=await HouseSecureApp.auto();if(s)await render(s)}catch(e){console.warn("History auto unlock",e)}})();
  function cloudStatus(d=window.HouseOpsLive?.getStatus()||{}){
    const el=$("paymentCloudStatus");if(el)el.textContent=d.message||"尚未啟用雲端同步";
    if(d.user)$("historyCloudEmail").value=d.user;
    if(d.mode==="online"&&d.remembered)feedback("historyCloudFeedback","此裝置已恢復 Firebase 登入，可使用最新同步資料。");
    const editor=d.mode==="online"&&d.role==="editor";
    document.body.classList.toggle("can-edit",editor);
    $("paymentEditSave").disabled=!editor;
    if(!editor){$("paymentEditPanel").hidden=true;editPaymentId=null;}
  }
  const feedback=(id,text,error=false)=>{
    const el=$(id);if(!el)return;el.textContent=text;el.classList.toggle("error",error);
  };
  $("historyTb").addEventListener("click",async e=>{
    const copy=e.target.closest("button[data-copy-id]");
    if(copy){
      const row=lastFiltered.find(x=>x.id===copy.dataset.copyId);
      if(!session||!row)return;
      copy.disabled=true;
      let ok=false;
      try{ok=await copyText(fullInfo(row))}catch(_){}
      copy.textContent=ok?"已複製":"複製失敗";
      feedback("historyCopyFeedback",ok?"已複製完整帳務資訊。":"複製失敗，請確認瀏覽器剪貼簿權限。",!ok);
      setTimeout(()=>{copy.textContent="複製完整資訊";copy.disabled=false},1400);
      return;
    }
    const btn=e.target.closest("button[data-payment-id]");if(!btn)return;
    const row=entries.find(x=>x.id===btn.dataset.paymentId&&!x.isPetty);
    if(!row)return;
    editPaymentId=row.id;
    $("paymentEditPanel").hidden=false;
    $("paymentEditLabel").textContent=(row.property||"")+"｜"+(row.description||row.party||"")+"｜"+M(row.amount);
    $("paymentEditStatus").value=row.status;
    $("paymentEditDate").value=/^\\d{4}-\\d{2}-\\d{2}$/.test(row.paidDate)?row.paidDate:"";
    feedback("paymentEditFeedback","");
    $("paymentEditPanel").scrollIntoView({behavior:"smooth",block:"start"});
  });
  $("paymentEditCancel").onclick=()=>{$("paymentEditPanel").hidden=true;editPaymentId=null};
  $("paymentEditForm").onsubmit=async e=>{
    e.preventDefault();
    if(!editPaymentId||!session)return;
    $("paymentEditSave").disabled=true;feedback("paymentEditFeedback","儲存中，正在等待 Firebase 確認…");
    try{
      await HouseOpsLive.savePayment({id:editPaymentId,status:$("paymentEditStatus").value,paid_date:$("paymentEditDate").value});
      feedback("paymentEditFeedback","已同步到雲端，其他裝置會自動更新。");
    }catch(err){feedback("paymentEditFeedback",err?.message||"儲存失敗",true)}
    finally{cloudStatus()}
  };
  $("historyCloudLogin").onsubmit=async e=>{
    e.preventDefault();feedback("historyCloudFeedback","正在登入…");
    try{
      await HouseOpsLive.login($("historyCloudEmail").value,$("historyCloudPassword").value,{remember:$("historyCloudRemember").checked});
      $("historyCloudPassword").value="";
      feedback("historyCloudFeedback",HouseOpsLive.rememberOnThisDevice()?"已驗證並記住此裝置，下次將自動恢復登入。":"已驗證，本次工作階段有效；私密瀏覽可能無法保留自動登入。");
    }catch(err){feedback("historyCloudFeedback",err?.message||"登入失敗",true)}
  };
  window.addEventListener("house-ops-live-state",e=>cloudStatus(e.detail));
  window.addEventListener("house-ops-live-change",e=>{if(session===e.detail?.session)render(session)});
  $("historyCloudRemember").checked=HouseOpsLive.rememberOnThisDevice();
  cloudStatus();
  window.HouseHistoryDebug={normalize,filtered,paint};
})();
