const mongoose=require('mongoose');
const schema=new mongoose.Schema({owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},clientKey:{type:String,required:true},title:{type:String,required:true,maxlength:180},kind:{type:String,enum:['draft','template'],default:'draft'},archived:{type:Boolean,default:false},snapshot:{type:mongoose.Schema.Types.Mixed,required:true},digest:String,revision:{type:Number,default:1}}, {timestamps:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({owner:1,clientKey:1},{unique:true});
schema.index({owner:1,archived:1,updatedAt:-1});
module.exports=mongoose.model('SavedPaper',schema);
