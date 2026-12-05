const mongoose=require('mongoose');
const schema=new mongoose.Schema({paper:{type:mongoose.Schema.Types.ObjectId,ref:'SavedPaper',required:true},owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},revision:{type:Number,required:true},snapshot:{type:mongoose.Schema.Types.Mixed,required:true},title:String,kind:String},{timestamps:true});
schema.plugin(require('../services/institutionAccess').tenantPlugin);
schema.index({paper:1,revision:1},{unique:true});
module.exports=mongoose.model('PaperVersion',schema);
