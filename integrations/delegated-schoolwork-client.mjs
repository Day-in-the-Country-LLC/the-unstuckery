// Configure from trusted Worker bindings, never from MCP inputs.
const id = /^[A-Za-z0-9_-]{1,100}$/;
const key = /^[A-Za-z0-9_-]{43,128}$/;

export function delegatedSchoolworkClient(env, fetchImpl = fetch) {
  let origin;
  try {
    const url = new URL(env.UNSTUCKERY_SCHOOLWORK_ORIGIN);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
        url.search || url.hash) throw new Error("Invalid origin");
    origin = url.origin;
  } catch { throw new Error("Unstuckery schoolwork connection is not configured."); }
  const secret = env.UNSTUCKERY_SCHOOLWORK_KEY;
  if (typeof secret !== "string" || !key.test(secret))
    throw new Error("Unstuckery schoolwork connection is not configured.");
  const safeId = value => {
    if (typeof value !== "string" || !id.test(value)) throw new Error("Invalid schoolwork ID.");
    return value;
  };
  async function request(path, body) {
    const headers = new Headers({ Accept: "application/json", Authorization: "Bearer " + secret });
    const init = { headers, redirect: "error", method: body === undefined ? "GET" : "POST" };
    if (body !== undefined) {
      headers.set("Content-Type", "application/json");
      init.body = JSON.stringify(body);
    }
    let response;
    try {
      response = await fetchImpl(origin + "/api/delegated-schoolwork" + path, init);
    } catch { throw new Error("Could not reach Unstuckery; retry writes with identical inputs."); }
    if (response.status === 409) throw new Error("Unstuckery rejected the update. Check the plan and revision before retrying.");
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") ?? ""))
      throw new Error("Unstuckery did not confirm this request.");
    try { return await response.json(); }
    catch { throw new Error("Unstuckery returned an unreadable response."); }
  }
  return {
    list: ({date}) => request("/plan?" + new URLSearchParams({date})),
    add: body => request("/assignments", body),
    update: (taskId, body) => request("/assignments/" + safeId(taskId), body),
    draft: body => request("/exercises", body),
    publish: (quizId, body) => request("/exercises/" + safeId(quizId) + "/publish", body)
  };
}
