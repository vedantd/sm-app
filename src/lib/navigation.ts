export function destination(path: string | null) {
  return path &&
    /^\/(c\/[\w-]+|play\/[\w-]+|games|create\/(find|link|pgn|moment\/[\w-]+|question|share)|profile(\/(settings|edit|delete|lichess))?|inbox(\/[\w-]+)?|responses(\/[\w-]+)?|requests(\/sent)?|people(\/[\w-]+)?|circles(\/[\w-]+)?|join\/[\w-]+|talk\/[\w-]+|chat\/[\w-]+)$/.test(
      path,
    )
    ? path
    : "/games";
}
