export function getPercentage(...values){const value=values.find(v=>v!==undefined&&v!==null&&v!==''&&Number.isFinite(Number(v)));return Math.max(0,Math.min(100,Math.round((Number(value)||0)*10)/10));}
export function hasPassed(item,percentage){if(typeof item.passed==='boolean')return item.passed;if(typeof item.isPassed==='boolean')return item.isPassed;if(item.status==='Passed')return true;if(item.status==='Failed')return false;return percentage>=40;}
export const subjectKey=value=>String(value||'').toLowerCase().replace(/^mathematics$/,'maths');
