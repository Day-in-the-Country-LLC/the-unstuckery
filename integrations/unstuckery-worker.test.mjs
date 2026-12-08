import test from "node:test";
import assert from "node:assert/strict";
import {exerciseTool, addUnstuckeryExercise} from "./unstuckery-worker.mjs";

const args={requestId:"practice123", plannedMinutes:10, instructions:"Try it.",
  exercise:{title:"Factor",subject:"Math",planDate:"2026-12-08",concepts:[{}],questions:[{}]}};
const config={origin:"https://learning.example.com",plannerToken:"synthetic-example-token-123",authorized:true};
const response=value=>Response.json(value);

test("denied caller makes no request", async()=>{
  await assert.rejects(addUnstuckeryExercise(args,{...config,authorized:false,
    fetchImpl:()=>assert.fail("unexpected request")}),/permission/);
});
test("same request uses same payload, and response is limited", async()=>{
  const calls=[];
  const fetchImpl=async (url,init)=>{
    calls.push([url,init.body,init.redirect]);
    return calls.length % 2 ? response({quizId:"draft-42"}) :
      response({published:true,taskId:"task-42",private:"not returned"});
  };
  const run=()=>addUnstuckeryExercise(args,{...config,fetchImpl});
  const first=await run();
  assert.deepEqual(first,{quizId:"draft-42",taskId:"task-42",planDate:"2026-12-08",published:true});
  assert.deepEqual(await run(),first);
  assert.deepEqual(calls.slice(0,2),calls.slice(2));
  assert.equal(calls[0][0],"https://learning.example.com/api/planner/practice/drafts");
  assert.equal(calls[1][0],"https://learning.example.com/api/planner/practice/quizzes/draft-42/publish");
  assert.equal(calls[0][2],"error");
  assert.match(args.exercise.planDate,new RegExp(exerciseTool.inputSchema.properties.exercise.properties.planDate.pattern));
});
test("malformed draft ID cannot pick a backend path", async()=>{
  let count=0;
  await assert.rejects(addUnstuckeryExercise(args,{...config,fetchImpl:async()=>{
    count++; return response({quizId:"../private"});
  }}),/Draft ID/);
  assert.equal(count,1);
});
test("failed publication does not leak response data", async()=>{
  let count=0;
  await assert.rejects(addUnstuckeryExercise(args,{...config,fetchImpl:async()=>{
    return ++count===1 ? response({quizId:"q"}) : new Response("sensitive backend data",{status:409});
  }}),e=>/publication not verified/.test(e.message)&&!/sensitive/.test(e.message));
});
test("date validation and HTTPS origin are prerequisites", async()=>{
  const fetchImpl=()=>assert.fail("unexpected request");
  await assert.rejects(addUnstuckeryExercise({...args,exercise:{...args.exercise,planDate:"Friday"}},{...config,fetchImpl}),/dated/);
  await assert.rejects(addUnstuckeryExercise(args,{...config,origin:"https://learning.example.com/redirect",fetchImpl}),/configured/);
});
