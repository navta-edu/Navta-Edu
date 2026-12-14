const Subject=require('../models/Subject');
const { normalizeSubject } = require('./schoolSubjects');
function name(value){const s=String(value||'').trim().replace(/\s+/g,' ');return normalizeSubject(s)||s;}
function group(rows){const groups=new Map();for(const item of rows){const row=item.toObject?item.toObject():item,key=name(row.name).toLowerCase();if(!key)continue;const previous=groups.get(key);const ids=[...new Set([...(previous?.subjectIds||[]),...(row.subjectIds||[]),String(row._id)].filter(id=>/^[a-f0-9]{24}$/i.test(id)))];const preferred=!previous||previous.legacy&&!row.legacy||!previous.code&&row.code;groups.set(key,{...(preferred?row:previous),name:name(row.name),displayName:name(row.name)==='Maths'?'Mathematics':name(row.name),subjectIds:ids});}return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name));}
async function ids(value){const rows=await Subject.find().select('_id name').lean();const source=rows.find(row=>String(row._id)===String(value));const key=name(source?.name||value).toLowerCase();return rows.filter(row=>name(row.name).toLowerCase()===key).map(row=>row._id);}
module.exports={name,group,ids};
