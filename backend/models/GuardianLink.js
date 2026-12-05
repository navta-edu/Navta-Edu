const mongoose=require('mongoose');
const schema=new mongoose.Schema({guardian:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},student:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},institution:{type:mongoose.Schema.Types.ObjectId,ref:'Institution',required:true},relationship:{type:String,maxlength:100,required:true},capabilities:{type:[String],enum:['results','attendance','assignments','timetable'],required:true},verifiedAt:{type:Date,required:true},approvedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},active:{type:Boolean,default:true},revokedAt:Date},{timestamps:true});
// Links are global control-plane records. Every read below is owner-filtered or Main-only.
schema.index({guardian:1,student:1},{unique:true});schema.index({guardian:1,active:1});
module.exports=mongoose.model('GuardianLink',schema);
