function getTableName(node){
  return(node&&(node.name||String(node.id||'').split(':')[1]))||'';
}

function uniqText(parts){
  const seen=new Set();
  return(parts||[]).map(x=>String(x||'').trim()).filter(x=>{
    if(!x||seen.has(x))return false;
    seen.add(x);
    return true;
  });
}

function getChineseNameParts(name){
  return uniqText((String(name||'').match(/[\u4e00-\u9fff][\u4e00-\u9fff_a-zA-Z0-9（）()/-]*/g)||[]).map(x=>x.replace(/_/g,'')));
}

function inferTableComment(tblName,layer=''){
  const name=String(tblName||'');
  const low=name.toLowerCase();
  const cn=getChineseNameParts(name);
  const tags=[];
  if(/month_end/.test(low))tags.push('月末数据');
  if(/weekly|week/.test(low))tags.push('周报');
  if(/monthly|month/.test(low))tags.push('月报');
  if(/daily|day/.test(low))tags.push('日报');
  if(/yearly|year/.test(low))tags.push('年报');
  if(/inventory|stock/.test(low))tags.push('库存');
  if(/replenish|suggest|sug/.test(low))tags.push('补货建议');
  if(/profit|finance|settlement/.test(low))tags.push('利润财务');
  if(/shipment|fba|delivery|freight/.test(low))tags.push('FBA物流');
  if(/product|prod|msku|sku|asin/.test(low))tags.push('产品');
  if(/market/.test(low))tags.push('市场');
  if(/site|shop|store|seller/.test(low))tags.push('店铺站点');
  if(/perf|performance/.test(low))tags.push('表现绩效');
  if(/lifecycle/.test(low))tags.push('生命周期');
  tags.push(...cn);
  if(/month_end/.test(low))cn.forEach(x=>tags.push(`月末${x}`));
  if(/weekly|week/.test(low))cn.forEach(x=>tags.push(`周报${x}`));
  if(/monthly|month/.test(low))cn.forEach(x=>tags.push(`月报${x}`));
  if(!tags.length&&layer)tags.push(`${layer}层表`);
  return uniqText(tags).join(' · ');
}

function getTableComment(nodeOrName){
  const node=typeof nodeOrName==='string'?NM[nodeOrName]:nodeOrName;
  const tblName=node?getTableName(node):String(nodeOrName||'');
  const keys=node?[node.id,tblName,`${node.layer}:${tblName}`]:[tblName];
  for(const key of keys){
    const value=TABLE_COMMENT_MAP[key];
    if(value&&String(value).trim())return String(value).trim();
  }
  return inferTableComment(tblName,node&&node.layer);
}

function normalizeFieldName(name){
  return String(name||'').trim().toLowerCase();
}

function inferByKeywords(tableName,rules,fallback){
  const text=String(tableName||'').toLowerCase();
  let best={label:fallback,score:0};
  rules.forEach(rule=>{
    const score=rule.keys.reduce((n,k)=>n+(text.includes(k)?1:0),0);
    if(score>best.score)best={label:rule.label,score};
  });
  return best.label;
}

function inferBusinessDomain(tableName){
  return inferByKeywords(tableName,[
    {label:'财务利润',keys:['finance','profit','settlement','cost','fee','gross','margin','refund','tax','vat']},
    {label:'库存仓储',keys:['inventory','stock','storage','warehouse','afn','fba','inv_age']},
    {label:'采购物流',keys:['purchase','shipment','inbound','outbound','receiving','logistics','replenish']},
    {label:'商品资料',keys:['product','listing','sku','msku','asin','spu','brand','category']},
    {label:'销售运营',keys:['order','sales','sale','volume','amount','performance','perf']},
    {label:'广告投放',keys:['ad','ads','campaign','acos','click','impression']},
    {label:'合规风控',keys:['non_compliant','clearance','unsellable','vat','tax']}
  ],'未识别');
}

function inferTableType(tableName,layer){
  const t=String(tableName||'').toLowerCase();
  if(/tmp|temp|interim|stage|stg|basic_data/.test(t))return'中间加工';
  if(/rpt|report|analysis|dashboard|ops_/.test(t)||layer==='ETL')return'报表结果';
  if(/summary|aggregate|monthly|weekly|daily/.test(t)||layer==='DWS')return'汇总宽表';
  if(/detail|stream|dispose|list|record/.test(t)||layer==='DWD')return'清洗明细';
  if(layer==='ODS')return'原始源表';
  return'数据表';
}

function inferTableGranularity(tableName){
  const t=String(tableName||'').toLowerCase();
  if(/weekly|week/.test(t))return'周粒度';
  if(/monthly|month/.test(t))return'月粒度';
  if(/daily|day/.test(t))return'日粒度';
  if(/yearly|year/.test(t))return'年粒度';
  if(/detail|record|list/.test(t))return'明细粒度';
  return'未识别';
}

function loadJsonStore(key,fallback){
  try{return JSON.parse(localStorage.getItem(key)||'')||fallback}catch(e){return fallback}
}

function saveJsonStore(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch(e){}}

function resolveNodeIdsByTableName(name,candidateIds=[]){
  const key=String(name||'').toLowerCase();
  const all=TABLE_NAME_INDEX[key]||[];
  const candidates=candidateIds.filter(id=>all.includes(id));
  return candidates.length?candidates:all;
}

function needsSqlQuote(value){
  const text=String(value||'');
  return !/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)||MYSQL_RESERVED_WORDS.has(text.toLowerCase());
}

function formatSqlIdentifierPart(value,forceQuote=false){
  const text=String(value||'');
  if(forceQuote||needsSqlQuote(text))return'`'+text.replace(/`/g,'``')+'`';
  return text;
}

function getQueryDbName(tblName,nodeOrDb){
  if(typeof nodeOrDb==='string'&&nodeOrDb.trim())return nodeOrDb.trim();
  const node=nodeOrDb&&typeof nodeOrDb==='object'?nodeOrDb:null;
  const nodeDb=node&&(node.database||node.db||node.schema);
  if(nodeDb)return String(nodeDb).trim();
  const name=tblName||getTableName(node);
  const raw=RCM[name]||'';
  const rawDb=extractDbNameFromRawSql(raw,name);
  if(rawDb)return rawDb;
  const layerDb=inferDbNameByLayer(node&&node.layer);
  return layerDb||QUERY_DB_NAME;
}

function inferDbNameByLayer(layer){
  const key=String(layer||'').toUpperCase();
  if(key==='ODS')return'ods_datasync';
  if(key==='DWD')return'dwd_datasync';
  if(key==='DWS')return'dws_datasync';
  if(key==='ETL')return'etl_datasync';
  return'';
}

function extractDbNameFromRawSql(rawSql,tblName){
  if(!rawSql||!tblName)return'';
  const dbs=(typeof QUERY_DB_NAMES!=='undefined'?QUERY_DB_NAMES:[]).map(escapeRegExp).join('|');
  if(!dbs)return'';
  const table=escapeRegExp(tblName);
  const targetRe=new RegExp('(?:create\\s+(?:temporary\\s+)?table(?:\\s+if\\s+not\\s+exists)?|insert\\s+into|replace\\s+into|delete\\s+from|update|drop\\s+table(?:\\s+if\\s+exists)?)\\s+`?('+dbs+')`?\\s*\\.\\s*`?'+table+'`?','i');
  const target=targetRe.exec(rawSql);
  if(target)return target[1];
  const anyRe=new RegExp('`?('+dbs+')`?\\s*\\.\\s*`?'+table+'`?','i');
  const any=anyRe.exec(rawSql);
  return any?any[1]:'';
}

function formatSqlTableName(tblName,nodeOrDb){
  const dbName=getQueryDbName(tblName,nodeOrDb);
  const quoteBoth=needsSqlQuote(dbName)||needsSqlQuote(tblName);
  return`${formatSqlIdentifierPart(dbName,quoteBoth)}.${formatSqlIdentifierPart(tblName,quoteBoth)}`;
}

function copyTextToClipboard(text){
  if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(text);
  return new Promise((resolve,reject)=>{
    const ta=document.createElement('textarea');
    ta.value=text;
    ta.setAttribute('readonly','');
    ta.style.position='fixed';
    ta.style.left='-9999px';
    ta.style.top='0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try{
      const ok=document.execCommand('copy');
      document.body.removeChild(ta);
      ok?resolve():reject(new Error('copy failed'));
    }catch(err){
      document.body.removeChild(ta);
      reject(err);
    }
  });
}

function looksLikeWholeStatement(text){
  return text.length>500&&/(create\s+table|insert\s+into|with\s+|select\s+)/i.test(text);
}

function isUnsafeFormulaText(text){
  if(!text)return false;
  if(/mysql\+pymysql|create_engine\s*\(|@120\.79\.88\.5|password|passwd|pwd\s*=|obtain_engine|managed_connection|@contextmanager|from\s+sqlalchemy|sqlalchemy|pymysql|def\s+\w+\s*\(|pd\.read_sql|engine\s*=|conn\s*=/i.test(text))return true;
  if(text.length>1200&&/(import\s+|def\s+|class\s+|create_engine|managed_connection|sqlalchemy|pymysql|pd\.)/i.test(text))return true;
  return false;
}

function collectRegexMatches(re,text){
  const out=[];let m;
  re.lastIndex=0;
  while((m=re.exec(text))!==null){
    out.push(m);
    if(m[0].length===0)re.lastIndex++;
  }
  return out;
}

function buildFormulaCandidate(raw,idx,len,fieldName,kind){
  let start=findSqlExpressionStart(raw,idx);
  let end=findSqlExpressionEnd(raw,idx+len);
  let snippet=raw.slice(start,end).trim().replace(/^,\s*/,'').replace(/^(?:--[^\n]*\n\s*)+/,'');
  if(snippet.length<fieldName.length){
    const lineStart=raw.lastIndexOf('\n',idx);
    const lineEnd=raw.indexOf('\n',idx);
    snippet=raw.slice(lineStart>=0?lineStart+1:0,lineEnd>=0?lineEnd:raw.length).trim();
  }
  return{text:snippet,score:scoreFormulaCandidate(snippet,fieldName,kind)};
}

function scoreFormulaCandidate(snippet,fieldName,kind){
  if(!snippet)return-1000;
  const text=snippet.trim();
  if(isUnsafeFormulaText(text))return-1000;
  const lower=text.toLowerCase();
  const escaped=escapeRegExp(fieldName.toLowerCase());
  let score=kind==='alias'?80:10;
  if(new RegExp('(?:as\\s+`?'+escaped+'`?|`?'+escaped+'`?\\s*=)\\s*$','i').test(lower))score+=40;
  if(new RegExp('(?:as\\s+`?'+escaped+'`?|`?'+escaped+'`?\\s*=)','i').test(lower))score+=20;
  if(/^(case|if\s*\(|coalesce\s*\(|concat\s*\(|date_|year\s*\(|month\s*\(|week\s*\(|round\s*\(|sum\s*\(|max\s*\(|min\s*\(|avg\s*\(|substring|regexp|replace|nullif)/i.test(text))score+=18;
  if(/[+\-*\/]|\bwhen\b|\bthen\b|\belse\b|\bover\s*\(|\bpartition\s+by\b/i.test(text))score+=12;
  if(/^(from|where|join|left\s+join|right\s+join|inner\s+join|on|and|or|group\s+by|order\s+by)\b/i.test(text))score-=80;
  if(/create\s+table|insert\s+into|drop\s+table/i.test(text))score-=50;
  if(kind==='direct'&&(text.length>500||text.split('\n').length>8))score-=80;
  if(text.length<fieldName.length+4)score-=25;
  if(text.length>3500)score-=10;
  return score;
}

function findSqlExpressionStart(raw,aliasIdx){
  let quote='',depth=0;
  const minIdx=Math.max(0,aliasIdx-20000);
  for(let i=aliasIdx-1;i>=minIdx;i--){
    const ch=raw[i];
    if(quote){
      if(ch===quote)quote='';
      continue;
    }
    if(ch==="'"||ch==='"'||ch==='`'){quote=ch;continue}
    if(ch===')'){depth++;continue}
    if(ch==='('){depth=Math.max(0,depth-1);continue}
    if(depth===0&&ch===',')return i+1;
    if(depth===0&&isSqlSelectBoundaryBefore(raw,i))return i+6;
  }
  return minIdx;
}

function findSqlExpressionEnd(raw,startIdx){
  let quote='',lineComment=false,blockComment=false,depth=0;
  const lower=raw.toLowerCase();
  const limit=Math.min(raw.length,startIdx+20000);
  for(let i=startIdx;i<limit;i++){
    const ch=raw[i],next=raw[i+1]||'';
    if(lineComment){if(ch==='\n')lineComment=false;continue}
    if(blockComment){if(ch==='*'&&next==='/'){blockComment=false;i++}continue}
    if(quote){
      if(ch==='\\'){i++;continue}
      if(ch===quote)quote='';
      continue;
    }
    if(ch==='-'&&next==='-'){lineComment=true;i++;continue}
    if(ch==='#'){lineComment=true;continue}
    if(ch==='/'&&next==='*'){blockComment=true;i++;continue}
    if(ch==="'"||ch==='"'||ch==='`'){quote=ch;continue}
    if(ch==='('){depth++;continue}
    if(ch===')'){depth=Math.max(0,depth-1);continue}
    if(depth===0&&ch===',')return i;
    if(depth===0&&isSqlKeywordAt(lower,i,'from'))return i;
  }
  return limit;
}

function isSqlSelectBoundaryBefore(raw,idx){
  const lower=raw.toLowerCase();
  if(!isSqlKeywordAt(lower,idx,'select'))return false;
  return idx===0||/[\s(]/.test(raw[idx-1]||'');
}

function sqlDepthAt(raw,limit){
  let quote='',lineComment=false,blockComment=false,depth=0;
  for(let i=0;i<limit;i++){
    const ch=raw[i],next=raw[i+1]||'';
    if(lineComment){if(ch==='\n')lineComment=false;continue}
    if(blockComment){if(ch==='*'&&next==='/'){blockComment=false;i++}continue}
    if(quote){
      if(ch==='\\'){i++;continue}
      if(ch===quote)quote='';
      continue;
    }
    if(ch==='-'&&next==='-'){lineComment=true;i++;continue}
    if(ch==='#'){lineComment=true;continue}
    if(ch==='/'&&next==='*'){blockComment=true;i++;continue}
    if(ch==="'"||ch==='"'||ch==='`'){quote=ch;continue}
    if(ch==='(')depth++;
    else if(ch===')')depth=Math.max(0,depth-1);
  }
  return depth;
}

function isSqlKeywordAt(lower,idx,word){
  if(lower.slice(idx,idx+word.length)!==word)return false;
  const before=idx>0?lower[idx-1]:'';
  const after=lower[idx+word.length]||'';
  return !/[a-z0-9_]/.test(before)&&!/[a-z0-9_]/.test(after);
}

function highlightText(text,query){
  const src=String(text||'');
  const q=String(query||'').trim();
  if(!q)return escapeHtml(src);
  const low=src.toLowerCase(),qlow=q.toLowerCase();
  let out='',pos=0,idx=low.indexOf(qlow);
  while(idx!==-1){
    out+=escapeHtml(src.slice(pos,idx))+`<mark>${escapeHtml(src.slice(idx,idx+q.length))}</mark>`;
    pos=idx+q.length;
    idx=low.indexOf(qlow,pos);
  }
  out+=escapeHtml(src.slice(pos));
  return out;
}

function normalizeSearchText(str){return String(str||'').toLowerCase().replace(/\s+/g,' ').trim()}

function compactSearchText(str){return normalizeSearchText(str).replace(/[\s·_\-\/|,，.。:：()（）]+/g,'')}

function buildSearchHaystack(parts){
  const normalized=normalizeSearchText((parts||[]).filter(Boolean).join(' '));
  const compact=compactSearchText(normalized);
  return[normalized,compact].filter(Boolean).join(' ');
}

function compactText(str,maxLen){
  const text=String(str||'').replace(/\r/g,'').replace(/[\t ]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
  return text.length>maxLen?text.slice(0,maxLen)+'...':text;
}

function escapeRegExp(str){return String(str).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}

function cssEscape(str){return String(str).replace(/\\/g,'\\\\').replace(/"/g,'\\"')}

function escapeJs(str){return String(str||'').replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\n/g,'\\n').replace(/\r/g,'')}

function escapeAttr(str){return escapeHtml(str).replace(/'/g,'&#39;')}

function escapeHtml(str){
  if(!str)return'';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
