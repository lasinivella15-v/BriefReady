export function isDevelopmentMode(): boolean {
  const nodeEnvironment = process.env.NODE_ENV;
  return (
    nodeEnvironment === "development" ||
    (nodeEnvironment === undefined &&
      process.env.npm_lifecycle_event === "dev")
  );
}
