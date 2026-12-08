// Host-neutral MCP adapter for school assignment planning.
// The host binds an authorized installation and a restricted assignment API.
// Never accept credentials, roles, paths, or installation identifiers from args.
const hash = /^[a-f0-9]{64}$/;
const ident = /^[A-Za-z0-9_-]{1,100}$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const own = (o,k) => Object.hasOwn(o,k);
const record = o => o && typeof o === "object" && !Array.isArray(o);
const strict = (o, keys) => record(o) && Object.keys(o).every(k => keys.includes(k));
const txt = (v,max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const validDate = v => typeof v === "string" && date.test(v) &&
  Number.isFinite(Date.parse(v+"T00:00:00Z")) &&
  new Date(v+"T00:00:00Z").toISOString().slice(0,10) === v;
const info = { type:"string" };
const fieldSchema = { title:info, subject:info, instructions:info, sourceNote:info,
  sourceUrl:info, planDate:info, dueDate:info,
  plannedMinutes:{type:"integer",minimum:1,maximum:90} };
const definitions = {
  list: { name:"list_unstuckery_plan", description:"List minimal task metadata and current revisions for one day.",
    inputSchema:{type:"object",additionalProperties:false, required:["date"], properties:{date:info}} },
  add: { name:"add_unstuckery_assignment", description:"Add required schoolwork, not a quiz or a school submission.",
    inputSchema:{type:"object",additionalProperties:false,
      required:["requestId","reason","expectedPlanRevision","title","subject","instructions","sourceNote","planDate","plannedMinutes"],
      properties:{requestId:info,reason:info,expectedPlanRevision:info,...fieldSchema,criteria:info}} },
  update: { name:"update_unstuckery_assignment", description:"Revise instructions for existing work without replacing saved answers.",
    inputSchema:{type:"object",additionalProperties:false,
      required:["requestId","reason","expectedRevision","taskId","changes"],
      properties:{requestId:info,reason:info,expectedRevision:info,taskId:info,
        changes:{type:"object",additionalProperties:false,minProperties:1,properties:fieldSchema}}} }
};
const byName = new Map(Object.entries(definitions).map(([op,d]) => [d.name,op]));
function fields(o) {
  if (!strict(o,Object.keys(fieldSchema)) || !Object.keys(o).length) return false;
  return Object.entries(o).every(([k,v]) => {
    if (k === "planDate") return validDate(v);
    if (k === "dueDate") return v === "" || validDate(v);
    if (k === "plannedMinutes") return Number.isInteger(v) && v >= 1 && v <= 90;
    if (k === "sourceUrl") {
      if (v === "") return true;
      if (!txt(v,2000)) return false;
      try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password; }
      catch { return false; }
    }
    return txt(v, k === "title" ? 250 : k === "subject" ? 100 : 8000);
  });
}
function permitted(ctx) {
  return ctx?.verifiedOwner === true && ctx?.verifiedInstallation === true &&
    Array.isArray(ctx.scopes) && ctx.scopes.includes("unstuckery:assignment:write");
}
export function assignmentToolDefinitions(ctx) {
  return permitted(ctx) ? JSON.parse(JSON.stringify(Object.values(definitions))) : [];
}
export async function callAssignmentTool(name, args, {ctx, api} = {}) {
  if (!permitted(ctx)) throw new Error("Unstuckery assignment permission is required.");
  const op = byName.get(name);
  if (!op || typeof api?.[op] !== "function") throw new Error("Unstuckery assignment tool is not configured.");
  if (!strict(args,Object.keys(definitions[op].inputSchema.properties)) ||
      !definitions[op].inputSchema.required.every(k=>own(args,k))) throw new Error("Invalid assignment request.");
  if (op === "list") {
    if (!validDate(args.date)) throw new Error("Invalid plan date.");
    const out = await api.list({date:args.date});
    if (!out || !hash.test(out.planRevision ?? "") || !Array.isArray(out.tasks)) throw new Error("Plan could not be verified.");
    return {date:args.date,planRevision:out.planRevision,tasks:out.tasks.filter(t=>
      t && t.planDate === args.date && typeof t.id === "string" && ident.test(t.id) &&
      typeof t.title === "string" && hash.test(t.managerRevision ?? "")).map(t=>
      ({id:t.id,title:t.title.slice(0,250),revision:t.managerRevision}))};
  }
  if (typeof args.requestId !== "string" || !ident.test(args.requestId) || !txt(args.reason,1000)) throw new Error("A request ID and reason are required.");
  let result;
  if (op === "add") {
    const {requestId,reason,expectedPlanRevision,criteria,...work} = args;
    if (!hash.test(expectedPlanRevision ?? "") || !fields(work) || (criteria !== undefined && !txt(criteria,6000))) throw new Error("Invalid assignment fields or plan revision.");
    result = await api.add({requestId,reason,expectedPlanRevision,...work,...(criteria ? {criteria} : {}),scope:"assignment"});
  } else {
    const {requestId,reason,expectedRevision,taskId,changes} = args;
    if (typeof taskId !== "string" || !ident.test(taskId) || !hash.test(expectedRevision ?? "") || !fields(changes)) throw new Error("Invalid task ID, revision, or changes.");
    result = await api.update(taskId,{requestId,reason,expectedRevision,changes});
  }
  if (result?.ok !== true || typeof result.taskId !== "string" || !ident.test(result.taskId) ||
      (op === "update" && result.taskId !== args.taskId)) throw new Error("Save not verified; retry only with identical inputs.");
  return {ok:true,taskId:result.taskId,reused:result.reused === true};
}
