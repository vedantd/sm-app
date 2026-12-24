const allowedPath = /^\/(?:home|discover|u\/[a-zA-Z0-9_]+|c\/[\w-]+|daily\/[\w-]+|play\/[\w-]+|reveal\/[\w-]+|ending\/[\w-]+|games|create\/(?:import|find|link|pgn|moment\/[\w-]+|question|share)|profile(?:\/(?:settings|edit|delete|lichess))?|inbox(?:\/(?:position\/)?[\w-]+)?|responses(?:\/[\w-]+(?:\/share)?)?|requests(?:\/sent)?|people(?:\/[\w-]+)?|circles(?:\/[\w-]+)?|join\/[\w-]+|talk\/[\w-]+|chat\/[\w-]+|privacy|terms)$/;
const allowedQuery = new Set(["token","friend","circle","player","position","line","from","source","move"]);
export function destination(value: string | null) {
  if (!value || value.length>500 || /[\\%\x00-\x20\x7f]/.test(value) || value.includes("#"))return "/inbox";
  const [path,query,...rest]=value.split("?");
  if(rest.length || !allowedPath.test(path))return "/inbox";
  const params=new URLSearchParams();
  for(const [key,val] of new URLSearchParams(query)) {
    if(key==="reply"&&path.startsWith("/chat/")&&val==="1")params.set(key,val);
    else if(key==="ply"&&path.startsWith("/create/moment/")&&/^\d{1,4}$/.test(val)&&Number(val)<=1023)params.set(key,val);
    else if(key==="highlight"&&path.startsWith("/create/moment/")&&val==="1")params.set(key,val);
    else if(key==="filter"&&path==="/games"&&val==="highlights")params.set(key,val);
    else if(allowedQuery.has(key)&&/^[a-zA-Z0-9_-]{1,100}$/.test(val))params.set(key,val);
  }
  return path+(params.size?"?"+params:"");
}
/** Sign-in (or pick-a-name) link that returns to `path` with the current query. */
export function signInHref(page: "/sign-in" | "/username", path: string) {
  const query = typeof window === "undefined" ? "" : window.location.search;
  return page + "?next=" + encodeURIComponent(destination(path + query));
}

/** Scope a bootstrap to a route, including archived positions and private invitations. */
export function projectionEndpoint(path: string) {
  const match = path.match(/^\/(responses)\/([\w-]+)\/share$/) ?? path.match(
    /^\/(c|play|reveal|ending|inbox\/position|inbox|responses|people|join|create\/moment)\/([\w-]+)$/,
  );
  const params = new URLSearchParams();
  if (match)
    params.set(
      match[1] === "people"
        ? "profile"
        : match[1] === "join"
          ? "invite"
          : match[1] === "create/moment"
            ? "game"
            : "token",
      match[2],
    );
  return "/api/social?" + params;
}
