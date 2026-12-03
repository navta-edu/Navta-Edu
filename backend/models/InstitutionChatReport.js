const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  message:{type:mongoose.Schema.Types.ObjectId,ref:'InstitutionMessage',required:true},
  conversation:{type:mongoose.Schema.Types.ObjectId,ref:'InstitutionConversation',required:true},
  reporter:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  reason:{type:String,required:true,maxlength:2000},status:{type:String,enum:['open','resolved'],default:'open'},
  resolvedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
},{timestamps:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({message:1,reporter:1},{unique:true});
module.exports=mongoose.model('InstitutionChatReport',schema);
