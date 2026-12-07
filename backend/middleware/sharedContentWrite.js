const { isMain, current } = require('../services/institutionAccess');
// Check ownership before upload/image-removal side effects run in existing controllers.
module.exports = async (req,res,next) => {
  if (isMain(req.user) || ['GET','HEAD','OPTIONS'].includes(req.method)) return next();
  const path=req.originalUrl.split('?')[0].toLowerCase();
  if(!req.user.institution&&['teacher','external_teacher'].includes(req.user.role)&&/^\/api\/teacher(?:\/|$)/.test(path))return res.status(403).json({message:'Only Main Admin or enabled institute faculty can change learning-library content.'});
  const match=path.match(/^\/api\/(navta-test\/questions|admin\/(?:notes|chapters|pyqs|questions)|teacher\/questions)\/([a-f0-9]{24})(?:\/|$)/i);
  if(!match)return next();
  const names={'navta-test/questions':'NavtaQuestion','admin/notes':'Note','admin/chapters':'Chapter','admin/pyqs':'PYQ','admin/questions':'Question','teacher/questions':'Question'};
  try {
    const scope=current();
    if(scope.system)return next();
    if(scope.institutions)return res.status(403).json({message:'Select an institution before editing content.'});
    const Model=require('../models/'+names[match[1]]);
    if(!await Model.exists({_id:match[2],institution:scope.institution||null}))return res.status(404).json({message:'Editable institution content not found.'});
    next();
  }catch {res.status(503).json({message:'Content access could not be checked. Try again.'});}
};
