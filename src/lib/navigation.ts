export function destination(path: string | null) {
  return path &&
    /^\/(play\/[\w-]+|games|create\/(find|link|pgn|moment\/[\w-]+|question|share)|profile(\/(settings|lichess))?|inbox(\/[\w-]+)?)$/.test(
      path,
    )
    ? path
    : "/games";
}
