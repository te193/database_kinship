(function(){
document.getElementById('stats').textContent=`${DATA.stats.totalNodes} 表 · ${DATA.stats.totalEdges} 血缘`;

// 索引
DATA.nodes.forEach(n=>NM[n.id]=n);
DATA.edges.forEach(e=>{
  if(!EM_UP[e.target])EM_UP[e.target]=[];
  EM_UP[e.target].push(e);
  if(!EM_DN[e.source])EM_DN[e.source]=[];
  EM_DN[e.source].push(e);
  if(e.fieldMappings&&e.fieldMappings.length){
    const key=e.source+'->'+e.target;
    EFM[key]=e.fieldMappings;
  }
});
if(DATA.fieldMappings){
  for(const[tbl,cols]of Object.entries(DATA.fieldMappings)){
    FM[tbl]=cols;
  }
}
if(DATA.rawCodeMap){
  for(const[tbl,rc]of Object.entries(DATA.rawCodeMap)){
    RCM[tbl]=rc;
  }
}
TABLE_NAME_INDEX=buildTableNameIndex();
FIELD_NAME_INDEX=buildFieldNameIndex();
QUALITY_INDEX=buildQualityIndex();
SEARCH_INDEX=buildSearchIndex();

// 构建左侧树
buildTree();

// 搜索
const si=document.getElementById('si'),sd=document.getElementById('searchDrop'),sf=document.getElementById('searchFilters');
let searchActiveIndex=-1;
let currentSearchFilter='all';

function getSearchItems(){
  return[...sd.querySelectorAll('.sr-item[data-id]')];
}
function clearSearchDrop(){
  searchActiveIndex=-1;
  sd.classList.remove('show');
  sd.innerHTML='';
}
function setSearchActiveIndex(idx){
  const items=getSearchItems();
  if(!items.length){searchActiveIndex=-1;return}
  searchActiveIndex=(idx+items.length)%items.length;
  items.forEach((el,i)=>{
    const active=i===searchActiveIndex;
    el.classList.toggle('active',active);
    el.setAttribute('aria-selected',active?'true':'false');
  });
  const el=items[searchActiveIndex];
  const top=el.offsetTop,bottom=top+el.offsetHeight;
  if(top<sd.scrollTop)sd.scrollTop=top;
  else if(bottom>sd.scrollTop+sd.clientHeight)sd.scrollTop=bottom-sd.clientHeight;
}
function openActiveSearchItem(){
  const items=getSearchItems();
  if(!items.length)return;
  const el=items[searchActiveIndex>=0?searchActiveIndex:0];
  if(el)el.click();
}
si.oninput=()=>{
  const raw=si.value.trim();
  const v=normalizeSearchText(raw);
  const compactV=compactSearchText(raw);
  searchActiveIndex=-1;
  if(!v){clearSearchDrop();return}
  const matches=SEARCH_INDEX.filter(item=>{
    const baseMatch=item.haystack.includes(v)||(compactV&&item.haystack.includes(compactV));
    if(currentSearchFilter==='all')return baseMatch;
    if(currentSearchFilter==='table')return item.kind==='table'&&baseMatch;
    if(currentSearchFilter==='field')return item.kind==='field'&&baseMatch;
    if(currentSearchFilter==='comment'){
      const snippetMatch=item.snippet&&normalizeSearchText(item.snippet).includes(v);
      return snippetMatch||baseMatch;
    }
    return baseMatch;
  }).slice(0,40);
  if(!matches.length){sd.innerHTML='<div class="sr-item" style="color:#475569">无匹配结果</div>';sd.classList.add('show');return}
  sd.innerHTML=matches.map(item=>{
    const c=LC[item.layer]||'#888';
    const kindLabel=item.kind==='table'?'表':item.kind==='formula'?'公式':'字段';
    const title=item.kind==='table'?item.table:item.field;
    const path=item.kind==='table'?`${item.layer} · ${item.columnCount}字段`:`${item.layer}.${item.table}`;
    const snippet=item.snippet?`<div class="sr-snippet">${highlightText(item.snippet,raw)}</div>`:'';
    const same=item.sameNameCount>1?`<span class="same-badge">\u540c\u540d ${item.sameNameCount}</span>`:'';
    return`<div class="sr-item" data-id="${escapeAttr(item.nodeId)}" data-field="${escapeAttr(item.field||'')}">
      <span class="sr-layer" style="background:${c}30;color:${c}">${item.layer}</span>
      <span class="sr-kind">${kindLabel}</span>
      <div class="sr-main">
        <div class="sr-title">${highlightText(title,raw)} ${same}</div>
        <div class="sr-path">${highlightText(path,raw)}</div>
        ${snippet}
      </div>
    </div>`;
  }).join('');
  sd.classList.add('show');
  sd.scrollTop=0;
  sd.querySelectorAll('.sr-item[data-id]').forEach(el=>{
    el.onmouseenter=()=>setSearchActiveIndex(getSearchItems().indexOf(el));
    el.onclick=()=>{
      const nodeId=el.dataset.id,field=el.dataset.field||'';
      si.value='';
      clearSearchDrop();
      showTable(nodeId,field);
    };
  });
  setSearchActiveIndex(0);
};
si.onfocus=()=>{if(si.value.trim())si.oninput()};

// 分类筛选按钮
if(sf){
  sf.querySelectorAll('.sf-btn').forEach(btn=>{
    btn.onclick=()=>{
      sf.querySelectorAll('.sf-btn').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      currentSearchFilter=btn.dataset.filter||'all';
      if(si.value.trim())si.oninput();
    };
  });
}

// 抽屉关闭按钮
const drawerClose=document.getElementById('drawerClose');
if(drawerClose){
  drawerClose.onclick=()=>{
    const drawerPanel=document.getElementById('drawerPanel');
    if(drawerPanel)drawerPanel.classList.remove('open');
  };
}

document.addEventListener('click',e=>{if(!e.target.closest('.search-wrap')&&!e.target.closest('.search-filters'))clearSearchDrop()});
si.addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'){
    if(sd.classList.contains('show')){e.preventDefault();setSearchActiveIndex(searchActiveIndex+1)}
  }else if(e.key==='ArrowUp'){
    if(sd.classList.contains('show')){e.preventDefault();setSearchActiveIndex(searchActiveIndex-1)}
  }else if(e.key==='Enter'){
    if(sd.classList.contains('show')){e.preventDefault();openActiveSearchItem()}
  }else if(e.key==='Escape'){
    clearSearchDrop();
  }
});
})();
