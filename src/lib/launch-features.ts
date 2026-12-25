// Keep the community feed and daily shelf out of the launch experience.
// Re-enable them in a future frontend build without changing stored data.
export const discoverEnabled = process.env.NEXT_PUBLIC_SAMEMOVE_DISCOVER === "1";
