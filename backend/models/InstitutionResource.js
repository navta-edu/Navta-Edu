const mongoose=require('mongoose');
const attachment=new mongoose.Schema({name:String,mime:String,size:Number,data:{type:Buffer,select:false}},{_id:false});
const schema=new mongoose.Schema({
  kind:{type:String,enum:['note','lesson'],required:true},
  title:{type:String,required:true,maxlength:180},
  subject:{type:String,maxlength:120,default:''},chapter:{type:String,maxlength:180,default:''},
  classLevel:{type:String,maxlength:40,required:true},section:{type:String,maxlength:30,default:''},
  content:{type:String,maxlength:30000,default:''},objectives:{type:String,maxlength:6000,default:''},activities:{type:String,maxlength:10000,default:''},homework:{type:String,maxlength:6000,default:''},
  plannedFor:Date,duration:{type:Number,min:1,max:600},
  status:{type:String,enum:['draft','published','archived'],default:'draft'},
  createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},attachment,
},{timestamps:true,optimisticConcurrency:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({institution:1,kind:1,status:1,classLevel:1,createdAt:-1});
module.exports=mongoose.model('InstitutionResource',schema);
