const nodemailer = require('nodemailer');
function configured(){return ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'].every(key=>!!process.env[key]);}
async function send(to,purpose,token){
  if(!configured())throw Object.assign(new Error('Email delivery is not configured. Contact your administrator for account recovery.'),{statusCode:503});
  const base=new URL(process.env.PUBLIC_APP_URL||'https://www.navta.in');
  if(base.protocol!=='https:' && !(['localhost','127.0.0.1'].includes(base.hostname)&&process.env.NODE_ENV!=='production'))throw new Error('Invalid account link origin.');
  const port=Number(process.env.SMTP_PORT||465);
  if(![465,587].includes(port))throw new Error('Use a TLS SMTP port (465 or 587).');
  const transport=nodemailer.createTransport({host:process.env.SMTP_HOST,port,secure:port===465,requireTLS:true,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,disableFileAccess:true,disableUrlAccess:true});
  const link=new URL('/account-action',base);link.hash=new URLSearchParams({purpose,token}).toString();
  const action=purpose==='reset'?'Reset your NAVTA password':'Verify your NAVTA email';
  const result=await transport.sendMail({from:process.env.SMTP_FROM,to,subject:action,text:`${action}\n\nOpen this link to continue:\n${link.href}\n\nThis link expires in 30 minutes and can be used once. If you did not request it, ignore this email. NAVTA will never ask you to send your password by email.`});
  if(!result.accepted?.length)throw new Error('Email was not accepted by the delivery service.');
}
module.exports={configured,send};
