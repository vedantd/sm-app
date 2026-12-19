const allowedPath = /^\/(?:c\/[\w-]+|play\/[\w-]+|reveal\/[\w-]+|ending\/[\w-]+|games|create\/(?:find|link|pgn|moment\/[\w-]+|question|share)|profile(?:\/(?:settings|edit|delete|lichess))?|inbox(?:\/[\w-]+)?|responses(?:\/[\w-]+)?|requests(?:\/sent)?|people(?:\/[\w-]+)?|circles(?:\/[\w-]+)?|join\/[\w-]+|talk\/[\w-]+|chat\/[\w-]+)$/;
const allowedQuery = new Set(["token","friend","circle","player","position","line"]);
export function destination(value: string | null) {
  if (!value || value.length>500 || /[\\%\x00-\x20\x7f]/.test(value) || value.includes("#"))return "/games";
  const [path,query,...rest]=value.split("?");
  if(rest.length || !allowedPath.test(path))return "/games";
  const params=new URLSearchParams();
  for(const [key,val] of new URLSearchParams(query)) {
    if(allowedQuery.has(key)&&/^[a-zA-Z0-9_-]{1,100}$/.test(val))params.set(key,val);
  }
  return path+(params.size?"?"+params:"");
}
