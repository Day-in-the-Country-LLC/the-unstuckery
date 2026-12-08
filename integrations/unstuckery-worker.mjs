// Cloudflare Worker adapter; the host verifies OAuth and the owner grant.
export const exerciseTool = {
  name: "add_unstuckery_exercise",
  description: "Add dated Unstuckery mastery practice when requested by the parent. Not a Canvas submission or recurring activity. Retry with identical arguments and requestId.",
  inputSchema: {
    type: "object", additionalProperties: false,
    required: ["requestId", "exercise", "plannedMinutes", "instructions"],
    properties: {
      requestId: {type:"string", pattern:"^[A-Za-z0-9_-]{1,80}$"},
      plannedMinutes: {type:"integer", minimum:1, maximum:90},
      instructions: {type:"string", minLength:1, maxLength:4000},
      exercise: {
        type:"object", additionalProperties:false,
        required:["title","subject","planDate","concepts","questions"],
        properties:{
          title:{type:"string",minLength:1}, subject:{type:"string",minLength:1},
          planDate:{type:"string",pattern:"^\\d{4}-\\d{2}-\\d{2}$"},
          sequential:{type:"boolean"}, sourceMaterial:{type:"string"}, sharedBackground:{type:"string"},
          concepts:{type:"array",minItems:1,items:{type:"object"}},
          questions:{type:"array",minItems:1,items:{type:"object"}}
        }
      }
    }
  }
};

const fields = new Set(Object.keys(exerciseTool.inputSchema.properties.exercise.properties));

export async function addUnstuckeryExercise(args, {
  authorized = false, origin, plannerToken, fetchImpl = fetch
} = {}) {
  // Only server-side verified owner + explicitly approved connector grant may set this.
  if (authorized !== true) throw new Error("Unstuckery exercise permission is required.");
  let target;
  try { target = new URL(origin); } catch { throw new Error("Unstuckery is not configured."); }
  if (typeof origin !== "string" || target.protocol !== "https:" ||
      target.username || target.password || ![target.origin, target.origin + "/"].includes(origin) ||
      typeof plannerToken !== "string" || !/^[A-Za-z0-9._~-]{20,512}$/.test(plannerToken)) {
    throw new Error("Unstuckery is not configured.");
  }

  const {requestId, exercise, plannedMinutes, instructions} = args || {};
  if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(requestId) ||
      !Number.isInteger(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 90 ||
      typeof instructions !== "string" || !instructions.trim() || instructions.length > 4000 ||
      !exercise || typeof exercise !== "object" || Array.isArray(exercise) ||
      Object.keys(exercise).some(key => !fields.has(key)) ||
      !["title","subject","planDate"].every(key => typeof exercise[key] === "string" && exercise[key].trim()) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(exercise.planDate) ||
      !["concepts","questions"].every(key => Array.isArray(exercise[key]) && exercise[key].length)) {
    throw new Error("Provide a dated exercise with concepts and rubric questions, instructions, and 1–90 planned minutes.");
  }

  async function post(path, input) {
    const body = JSON.stringify(input);
    if (new TextEncoder().encode(body).length > 128000) throw new Error("Exercise data is too large.");
    let response;
    try {
      response = await fetchImpl(target.origin + path, {
        method:"POST", redirect:"error", signal:AbortSignal.timeout(12000),
        headers:{authorization:"Bearer " + plannerToken,"content-type":"application/json",accept:"application/json"}, body,
      });
    } catch {
      throw new Error("Unstuckery did not return a result. Retry with identical inputs.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Unstuckery rejected the request (" + response.status + ").");
    }

    // Bound the body even if the upstream omits Content-Length.
    let reader;
    try {
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let raw = "", total = 0;
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 1000000) { await reader.cancel(); throw new Error("Oversized response"); }
        raw += decoder.decode(value, {stream:true});
      }
      raw += decoder.decode();
      return JSON.parse(raw);
    } catch {
      throw new Error("Unstuckery did not return a usable result. Retry with identical inputs.");
    } finally {
      reader?.releaseLock();
    }
  }

  const draft = await post("/api/planner/practice/drafts", {...exercise, reviewMode:"mastery", requestId});
  if (typeof draft?.quizId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(draft.quizId)) {
    throw new Error("Draft ID not verified. Retry with identical inputs.");
  }
  let result;
  try {
    result = await post("/api/planner/practice/quizzes/" + draft.quizId + "/publish",
                 {expectedRevision:1, plannedMinutes, instructions:instructions.trim()});
  } catch (e) {
    throw new Error("Draft saved; publication not verified. " + e.message);
  }
  if (result?.published !== true || typeof result.taskId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(result.taskId)) {
    throw new Error("Draft saved; publication not verified. Retry with identical inputs.");
  }
  return {quizId:draft.quizId, taskId:result.taskId, planDate:exercise.planDate, published:true};
}
