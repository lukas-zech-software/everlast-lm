import { getCollection, type CollectionEntry } from "astro:content";
import { selectPublished } from "./publication";

export const publishedJournal = async (): Promise<Array<CollectionEntry<"journal">>> =>
  selectPublished(await getCollection("journal"));
