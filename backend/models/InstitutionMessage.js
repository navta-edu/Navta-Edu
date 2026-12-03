const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  conversation:{type:mongoose.Schema.Types.ObjectId,ref:'InstitutionConversation',required:true},
  sender:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  body:{type:String,required:true,maxlength:3000},clientId:{type:String,required:true,maxlength:80},
  redacted:{type:Boolean,default:false},redactedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
},{timestamps:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({conversation:1,sender:1,clientId:1},{unique:true});
schema.index({institution:1,conversation:1,_id:-1});
module.exports=mongoose.model('InstitutionMessage',schema);
