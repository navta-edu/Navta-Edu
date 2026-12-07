const User=require('../models/User');
const Class=require('../models/CurriculumClass');
const standard=["Class 6","Class 7","Class 8","Class 9","Class 10","Class 11","Class 12"];
const clean=value=>typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
function className(value){const s=clean(value),bare=s.replace(/^class\s*/i,'').replace(/(?:st|nd|rd|th)$/i,'').trim().toUpperCase(),roman={VI:6,VII:7,VIII:8,IX:9,X:10,XI:11,XII:12},number=roman[bare]||(/^\d+$/.test(bare)?Number(bare):0);return number>=6&&number<=12?'Class '+number:s;}
function sectionName(value){const s=clean(value).toUpperCase();if(s.length>30||s&&!/^[A-Z0-9][A-Z0-9 -]*$/.test(s))throw Object.assign(new Error('Use letters, numbers, spaces or a dash for the section.'),{statusCode:400});return s;}
async function options(){const filter={role:'student',portalTestOwner:null};const [rows,classes,sections]=await Promise.all([Class.find().select('name').lean(),User.distinct('classLevel',filter),User.distinct('section',filter)]);return {classes:[...new Set([...standard,...rows.map(row=>className(row.name)),...classes.map(className)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),sections:sections.filter(Boolean).sort()};}
async function validateClass(value){const name=className(value);if(!(await options()).classes.includes(name))throw Object.assign(new Error('Choose a registered class.'),{statusCode:400});return name;}
const escapeSearch=value=>[...value].map(ch=>'.*+?^${}()|[]'.includes(ch)||ch.charCodeAt(0)===92?String.fromCharCode(92)+ch:ch).join('');
module.exports={className,sectionName,options,validateClass,escapeSearch};
