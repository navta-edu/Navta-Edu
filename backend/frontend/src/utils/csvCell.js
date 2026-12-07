export function csvCell(value){const text=String(value??'');const safe=/^[\u0000-\u0020]*[=+@-]/.test(text)||/^[\t\r\n]/.test(text)?"'"+text:text;return '"'+safe.replace(/"/g,'""')+'"';}
