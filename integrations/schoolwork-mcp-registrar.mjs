// Use only after the host has validated the OAuth token and loaded its DB user.
// Call per MCP server instance; never expose env or caller identity as arguments.
import { assignmentToolDefinitions, callAssignmentTool } from "./unstuckery-assignment-tools.mjs";
import { delegatedSchoolworkClient } from "./delegated-schoolwork-client.mjs";

import { registerEssayReviewTool } from "./unstuckery-essay-review.mjs";
const SCOPE = "unstuckery:assignment:write";
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export function registerSchoolworkTools(server, z, env, user, fetchImpl) {
  const reviewCount = registerEssayReviewTool(server, z, env, user, fetchImpl);
  if (typeof env.UNSTUCKERY_SCHOOLWORK_OWNER_ID !== "string" ||
      !env.UNSTUCKERY_SCHOOLWORK_OWNER_ID || String(user?.id ?? "") !== env.UNSTUCKERY_SCHOOLWORK_OWNER_ID ||
      !Array.isArray(user?.scopes) || !user.scopes.includes(SCOPE)) return reviewCount;
  let api;
  try { api = delegatedSchoolworkClient(env, fetchImpl); } catch { return reviewCount; }
  const ctx = {verifiedOwner:true, verifiedInstallation:true, scopes:[SCOPE]};
  const id = z.string().regex(ID);
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const revision = z.string().regex(/^[0-9a-f]{64}$/);
  const requiredText = z.string().trim().min(1).max(8000);
  const minutes = z.number().int().min(1).max(90);
  const optionalFields = {
    dueDate:z.union([date,z.literal("")]).optional(),
    sourceUrl:z.string().max(2000).optional()
  };
  const assignmentFields = {
    title:z.string().trim().min(1).max(250), subject:z.string().trim().min(1).max(100),
    sourceNote:requiredText, instructions:requiredText, planDate:date, plannedMinutes:minutes
  };
  const modifications = Object.fromEntries(Object.entries(assignmentFields).map(([k,v])=>[k,v.optional()]));
  const mutations = {requestId:id,reason:z.string().trim().min(1).max(1000)};
  const schemas = {
    list_unstuckery_plan:z.strictObject({date}),
    add_unstuckery_assignment:z.strictObject({...mutations,...assignmentFields,...optionalFields,
      criteria:z.string().max(6000).optional(),expectedPlanRevision:revision}),
    update_unstuckery_assignment:z.strictObject({...mutations,taskId:id,expectedRevision:revision,
      changes:z.strictObject({...modifications,...optionalFields})})
  };
  let registered = reviewCount;
  const register=(name,description,inputSchema,run,read=false)=>{
    server.registerTool(name,{description,inputSchema,
      annotations:{readOnlyHint:read,destructiveHint:false,idempotentHint:true,openWorldHint:false},
      _meta:{securitySchemes:[{type:"oauth2",scopes:[SCOPE]}]}},async args=>{
      try{
        const value=await run(args);
        return {content:[{type:"text",text:JSON.stringify(value)}],structuredContent:value};
      }catch{
        return {isError:true,content:[{type:"text",text:"Unstuckery did not confirm the request. Verify the plan before changing it; retry the same write only with identical inputs."}]};
      }
    });
    registered++;
  };
  for(const {name,description} of assignmentToolDefinitions(ctx)) {
    register(name,description,schemas[name],args=>callAssignmentTool(name,args,{ctx,api}),name==="list_unstuckery_plan");
  }
  const concepts = z.array(z.strictObject({id,label:z.string().min(1).max(200),
    goal:z.string().min(1).max(2000),targetCorrect:z.number().int().min(1).max(20),
    targetSessions:z.number().int().min(1).max(10)})).min(1).max(20);
  const questions = z.array(z.strictObject({id,conceptId:id,type:z.literal("rubric"),
    prompt:requiredText,rubric:requiredText,hint:z.string().max(4000).optional(),required:z.literal(true)})).min(1).max(30);
  register("draft_unstuckery_exercise","Save a sequential guided exercise draft. Does not publish or write student responses.",
    z.strictObject({requestId:id,title:assignmentFields.title,subject:assignmentFields.subject,planDate:date,
      sourceMaterial:z.string().min(1).max(24000),sourceNote:requiredText,sourceUrl:optionalFields.sourceUrl,concepts,questions}),
    async args=>{
      const out=await api.draft({...args,reviewMode:"mastery",sequential:true});
      if(out?.ok!==true || typeof out.quizId!=="string" || !ID.test(out.quizId) ||
         !Number.isInteger(out.revision) || out.revision<1) throw new Error("Unconfirmed draft");
      return {ok:true,quizId:out.quizId,revision:out.revision,reused:out.reused===true};
    });
  register("publish_unstuckery_exercise","Put an unstarted draft created through this connection on the student’s plan. Does not submit schoolwork.",
    z.strictObject({quizId:id,expectedRevision:z.number().int().min(1),plannedMinutes:minutes,instructions:requiredText}),
    async ({quizId,...args})=>{
      const out=await api.publish(quizId,args);
      if(out?.ok!==true || out.published!==true || out.quizId!==quizId ||
         typeof out.taskId!=="string" || !ID.test(out.taskId)) throw new Error("Unconfirmed publication");
      return {ok:true,quizId,taskId:out.taskId,published:true,reused:out.reused===true};
    });
  return registered;
}
