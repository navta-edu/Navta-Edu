const mongoose=require('mongoose');
const schema=new mongoose.Schema({question:{type:mongoose.Schema.Types.ObjectId,ref:'NavtaQuestion',required:true,unique:true},questionVersion:{type:Number,required:true},decision:{type:String,enum:['checked','needs-review'],required:true},note:{type:String,maxlength:2000},reviewedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},reviewedAt:{type:Date,required:true}},{timestamps:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
module.exports=mongoose.model('QuestionReview',schema);
