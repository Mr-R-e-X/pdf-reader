// Made by scripts/build-assets.ts (not committed).
declare module "*/renderer.json" {
  const manifest: { hash: string; builtAt: string };
  export default manifest;
}
declare module "*.zip" {
  const asset: number;
  export default asset;
}
