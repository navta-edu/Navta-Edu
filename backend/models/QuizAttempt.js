const mongoose=require('mongoose');
const schema=new mongoose.Schema({
  user:{type:mongoose.Schema.Types.ObjectId,required:true},test:{type:mongoose.Schema.Types.ObjectId,required:true},
  title:String,duration:{type:Number,required:true},passingScore:{type:Number,default:40},
  questions:{type:[mongoose.Schema.Types.Mixed],required:true},
  status:{type:String,enum:['active','submitted','expired'],default:'active'},
  startedAt:{type:Date,required:true},deadline:{type:Date,required:true},expiresAt:{type:Date,required:true},
});
schema.index({user:1,test:1},{unique:true,partialFilterExpression:{status:'active'}});
schema.index({expiresAt:1},{expireAfterSeconds:0});
schema.plugin(require('../services/institutionAccess').tenantPlugin,{shared:false});
module.exports=mongoose.model('QuizAttempt',schema);
