import { sitePath } from "./paths";

export const route = (path = ""): string => sitePath(import.meta.env.BASE_URL, path);

export const repository = "https://github.com/lukas-zech-software/everlast-lm";
const evidenceRevision = "d5bc9785e55e9995565949a79265734659ade679";
export const evidence = (path: string): string => `${repository}/blob/${evidenceRevision}/${path}`;
export const sourceTree = (path: string): string =>
  `${repository}/tree/${evidenceRevision}/${path}`;

export const sections = [
  { path: "product/", name: "Product" },
  { path: "engineering/", name: "Engineering" },
  { path: "journal/", name: "Journal" },
];
