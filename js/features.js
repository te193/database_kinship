function buildSearchIndex(){
  const items=[];
  for(const node of DATA.nodes){
    const tblName=node.name||node.id.split(':')[1];
    const upNodes=(EM_UP[node.id]||[]).map(e=>({node:NM[e.source],edge:e})).filter(x=>x.node);
    const tblRawCode=RCM[tblName]||'';
    const tableComment=getTableComment(node);
    items.push({
      kind:'table',nodeId:node.id,layer:node.layer,table:tblName,columnCount:node.columnCount,tableComment,
      snippet:[tableComment,`${node.layer}\u5c42\u8868\uff0c${node.columnCount||0}\u5b57\u6bb5`].filter(Boolean).join(' | '),
      haystack:buildSearchHaystack([tblName,node.id,node.layer,tableComment,`${node.columnCount||0}\u5b57\u6bb5`])
    });
    const fields=getEnrichedFieldsForNode(node.id,{formula:false});
    for(const f of fields){
      const source=sourceSummary(f);
      const fieldText=[tblName,node.layer,f.name,f.type,f.mappingType,f.mappingDesc,f.comment,f.effectiveComment,f.apiDoc,source].filter(Boolean).join(' ');
      const sameGroup=getSameFieldGroup(f.name);
      items.push({
        kind:'field',nodeId:node.id,layer:node.layer,table:tblName,field:f.name,
        sameNameCount:sameGroup?sameGroup.count:0,
        snippet:[f.effectiveComment||f.apiDoc,source].filter(Boolean).join(' | '),
        haystack:normalizeSearchText(fieldText)
      });
    }
  }
  return items;
}



function getTableSelection(nodeId){
  if(!SQL_SELECTIONS[nodeId])SQL_SELECTIONS[nodeId]=new Set();
  return SQL_SELECTIONS[nodeId];
}

function generateSelectSql(tblName,fields,nodeOrDb){
  if(!fields||!fields.length)return'';
  const tableName=formatSqlTableName(tblName,nodeOrDb);
  const fieldLines=fields.map((f,i)=>`  ${formatSqlIdentifierPart(f)}${i<fields.length-1?',':''}`).join('\n');
  return`SELECT\n${fieldLines}\nFROM ${tableName}\nLIMIT 100;`;
}

function resolveFieldFormula(f,tblRawCode){
  if(f.mappingType!=='computed')return'';
  const expr=((f.sourceInfo&&f.sourceInfo.expr)||'').trim();
  const raw=(f.rawCode||tblRawCode||'').trim();
  const extracted=extractFormulaForField(raw,f.name);
  if(expr){
    if(extracted&&(expr.length>900||looksLikeWholeStatement(expr))&&!isUnsafeFormulaText(extracted))return extracted;
    const compact=compactText(expr,1600);
    return isUnsafeFormulaText(compact)?'':compact;
  }
  if(extracted&&!isUnsafeFormulaText(extracted))return extracted;
  return'';
}

function extractFormulaForField(rawCode,fieldName){
  if(!rawCode||!fieldName)return'';
  const raw=rawCode.replace(/\r/g,'');
  const escaped=escapeRegExp(fieldName);
  const aliasRe=new RegExp('(?:as\\s+`?'+escaped+'`?|`?'+escaped+'`?\\s*=)','ig');
  const candidates=[];
  for(const m of collectRegexMatches(aliasRe,raw)){
    candidates.push(buildFormulaCandidate(raw,m.index,m[0].length,fieldName,'alias'));
  }
  const valid=candidates.filter(c=>c&&c.text&&c.score>0).sort((a,b)=>b.score-a.score);
  return valid.length?compactText(valid[0].text,12000):'';
}



function buildQualityIndex(){
  const byNodeId={};
  const typeConflicts={};
  Object.values(FIELD_NAME_INDEX).forEach(group=>{
    const types=[...new Set(group.occurrences.map(o=>String(o.type||'').toLowerCase()).filter(Boolean))];
    if(types.length>1)typeConflicts[normalizeFieldName(group.name)]=true;
  });
  for(const node of DATA.nodes){
    const fields=getEnrichedFieldsForNode(node.id,{formula:false});
    const q={missingComment:0,missingSource:0,typeConflict:0,computed:0,isolated:false,issues:[]};
    fields.forEach(f=>{
      if(!(f.effectiveComment||f.comment||'').trim())q.missingComment++;
      if(f.mappingType==='computed'){
        q.computed++;
        const si=f.sourceInfo;
        const hasSource=si&&((si.fields&&si.fields.length)||(si.tables&&si.tables.length)||si.table);
        if(!hasSource)q.missingSource++;
      }
      if(typeConflicts[normalizeFieldName(f.name)])q.typeConflict++;
    });
    q.isolated=!(EM_UP[node.id]||[]).length&&!(EM_DN[node.id]||[]).length;
    if(q.missingComment)q.issues.push(`缺注释 ${q.missingComment}`);
    if(q.missingSource)q.issues.push(`缺来源 ${q.missingSource}`);
    if(q.typeConflict)q.issues.push(`同名类型不一致 ${q.typeConflict}`);
    if(q.isolated)q.issues.push('孤立表');
    byNodeId[node.id]=q;
  }
  return{byNodeId};
}

function getTableProfile(node,upNodes,dnNodes,fieldsWithMapping,tblRawCode){
  const tblName=getTableName(node);
  const tableComment=getTableComment(node);
  return{
    tblName,tableComment,layer:node.layer,domain:inferBusinessDomain(tblName),type:inferTableType(tblName,node.layer),
    granularity:inferTableGranularity(tblName),fieldCount:fieldsWithMapping.length,
    direct:fieldsWithMapping.filter(f=>f.mappingType==='direct').length,
    computed:fieldsWithMapping.filter(f=>f.mappingType==='computed').length,
    system:fieldsWithMapping.filter(f=>f.mappingType==='system').length,
    upstream:upNodes.length,downstream:dnNodes.length,hasRawCode:!!(tblRawCode&&tblRawCode.length>50),
    quality:(QUALITY_INDEX.byNodeId&&QUALITY_INDEX.byNodeId[node.id])||{}
  };
}

function getFavoriteTables(){return loadJsonStore(LS_FAVORITES,[]).filter(id=>NM[id])}

function isFavoriteTable(nodeId){return getFavoriteTables().includes(nodeId)}

function toggleFavoriteTable(nodeId){
  let fav=getFavoriteTables();
  fav=fav.includes(nodeId)?fav.filter(id=>id!==nodeId):[nodeId,...fav].slice(0,30);
  saveJsonStore(LS_FAVORITES,fav);
}

function addRecentTable(nodeId){
  if(!NM[nodeId])return;
  const recent=[nodeId,...loadJsonStore(LS_RECENTS,[]).filter(id=>id!==nodeId&&NM[id])].slice(0,10);
  saveJsonStore(LS_RECENTS,recent);
}
