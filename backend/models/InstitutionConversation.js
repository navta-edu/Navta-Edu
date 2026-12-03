const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  kind:{type:String,enum:['direct','class'],required:true},title:{type:String,required:true,maxlength:140},
  participants:[{type:mongoose.Schema.Types.ObjectId,ref:'User'}],pairKey:String,
  classLevel:{type:String,default:'',maxlength:40},section:{type:String,default:'',maxlength:30},
  createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},closed:{type:Boolean,default:false},
  lastMessageAt:{type:Date,default:Date.now},
},{timestamps:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({institution:1,pairKey:1},{unique:true,partialFilterExpression:{pairKey:{$type:'string'}}});
schema.index({institution:1,lastMessageAt:-1});
module.exports=mongoose.model('InstitutionConversation',schema);
