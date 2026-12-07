import test from "node:test";
import assert from "node:assert/strict";
import { assignmentToolDefinitions, callAssignmentTool } from "./unstuckery-assignment-tools.mjs";

const ctx={verifiedOwner:true,verifiedInstallation:true,scopes:["unstuckery:assignment:write"]};
const rev="a".repeat(64), date="2026-12-07";
const add={requestId:"stable",reason:"Owner requested it",expectedPlanRevision:rev,title:"Review packet",subject:"Science",instructions:"Show work.",sourceNote:"Teacher packet",planDate:date,plannedMinutes:20};
const make=()=>{const calls=[];return {calls,api:{
  list:async()=>({planRevision:rev,tasks:[{id:"x",title:"Review",planDate:date,managerRevision:rev,private:"hidden"},{id:"y",title:"Other day",planDate:"2026-12-08",managerRevision:rev}]}),
  add:async(body)=>{calls.push(body);return {ok:true,taskId:"x",private:"hidden"}},
  update:async(id,body)=>{calls.push([id,body]);return {ok:true,taskId:id}}
}}};
test("require verified owner and installation plus dedicated scope", async()=>{
 const {api,calls}=make();
 assert.equal(assignmentToolDefinitions(ctx).length,3);
 for(const denied of [{...ctx,verifiedOwner:false},{...ctx,verifiedInstallation:false},{...ctx,scopes:["quest:write"]}]){
  assert.deepEqual(assignmentToolDefinitions(denied),[]);
  await assert.rejects(callAssignmentTool("add_unstuckery_assignment",add,{ctx:denied,api}),/permission/);
 }
 assert.equal(calls.length,0);
});
test("limit list to one date and task metadata",async()=>{
 const {api}=make();
 assert.deepEqual(await callAssignmentTool("list_unstuckery_plan",{date},{ctx,api}),{date,planRevision:rev,tasks:[{id:"x",title:"Review",revision:rev}]});
});
test("required-schoolwork add sends a stable body and returns only the outcome",async()=>{
 const {api,calls}=make(); const run=()=>callAssignmentTool("add_unstuckery_assignment",add,{ctx,api});
 assert.deepEqual(await run(),{ok:true,taskId:"x",reused:false});await run();
 assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].scope,"assignment");
});
test("updates allow instructions but reject answer and completion fields",async()=>{
 const {api,calls}=make();const input={requestId:"update",reason:"Owner requested it",expectedRevision:rev,taskId:"x",changes:{instructions:"Use the blank packet."}};
 assert.equal((await callAssignmentTool("update_unstuckery_assignment",input,{ctx,api})).ok,true);
 for(const invalid of [{...input,taskId:"../x"},{...input,changes:{status:"complete"}},{...input,changes:{answer:"not allowed"}},{...input,expectedRevision:"stale-or-bad"}]){
   await assert.rejects(callAssignmentTool("update_unstuckery_assignment",invalid,{ctx,api}));
 }
 await assert.rejects(callAssignmentTool("add_unstuckery_assignment",{...add,planDate:"2026-02-30"},{ctx,api}));
 assert.equal(calls.length,1);
});
