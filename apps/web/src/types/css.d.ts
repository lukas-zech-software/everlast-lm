/** CSS Modules (FR-PL-02): class names only; no inline styles under the strict CSP (FR-022). */
declare module "*.module.css" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

declare module "*.css";
