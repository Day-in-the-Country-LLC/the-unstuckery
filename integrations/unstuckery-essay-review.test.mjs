import assert from "node:assert/strict";
import test from "node:test";
import { ESSAY_REVIEW_SCOPE, registerEssayReviewTool } from "./unstuckery-essay-review.mjs";

test("gates independently on owner, read scope and distinct keys",()=>{
  const env={UNSTUCKERY_SCHOOLWORK_OWNER_ID:"parent",
    UNSTUCKERY_SCHOOLWORK_ORIGIN:"https://unstuckery.example",
    UNSTUCKERY_ESSAY_REVIEW_KEY:"a".repeat(43),UNSTUCKERY_SCHOOLWORK_KEY:"b".repeat(43)};
  const access={id:"parent",scopes:[ESSAY_REVIEW_SCOPE]};
  const server={registerTool(){throw new Error("Unexpected registration");}};
  for(const user of [{id:"other",scopes:[ESSAY_REVIEW_SCOPE]},{id:"parent",scopes:["unstuckery:assignment:write"]}])
    assert.equal(registerEssayReviewTool(server,{},env,user),0);
  assert.equal(registerEssayReviewTool(server,{}, {...env,UNSTUCKERY_ESSAY_REVIEW_KEY:env.UNSTUCKERY_SCHOOLWORK_KEY},access),0);
  assert.equal(registerEssayReviewTool(server,{}, {...env,UNSTUCKERY_SCHOOLWORK_ORIGIN:"http://unstuckery.example"},access),0);
});

test("read-only call projects metadata and rejects caller-supplied selectors", async ()=>{
  const env={UNSTUCKERY_SCHOOLWORK_OWNER_ID:"parent",
    UNSTUCKERY_SCHOOLWORK_ORIGIN:"https://unstuckery.example",UNSTUCKERY_ESSAY_REVIEW_KEY:"a".repeat(43)};
  let handler, calls=0;
  const server={registerTool(name,meta,fn){
    assert.equal(name,"check_unstuckery_essay_progress");
    assert.equal(meta.annotations.readOnlyHint,true);
    assert.deepEqual(meta._meta.securitySchemes[0].scopes,[ESSAY_REVIEW_SCOPE]);
    handler=fn;
  }};
  const z={strictObject:schema=>schema,string:()=>({regex:r=>r})};
  const date="2026-12-07", lastResponseAt="2026-12-07T22:31:00Z";
  const row={title:"Essay introduction",taskId:"task",acceptedSteps:2,requiredSteps:2,pendingSteps:0,allRequiredAccepted:true,
    lastResponseAt,lastTutorReviewAt:lastResponseAt,studentReportedAt:null,taskCompletedAt:null};
  const fetch=async(url,request)=>{
    calls++;
    assert.equal(url,`https://unstuckery.example/api/delegated-essay-review?date=${date}`);
    assert.equal(request.method,"GET");
    assert.equal(request.redirect,"error");
    assert.equal(request.headers.Authorization,"Bearer "+env.UNSTUCKERY_ESSAY_REVIEW_KEY);
    return Response.json({date,truncated:false,exercises:[{...row,answer:"SYNTHETIC PRIVATE"}]});
  };
  assert.equal(registerEssayReviewTool(server,z,env,{id:"parent",scopes:[ESSAY_REVIEW_SCOPE]},fetch),1);
  assert.deepEqual((await handler({date})).structuredContent,{date,truncated:false,exercises:[row]});
  assert.equal((await handler({date,studentId:"unrelated"})).isError,true);
  assert.equal(calls,1);
});
