// Register only with a verified OAuth token and its DB-backed user.
export const ESSAY_REVIEW_SCOPE = "unstuckery:essay-progress:read";
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const keyPattern = /^[A-Za-z0-9_-]{43,128}$/;
const idPattern = /^[A-Za-z0-9_-]{1,100}$/;
const timestamp = value => value === null || (typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T[0-9:.+-]+Z?$/.test(value) && value.length < 40);

function normalize(result, date) {
  if (result?.date !== date || typeof result.truncated !== "boolean" ||
      !Array.isArray(result.exercises) || result.exercises.length > 25) throw new Error("Invalid progress");
  const exercises = result.exercises.map(row => {
    const {title, taskId, acceptedSteps, requiredSteps, pendingSteps, allRequiredAccepted,
      lastResponseAt, lastTutorReviewAt, studentReportedAt, taskCompletedAt} = row;
    if (typeof title !== "string" || title.length > 250 ||
        typeof taskId !== "string" || !idPattern.test(taskId) ||
        ![acceptedSteps,requiredSteps,pendingSteps].every(n=>Number.isSafeInteger(n)&&n>=0) ||
        acceptedSteps+pendingSteps>requiredSteps ||
        allRequiredAccepted !== (requiredSteps>0 && requiredSteps===acceptedSteps) ||
        ![lastResponseAt,lastTutorReviewAt,studentReportedAt,taskCompletedAt].every(timestamp)) throw new Error("Invalid progress");
    return {title,taskId,acceptedSteps,requiredSteps,pendingSteps,allRequiredAccepted,
      lastResponseAt,lastTutorReviewAt,studentReportedAt,taskCompletedAt};
  });
  return {date,exercises,truncated:result.truncated};
}

export function registerEssayReviewTool(server, z, env, user, fetchImpl = fetch) {
  const owner = env.UNSTUCKERY_SCHOOLWORK_OWNER_ID;
  const key = env.UNSTUCKERY_ESSAY_REVIEW_KEY;
  if (!owner || typeof owner !== "string" || String(user?.id ?? "") !== owner ||
      !Array.isArray(user?.scopes) || !user.scopes.includes(ESSAY_REVIEW_SCOPE) ||
      typeof key !== "string" || !keyPattern.test(key) || key === env.UNSTUCKERY_SCHOOLWORK_KEY) return 0;
  let origin;
  try {
    const url = new URL(env.UNSTUCKERY_SCHOOLWORK_ORIGIN);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
        url.search || url.hash) return 0;
    origin = url.origin;
  } catch { return 0; }
  server.registerTool("check_unstuckery_essay_progress", {
    description:"Check one Eastern plan date’s published essay exercises, current tutor-accepted steps and recorded completion. No answers or feedback text. Does not verify submission to school.",
    inputSchema:z.strictObject({date:z.string().regex(datePattern)}),
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    _meta:{securitySchemes:[{type:"oauth2",scopes:[ESSAY_REVIEW_SCOPE]}]}
  }, async args => {
    try {
      if (Object.keys(args).length!==1 || typeof args.date!=="string" || !datePattern.test(args.date))
        throw new Error("Invalid date");
      const response = await fetchImpl(origin + "/api/delegated-essay-review?" + new URLSearchParams({date:args.date}), {
        method:"GET", redirect:"error", cache:"no-store",
        headers:{Accept:"application/json", Authorization:"Bearer "+key}
      });
      if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") ?? ""))
        throw new Error("Progress unavailable");
      const value = normalize(await response.json(),args.date);
      return {content:[{type:"text",text:JSON.stringify(value)}],structuredContent:value};
    } catch {
      return {isError:true,content:[{type:"text",text:"Unstuckery did not confirm essay progress for that date."}]};
    }
  });
  return 1;
}
