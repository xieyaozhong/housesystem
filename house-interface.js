(function(){
  "use strict";
  const paths={
    house:"M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z",
    rooms:"M4 21V5l11-2v18M15 7h5v14M2 21h20M8 9h3M8 13h3M8 17h3",
    out:"M11 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6m5-13 5 5-5 5M8 12h13",
    wallet:"M4 6h14V3L4 6a2 2 0 0 0-1 2v10a2 2 0 0 0 2 2h15V6m0 5h-5a2 2 0 0 0 0 5h5m-4-2.5h.1",
    history:"M3 5v5h5m-5 0a9 9 0 1 1 1.5 7M12 7v5l3.5 2",
    lock:"M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 5v2",
    receipt:"M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6m-6 4h6m-6 4h3",
    upload:"M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
    camera:"M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11H2V8a1 1 0 0 1 1-1Zm13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
    file:"M6 3h8l5 5v13H5V3Zm8 0v6h5m-10 4h6m-6 4h3",
    edit:"m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1Zm10-10 4 4M13 21h8",
    plus:"M5 12h14M12 5v14",
    close:"m6 6 12 12M6 18 18 6",
    search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
    arrow:"M4 12h16m-6-6 6 6-6 6",
    down:"M5 9l7 7 7-7",
    check:"M4 12l5 5L20 6"
  };
  function icon(name){
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    svg.classList.add("ui-icon");
    const path=document.createElementNS(ns,"path");
    path.setAttribute("d",paths[name]);
    svg.append(path);
    return svg;
  }
  function dismissLock(){
    const lock=document.getElementById("lock");
    if(lock.hidden)return;
    if(lock.contains(document.activeElement))document.activeElement.blur();
    lock.hidden=true;
  }
  window.HouseUI={icon,dismissLock};
  for(const node of document.querySelectorAll("[data-icon]"))node.prepend(icon(node.dataset.icon));
  const modules=["rooms","out","wallet","history"];
  for(const parent of [".side .nav a",".homecard"]){
    document.querySelectorAll(parent).forEach((link,i)=>{
      if(modules[i])link.prepend(icon(modules[i]));
      if(link.classList.contains("on"))link.setAttribute("aria-current","page");
    });
  }
  document.querySelector(".brand, .topline b")?.prepend(icon("house"));
  document.getElementById("forget")?.prepend(icon("lock"));
  document.querySelector(".lockbox")?.prepend(icon("house"));

  // The same table data becomes labelled, stacked records on narrow screens.
  for(const table of document.querySelectorAll(".tbl table")){
    const body=table.tBodies[0], header=table.tHead?.rows[0];
    if(!body||!header||table.closest("#managementFees"))continue;
    const labels=Array.from(header.cells,cell=>cell.textContent.replace("（僅編輯者）",""));
    table.parentElement.classList.add("responsive-ledger");
    function labelRows(){
      for(const row of body.rows){
        for(const cell of row.cells){
          if(cell.colSpan===1)cell.dataset.field=labels[cell.cellIndex]||"";
        }
      }
    }
    labelRows();
    new MutationObserver(labelRows).observe(body,{childList:true});
  }

  const nav=document.querySelector(".account-jumps");
  if(location.hash==="#syncPanel"&&document.getElementById("syncPanel")){
    // The live room list above the sign-in panel can grow after the first paint.
    function locateLogin(event){
      if(event.detail.mode!=="online")return;
      window.removeEventListener("house-ops-live-state",locateLogin);
      if(location.hash==="#syncPanel")document.getElementById("syncPanel").scrollIntoView();
    }
    window.addEventListener("house-ops-live-state",locateLogin);
  }
  if(!nav)return;
  const links=Array.from(nav.querySelectorAll("a"));
  function showPanel(){
    const target=links.find(a=>a.hash===location.hash)||links[0];
    for(const link of links){
      if(link===target)link.setAttribute("aria-current","location");
      else link.removeAttribute("aria-current");
    }
    for(const panel of document.querySelectorAll("[data-ledger-panel]")){
      const hide=panel.dataset.ledgerPanel!==target.hash.slice(1);
      // Back/forward navigation must not leave an invisible modal blocking touch.
      if(hide&&!panel.hidden)panel.querySelectorAll("dialog[open]").forEach(dialog=>dialog.close());
      panel.hidden=hide;
    }
  }
  nav.addEventListener("click",event=>{
    const link=event.target.closest("a");
    if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(location.hash!==link.hash)history.pushState(null,"",link.hash);
    showPanel();
    if(nav.getBoundingClientRect().top<1){
      const start=document.querySelector(".finance-overview").getBoundingClientRect().bottom;
      window.scrollBy(0,start);
    }
  });
  window.addEventListener("hashchange",showPanel);
  window.addEventListener("popstate",showPanel);
  showPanel();
})();
